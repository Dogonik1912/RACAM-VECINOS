import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import postgres from "npm:postgres@3.4.5";
import {
  importReceiptSigningKey,
  signReceipt,
  validateReceiptSigningConfig,
  verifyAlertRequest,
} from "./protocol.mjs";

const MAX_BODY_BYTES = 256 * 1024;
const MAX_AUTHORIZATION_CHARS = 8192;
const RECEIPT_ISSUER = "racam-argentina";

type DbClient = ReturnType<typeof postgres>;
let dbClient: DbClient | null = null;

function jsonReply(status: number, body: unknown, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    },
  });
}

async function readBodyBounded(request: Request): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error("payload_limit_exceeded");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function mapProtocolError(error: unknown) {
  const code = (error as { code?: string })?.code;
  if (code === "payload_limit_exceeded") return jsonReply(413, { code });
  if (code === "invalid_payload") return jsonReply(400, { code });
  if (code === "invalid_assertion") return jsonReply(401, { code });
  return null;
}

function getDatabase(): DbClient {
  const connectionString = Deno.env.get("ALERT_GPS_DATABASE_URL");
  if (!connectionString) throw new Error("database_not_configured");
  if (!dbClient) {
    dbClient = postgres(connectionString, {
      max: 1,
      idle_timeout: 20,
      connect_timeout: 5,
      ssl: "require",
      prepare: false,
    });
  }
  return dbClient;
}

async function getReceiptSigner() {
  const keyId = Deno.env.get("ALERT_GPS_RECEIPT_KID") || "";
  const rawJwk = Deno.env.get("ALERT_GPS_RECEIPT_PRIVATE_JWK") || "";
  if (!keyId || !rawJwk) throw new Error("receipt_signing_not_configured");
  let jwk: unknown;
  try { jwk = JSON.parse(rawJwk); } catch { throw new Error("receipt_signing_not_configured"); }
  validateReceiptSigningConfig(keyId, jwk);
  const key = await importReceiptSigningKey(jwk);
  return { keyId, key };
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") {
    return jsonReply(405, { code: "method_not_allowed" }, { allow: "POST" });
  }
  const contentType = request.headers.get("content-type") || "";
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(contentType)) {
    return jsonReply(415, { code: "unsupported_media_type" });
  }
  const authorization = request.headers.get("authorization") || "";
  if (!authorization || authorization.length > MAX_AUTHORIZATION_CHARS || authorization.includes(",")) {
    return jsonReply(401, { code: "invalid_assertion" });
  }

  let rawBody: Uint8Array;
  try {
    rawBody = await readBodyBounded(request);
  } catch (error) {
    if ((error as Error)?.message === "payload_limit_exceeded") {
      return jsonReply(413, { code: "payload_limit_exceeded" });
    }
    return jsonReply(400, { code: "invalid_payload" });
  }

  try {
    // Fail closed before consuming a JTI if either durable DB access or the
    // national receipt-signing identity is not configured.
    const signer = await getReceiptSigner();
    const db = getDatabase();

    const compact = authorization.slice(7);
    const firstSegment = compact.split(".")[0];
    let header: { kid?: string };
    try {
      const encoded = firstSegment.replace(/-/g, "+").replace(/_/g, "/");
      const bytes = Uint8Array.from(atob(encoded + "=".repeat((4 - encoded.length % 4) % 4)),
        (char) => char.charCodeAt(0));
      header = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      return jsonReply(401, { code: "invalid_assertion" });
    }
    if (typeof header.kid !== "string") return jsonReply(401, { code: "invalid_assertion" });

    // Issuer and key are resolved only from the private national registry.
    const keyRows = await db.unsafe(
      "select c.community_slug, c.status, k.key_id, k.public_jwk, k.not_before, k.not_after, k.revoked_at " +
      "from alert_gps_private.alert_community_registry c " +
      "join alert_gps_private.alert_community_keys k on k.community_id = c.id " +
      "where c.community_slug = $1 and k.key_id = $2 limit 1",
      [(() => {
        try {
          const encoded = compact.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
          const bytes = Uint8Array.from(atob(encoded + "=".repeat((4 - encoded.length % 4) % 4)),
            (char) => char.charCodeAt(0));
          const claims = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
          return typeof claims.iss === "string" ? claims.iss : "";
        } catch { return ""; }
      })(), header.kid],
    );
    const keyRow = keyRows[0];
    if (!keyRow || keyRow.status !== "active") return jsonReply(403, { code: "issuer_not_allowed" });

    const verified = await verifyAlertRequest({
      authorization,
      rawBody,
      keyRecord: {
        status: keyRow.status,
        public_jwk: keyRow.public_jwk,
        not_before: new Date(keyRow.not_before).toISOString(),
        not_after: new Date(keyRow.not_after).toISOString(),
        revoked_at: keyRow.revoked_at === null ? null : new Date(keyRow.revoked_at).toISOString(),
      },
    });

    // This SECURITY DEFINER RPC owns the single transaction that claims the
    // JTI, enforces incident idempotency, and writes the receipt/event rows.
    const resultRows = await db.unsafe(
      "select alert_gps_private.receive_alert_v1($1, $2::uuid, $3, decode($4, 'hex'), $5) as result",
      [verified.issuer, verified.incidentId, verified.jti, verified.payloadHashHex, verified.categoryCode],
    );
    const result = resultRows[0]?.result as { code?: string } | undefined;
    if (!result?.code) throw new Error("database_result_invalid");

    if (result.code === "issuer_not_allowed") return jsonReply(403, { code: result.code });
    if (result.code === "replay_detected") return jsonReply(409, { code: result.code });
    if (result.code === "idempotency_conflict") return jsonReply(409, { code: result.code });
    if (result.code === "invalid_payload") return jsonReply(400, { code: result.code });
    if (result.code !== "accepted" && result.code !== "duplicate") throw new Error("database_result_invalid");

    const receipt = {
      incident_id: verified.incidentId,
      assignment_version: 1,
      receipt_type: "national_ingest_accepted",
      receipt_status: result.code,
      destination_community_id: null,
      current_status: "received",
      received_at: new Date().toISOString(),
      reason_code: null,
    };
    const receiptJws = await signReceipt({
      receipt,
      issuerSlug: verified.issuer,
      keyId: signer.keyId,
      signingKey: signer.key,
    });
    // The JWS is returned in a response header so its payload hash binds
    // the exact JSON response body bytes, without a circular self-reference.
    return jsonReply(result.code === "accepted" ? 202 : 200, receipt, {
      "x-racam-receipt-jws": receiptJws,
    });
  } catch (error) {
    const mapped = mapProtocolError(error);
    if (mapped) return mapped;
    // Never log request bodies, JWS values, keys, connection strings or PII.
    return jsonReply(503, { code: "temporary_failure" }, { "retry-after": "30" });
  }
});
