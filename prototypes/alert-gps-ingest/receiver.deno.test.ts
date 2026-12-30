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
