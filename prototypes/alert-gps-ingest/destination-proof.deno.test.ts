import { verifyDestinationProofDeno } from "./destination-proof.deno.ts";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
function b64u(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
async function fixture(overrides: Record<string, unknown> = {}) {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"],
  ) as CryptoKeyPair;
  const pub = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const jwk = { kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y } as JsonWebKey;
  const claims = {
    iss: "tafi-4137", aud: "origin-1000", purpose: "alert-gps-transfer-request",
    grant_id: uuid(1), incident_id: uuid(2), assignment_version: 7,
    grant_sha256: b64u(new Uint8Array(32).fill(9)),
    iat: 1000, exp: 1090, jti: "destination-proof-jti-12345", ...overrides,
  };
  const header = { alg: "ES256", typ: "JWT", kid: "tafi-key-1" };
  const h = b64u(new TextEncoder().encode(JSON.stringify(header)));
  const p = b64u(new TextEncoder().encode(JSON.stringify(claims)));
  const input = new TextEncoder().encode(h + "." + p);
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, pair.privateKey, input,
  ));
  return {
    compactJws: h + "." + p + "." + b64u(signature),
    expectedGrantSha256: claims.grant_sha256 as string,
    keyRegistry: { "tafi-4137": { status: "active", keys: {
      "tafi-key-1": { jwk, status: "active", notBefore: 900, notAfter: 1200, revokedAt: null },
    } } },
  };
}
function args(f: Awaited<ReturnType<typeof fixture>>) {
  return {
    compactJws: f.compactJws, expectedIssuerCommunityId: "tafi-4137",
    expectedAudienceCommunityId: "origin-1000", expectedGrantId: uuid(1),
    expectedIncidentId: uuid(2), expectedAssignmentVersion: 7,
    expectedGrantSha256: f.expectedGrantSha256, keyRegistry: f.keyRegistry, nowSeconds: 1050,
  };
}
async function rejected(promise: Promise<unknown>, label: string) {
  let ok = false;
  try { await promise; } catch (e) { ok = e instanceof Error && e.message === "invalid_destination_proof"; }
  assert(ok, label + " must be rejected");
}

Deno.test("accepts a valid ES256 proof bound to exact grant, incident, destination and version", async () => {
  const f = await fixture();
  const result = await verifyDestinationProofDeno(args(f));
  assert(result.communityId === "tafi-4137", "destination identity");
  assert(result.incidentId === uuid(2) && result.grantId === uuid(1), "grant and incident binding");
  assert(result.assignmentVersion === 7 && result.grantSha256 === f.expectedGrantSha256, "version and hash binding");
  assert(Object.isFrozen(result), "immutable verified result");
});

Deno.test("rejects wrong issuer, audience, grant, incident, version, purpose and grant hash", async () => {
  for (const patch of [
    { iss: "other-community" }, { aud: "other-origin" }, { grant_id: uuid(8) },
    { incident_id: uuid(9) }, { assignment_version: 8 },
    { purpose: "alert-gps-transfer" },
  ]) {
    const f = await fixture(patch);
    await rejected(verifyDestinationProofDeno(args(f)), "claim substitution");
  }
  const hashFixture = await fixture();
  await rejected(verifyDestinationProofDeno({ ...args(hashFixture), expectedGrantSha256: b64u(new Uint8Array(32).fill(8)) }), "grant hash substitution");
});

Deno.test("rejects invalid time windows, extra claims, malformed JWS and invalid JTI", async () => {
  for (const patch of [
    { iat: 800, exp: 950 }, { iat: 1000, exp: 1201 },
    { iat: 1100, exp: 1150 }, { reporter_email: "private@example.invalid" },
    { jti: "short" },
  ]) {
    const f = await fixture(patch);
    await rejected(verifyDestinationProofDeno(args(f)), "invalid proof claims");
  }
  const f = await fixture();
  for (const compactJws of ["", "a.b", "a.b.c.d", f.compactJws + "="]) {
    await rejected(verifyDestinationProofDeno({ ...args(f), compactJws }), "malformed JWS");
  }
});

Deno.test("rejects tampered signatures and revoked or unknown destination keys", async () => {
  const f = await fixture();
  const parts = f.compactJws.split(".");
  const sig = parts[2].split("");
  sig[0] = sig[0] === "A" ? "B" : "A";
  await rejected(verifyDestinationProofDeno({ ...args(f), compactJws: parts[0] + "." + parts[1] + "." + sig.join("") }), "tampered signature");
  for (const patch of [{ status: "revoked" }, { revokedAt: 1040 }, { notAfter: 1049 }]) {
    const registry = structuredClone(f.keyRegistry);
    Object.assign(registry["tafi-4137"].keys["tafi-key-1"], patch);
    await rejected(verifyDestinationProofDeno({ ...args(f), keyRegistry: registry }), "revoked key");
  }
});
