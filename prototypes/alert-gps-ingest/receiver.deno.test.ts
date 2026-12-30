import { verifyAlertRequestDeno } from "./receiver.deno.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function decodeBase64url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
const fixture = JSON.parse(await Deno.readTextFile("/tmp/alert-gps-node-fixture.json"));
const body = decodeBase64url(fixture.rawBody);
const registry: Record<string, any> = {
  "fixture-community-node": {
    status: "active",
    keys: {
      "node-fixture-key": {
        jwk: fixture.jwk,
        notBefore: fixture.nowSeconds - 60,
        notAfter: fixture.nowSeconds + 3600,
        revokedAt: null,
      },
    },
  },
};
const base = {
  authorization: fixture.authorization,
  rawBody: body,
  keyRegistry: registry,
  nowSeconds: fixture.nowSeconds,
};

Deno.test("Deno receiver verifies a valid Node-signed request and claims JTI in supplied set", async () => {
  const consumed = new Set<string>();
  const result = await verifyAlertRequestDeno({ ...base, consumedJtis: consumed });
  assert(result.incidentId === "123e4567-e89b-42d3-a456-426614174000", "incident ID mismatch");
  assert(consumed.has("fixture-community-node:node-fixture-jti-123456789012"), "JTI should be marked consumed locally");
});

Deno.test("Deno receiver rejects a replay when the same JTI is already claimed", async () => {
  const consumed = new Set(["fixture-community-node:node-fixture-jti-123456789012"]);
  let rejected = false;
  try { await verifyAlertRequestDeno({ ...base, consumedJtis: consumed }); }
  catch (error) { rejected = (error as { code?: string }).code === "replay_detected"; }
  assert(rejected, "replayed JTI must be rejected");
});

Deno.test("Deno receiver rejects body tampering before JSON acceptance", async () => {
  const altered = body.slice();
  altered[altered.length - 2] ^= 1;
  let rejected = false;
  try { await verifyAlertRequestDeno({ ...base, rawBody: altered }); }
  catch (error) { rejected = (error as { code?: string }).code === "invalid_assertion"; }
  assert(rejected, "body hash mismatch must be rejected");
});

Deno.test("Deno receiver rejects revoked keys and inactive issuers", async () => {
  const revoked = structuredClone(registry);
  revoked["fixture-community-node"].keys["node-fixture-key"].revokedAt = fixture.nowSeconds - 1;
  let keyRejected = false;
  try { await verifyAlertRequestDeno({ ...base, keyRegistry: revoked }); }
  catch (error) { keyRejected = (error as { code?: string }).code === "invalid_assertion"; }
  assert(keyRejected, "revoked signing key must be rejected");

  const inactive = structuredClone(registry);
  inactive["fixture-community-node"].status = "suspended";
  let issuerRejected = false;
  try { await verifyAlertRequestDeno({ ...base, keyRegistry: inactive }); }
  catch (error) { issuerRejected = (error as { code?: string }).code === "issuer_not_allowed"; }
  assert(issuerRejected, "inactive issuer must be rejected");
});

Deno.test("Deno receiver rejects oversized bodies before crypto work", async () => {
  let rejected = false;
  try { await verifyAlertRequestDeno({ ...base, rawBody: new Uint8Array(256 * 1024 + 1) }); }
  catch (error) { rejected = (error as { code?: string }).code === "payload_limit_exceeded"; }
  assert(rejected, "oversized body must be rejected");
});

Deno.test("Deno receiver rejects non-Bearer and malformed compact assertions", async () => {
  for (const authorization of ["Basic abc", "Bearer a.b", "Bearer a.b.c.d"]) {
    let rejected = false;
    try { await verifyAlertRequestDeno({ ...base, authorization }); }
    catch (error) { rejected = (error as { code?: string }).code === "invalid_assertion"; }
    assert(rejected, "malformed assertion must be rejected");
  }
});


function encodeBase64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_");
}

