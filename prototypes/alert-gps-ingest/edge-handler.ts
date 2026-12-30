import { verifyAlertRequestDeno } from "./receiver.deno.ts";
import { createDurableAlertReceiver, type ReceiveAlertRpcClient } from "./receive-alert-rpc.deno.ts";

const MAX_BODY_BYTES = 256 * 1024;
const MAX_AUTHORIZATION_CHARS = 8192;
function reply(status: number, code: string, headers: Record<string,string> = {}) {
  return Response.json({ code }, { status, headers: { "cache-control": "no-store", ...headers } });
}
async function readBounded(request: Request): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw Object.assign(new Error("payload_limit_exceeded"), { code: "payload_limit_exceeded" });
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return body;
}
function mapError(error: any) {
  if (error?.code === "invalid_payload") return reply(400, "invalid_payload");
  if (error?.code === "payload_limit_exceeded") return reply(413, "payload_limit_exceeded");
  if (error?.code === "issuer_not_allowed") return reply(403, "issuer_not_allowed");
  if (error?.code === "replay_detected") return reply(409, "replay_detected");
  return reply(401, "invalid_assertion");
}
/** Deno/Supabase-Edge-compatible boundary. Persistence is optional by design:
 * absent or failed durable RPC always returns 503; no in-memory success fallback. */
export async function handleAlertEdgeRequest(request: Request, options: {
  keyRegistry: Record<string, any>;
  nowSeconds?: number;
  rpcClient?: ReceiveAlertRpcClient;
  receiveDurably?: (input: Readonly<{
    issuer: string;
    incidentId: string;
    jti: string;
    payloadSha256Hex: string;
    categoryCode: string;
  }>) => Promise<"accepted" | "duplicate" | "replay_detected" |
    "idempotency_conflict" | "issuer_not_allowed" | "invalid_payload" | null>;
}) {
  if (request.method !== "POST") return reply(405, "method_not_allowed", { allow: "POST" });
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("content-type") || "")) {
    return reply(415, "unsupported_media_type");
  }
  const authorization = request.headers.get("authorization");
  if (!authorization || authorization.length > MAX_AUTHORIZATION_CHARS || authorization.includes(",")) {
    return reply(401, "invalid_assertion");
  }
  let rawBody: Uint8Array;
  try { rawBody = await readBounded(request); }
  catch (error) { return mapError(error); }
  let verified: Awaited<ReturnType<typeof verifyAlertRequestDeno>>;
  try {
    verified = await verifyAlertRequestDeno({
      authorization, rawBody, keyRegistry: options.keyRegistry, consumedJtis: new Set(),
      ...(Number.isSafeInteger(options.nowSeconds) ? { nowSeconds: options.nowSeconds } : {}),
    });
  } catch (error) { return mapError(error); }

  // No callback means no durable receipt. Never report acceptance from memory.
  const receiveDurably = options.receiveDurably ??
    (options.rpcClient ? createDurableAlertReceiver(options.rpcClient) : undefined);
  if (!receiveDurably) return reply(503, "temporary_failure", { "retry-after": "30" });
  let result: Awaited<ReturnType<typeof receiveDurably>>;
  try {
    result = await receiveDurably({
      issuer: verified.issuer,
      incidentId: verified.incidentId,
      jti: verified.jti,
      payloadSha256Hex: verified.payloadHashHex,
      categoryCode: verified.categoryCode,
    });
  } catch {
    return reply(503, "temporary_failure", { "retry-after": "30" });
  }
  if (result === "accepted") return reply(202, "accepted");
  if (result === "duplicate") return reply(200, "duplicate");
  if (result === "replay_detected" || result === "idempotency_conflict") return reply(409, result);
  if (result === "issuer_not_allowed") return reply(403, result);
  if (result === "invalid_payload") return reply(400, result);
  return reply(503, "temporary_failure", { "retry-after": "30" });
}
