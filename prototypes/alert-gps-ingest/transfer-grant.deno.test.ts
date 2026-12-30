import { verifyTransferGrantDeno } from "./transfer-grant.deno.ts";

const encoder = new TextEncoder();
function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
function b64u(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
async function fixture(overrides: Record<string, unknown> = {}) {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"],
  ) as CryptoKeyPair;
  const exported = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const jwk = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y } as JsonWebKey;
  const claims = {
    contract_version: "1.0.0", iss: "racam-argentina", aud: "tafi-4137",
    purpose: "alert-gps-transfer", grant_id: uuid(1), incident_id: uuid(2),
    issuer_community_id: "origin-1000", destination_community_id: "tafi-4137",
    assignment_version: 3, scope: ["incident:read", "location:read"],
    attachment_ids: [uuid(4)], iat: 1000, exp: 1090, jti: "transfer-jti-123456789",
    ...overrides,
  };
  const header = { alg: "ES256", typ: "JWT", kid: "national-test-key" };
  const h = b64u(encoder.encode(JSON.stringify(header)));
  const p = b64u(encoder.encode(JSON.stringify(claims)));
  const input = encoder.encode(h + "." + p);
  const sig = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, pair.privateKey, input,
  ));
  const compactJws = h + "." + p + "." + b64u(sig);
  const keyRegistry = {
    "racam-argentina": {
      status: "active",
      keys: {
        "national-test-key": {
          status: "active", jwk, notBefore: 900, notAfter: 1200, revokedAt: null,
        },
      },
    },
  };
  return { compactJws, keyRegistry, claims, sig };
}
async function rejected(promise: Promise<unknown>, label: string) {
  let didReject = false;
  try { await promise; } catch (error) {
    didReject = error instanceof Error && error.message === "invalid_transfer_grant";
  }
  assert(didReject, label + " must be rejected");
}

Deno.test("accepts valid ES256 grant for the exact assigned destination", async () => {
  const f = await fixture();
  const result = await verifyTransferGrantDeno({
    compactJws: f.compactJws, expectedDestination: "tafi-4137",
    keyRegistry: f.keyRegistry, nowSeconds: 1050,
  });
  assert(result.incidentId === uuid(2), "incident id must be returned");
  assert(result.destinationCommunityId === "tafi-4137", "destination must be bound");
  assert(result.assignmentVersion === 3, "assignment version must be returned");
  assert(result.attachmentIds.length === 1, "authorized attachment id must be returned");
  assert(Object.isFrozen(result) && Object.isFrozen(result.scopes), "result and arrays must be immutable");
});

Deno.test("rejects a different expected destination even when signature is valid", async () => {
  const f = await fixture();
  await rejected(verifyTransferGrantDeno({
    compactJws: f.compactJws, expectedDestination: "other-town",
    keyRegistry: f.keyRegistry, nowSeconds: 1050,
  }), "destination substitution");
});

Deno.test("rejects expired, overlong, and not-yet-valid grants", async () => {
  for (const [claims, now] of [
    [{ iat: 800, exp: 950 }, 1000],
    [{ iat: 1000, exp: 1201 }, 1050],
    [{ iat: 1100, exp: 1150 }, 1000],
  ] as Array<[Record<string, unknown>, number]>) {
    const f = await fixture(claims);
    await rejected(verifyTransferGrantDeno({
      compactJws: f.compactJws, expectedDestination: "tafi-4137",
      keyRegistry: f.keyRegistry, nowSeconds: now,
    }), "invalid time window");
  }
});

Deno.test("requires both incident and location scopes and rejects unknown or duplicate scopes", async () => {
  for (const scope of [
    ["incident:read"], ["location:read"], ["incident:read", "location:read", "admin:*"],
    ["incident:read", "location:read", "location:read"],
  ]) {
    const f = await fixture({ scope });
    await rejected(verifyTransferGrantDeno({
      compactJws: f.compactJws, expectedDestination: "tafi-4137",
      keyRegistry: f.keyRegistry, nowSeconds: 1050,
    }), "invalid scope");
  }
});

Deno.test("rejects more than two attachments, invalid ids, and duplicates", async () => {
  for (const attachment_ids of [
    [uuid(4), uuid(5), uuid(6)], ["not-a-uuid"], [uuid(4), uuid(4)],
  ]) {
    const f = await fixture({ attachment_ids });
    await rejected(verifyTransferGrantDeno({
      compactJws: f.compactJws, expectedDestination: "tafi-4137",
      keyRegistry: f.keyRegistry, nowSeconds: 1050,
    }), "invalid attachment allowlist");
  }
});

Deno.test("rejects extra claims and wrong contract/purpose/issuer", async () => {
  for (const overrides of [
    { reporter_email: "private@example.invalid" },
    { contract_version: "2.0.0" },
    { purpose: "other-purpose" },
    { iss: "untrusted-issuer" },
  ]) {
    const f = await fixture(overrides);
    await rejected(verifyTransferGrantDeno({
      compactJws: f.compactJws, expectedDestination: "tafi-4137",
      keyRegistry: f.keyRegistry, nowSeconds: 1050,
    }), "unexpected claim value");
  }
});

Deno.test("rejects tampered signature, unknown kid, and revoked/expired signing keys", async () => {
  const f = await fixture();
  const parts = f.compactJws.split(".");
  const badSig = f.sig.slice(); badSig[0] ^= 1;
  const tampered = parts[0] + "." + parts[1] + "." + b64u(badSig);
  await rejected(verifyTransferGrantDeno({
    compactJws: tampered, expectedDestination: "tafi-4137",
    keyRegistry: f.keyRegistry, nowSeconds: 1050,
  }), "tampered signature");
  const unknownKid = parts[0].replace("national-test-key", "unknown-key");
  await rejected(verifyTransferGrantDeno({
    compactJws: unknownKid + "." + parts[1] + "." + parts[2],
    expectedDestination: "tafi-4137", keyRegistry: f.keyRegistry, nowSeconds: 1050,
  }), "unknown key id");
  for (const patch of [{ status: "revoked" }, { revokedAt: 1040 }, { notAfter: 1049 }]) {
    const registry = structuredClone(f.keyRegistry);
    Object.assign(registry["racam-argentina"].keys["national-test-key"], patch);
    await rejected(verifyTransferGrantDeno({
      compactJws: f.compactJws, expectedDestination: "tafi-4137",
      keyRegistry: registry, nowSeconds: 1050,
    }), "revoked or inactive key");
  }
});

Deno.test("rejects malformed compact JWS and non-canonical base64url", async () => {
  const f = await fixture();
  for (const compactJws of ["", "a.b", "a.b.c.d", "a*.b.c", f.compactJws + "="]) {
    await rejected(verifyTransferGrantDeno({
      compactJws, expectedDestination: "tafi-4137",
      keyRegistry: f.keyRegistry, nowSeconds: 1050,
    }), "malformed compact JWS");
  }
});