async function signedRequest(payload: Record<string, unknown>, suffix: string) {
  const rawBody = new TextEncoder().encode(JSON.stringify(payload));
  const header = encodeBase64url(new TextEncoder().encode(JSON.stringify({
    alg: "ES256", kid: "node-fixture-key", typ: "JWT",
  })));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", rawBody));
  const claims = encodeBase64url(new TextEncoder().encode(JSON.stringify({
    iss: "fixture-community-node",
    aud: "racam-argentina-alert-gps-ingest",
    iat: fixture.nowSeconds,
    exp: fixture.nowSeconds + 90,
    jti: "synthetic-test-jti-" + suffix.padEnd(16, "x"),
    purpose: "alert-gps-report",
    schema_version: "1.1.0",
    payload_sha256: encodeBase64url(digest),
  })));
  const privateKey = await crypto.subtle.importKey(
    "jwk", fixture.privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, privateKey,
    new TextEncoder().encode(header + "." + claims),
  ));
  return {
    authorization: "Bearer " + header + "." + claims + "." + encodeBase64url(signature),
    rawBody,
  };
}

Deno.test("Deno receiver rejects reporter identity fields in the operational body", async () => {
  const payload = JSON.parse(new TextDecoder().decode(body));
  payload.reporter_admin = { verified_email: "private@example.invalid" };
  const request = await signedRequest(payload, "reporter-identity");
  let rejected = false;
  try { await verifyAlertRequestDeno({ ...request, keyRegistry: registry, nowSeconds: fixture.nowSeconds }); }
  catch (error) { rejected = (error as { code?: string }).code === "invalid_payload"; if (!rejected) throw new Error("reporter identity test failed with " + String((error as { code?: string }).code)); }
  assert(rejected, "reporter identity must be rejected by the event contract");
});

Deno.test("Deno receiver rejects more than two attachments even with a valid signature and hash", async () => {
  const payload = JSON.parse(new TextDecoder().decode(body));
  payload.attachments = [0, 1, 2].map(() => ({
    attachment_id: "123e4567-e89b-42d3-a456-426614174000",
    private_transfer_reference: "A".repeat(16),
    media_type: "image/jpeg",
    byte_size: 1024,
  }));
  const request = await signedRequest(payload, "too-many-attachments");
  let rejected = false;
  try { await verifyAlertRequestDeno({ ...request, keyRegistry: registry, nowSeconds: fixture.nowSeconds }); }
  catch (error) { rejected = (error as { code?: string }).code === "payload_limit_exceeded"; if (!rejected) throw new Error("attachment limit test failed with " + String((error as { code?: string }).code)); }
  assert(rejected, "more than two attachments must be rejected");
});

Deno.test("Deno receiver rejects unknown payload fields and invalid timestamps", async () => {
  const original = JSON.parse(new TextDecoder().decode(body));
  for (const [suffix, mutate] of [
    ["extra-field", (p: Record<string, unknown>) => { p.unexpected = true; }],
    ["bad-time", (p: Record<string, any>) => { p.created_at = "not-a-date"; }],
  ] as Array<[string, (p: any) => void]>) {
    const payload = structuredClone(original);
    mutate(payload);
    const request = await signedRequest(payload, suffix);
    let rejected = false;
    try { await verifyAlertRequestDeno({ ...request, keyRegistry: registry, nowSeconds: fixture.nowSeconds }); }
    catch (error) { rejected = (error as { code?: string }).code === "invalid_payload"; }
    assert(rejected, suffix + " must be rejected");
  }
});

Deno.test("Deno receiver rejects keys outside their notBefore and notAfter windows", async () => {
  for (const [field, value] of [["notBefore", fixture.nowSeconds + 1], ["notAfter", fixture.nowSeconds - 1]] as const) {
    const expired = structuredClone(registry);
    expired["fixture-community-node"].keys["node-fixture-key"][field] = value;
    let rejected = false;
    try { await verifyAlertRequestDeno({ ...base, keyRegistry: expired }); }
    catch (error) { rejected = (error as { code?: string }).code === "invalid_assertion"; }
    assert(rejected, field + " boundary must be enforced");
  }
});

Deno.test("Deno receiver rejects a modified ES256 signature", async () => {
  const parts = fixture.authorization.slice(7).split(".");
  const signature = parts[2];
  const replacement = signature.endsWith("A") ? "B" : "A";
  const authorization = "Bearer " + parts[0] + "." + parts[1] + "." + signature.slice(0, -1) + replacement;
  let rejected = false;
  try { await verifyAlertRequestDeno({ ...base, authorization }); }
  catch (error) { rejected = (error as { code?: string }).code === "invalid_assertion"; }
  assert(rejected, "modified signature must be rejected");
});
