import { authorizeCommunityTransfer } from "./transfer-authorization.deno.ts";
import { verifyDestinationProofDeno } from "./destination-proof.deno.ts";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
function assertDenied(promise: Promise<unknown>, message: string): Promise<void> {
  return promise.then(
    () => { throw new Error(message + " must be denied"); },
    (error) => {
      assert(error instanceof Error && error.message === "transfer_authorization_denied",
        message + " must fail with a generic denial");
    },
  );
}

const grant = {
  grantId: "00000000-0000-4000-8000-000000000001",
  incidentId: "00000000-0000-4000-8000-000000000002",
  issuerCommunityId: "origin-1000",
  destinationCommunityId: "tafi-4137",
  assignmentVersion: 7,
  scopes: Object.freeze(["incident:read", "location:read"]),
  attachmentIds: Object.freeze(["00000000-0000-4000-8000-000000000003"]),
  jti: "grant-jti-1234567890",
  exp: 1090,
};

function deps(patch: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const defaults = {
    verifyGrant: async () => verifiedGrant,
    verifyDestinationProof: async () => {
      calls.push("proof");
      return {
        communityId: grant.destinationCommunityId,
        incidentId: grant.incidentId,
        grantId: grant.grantId,
        assignmentVersion: grant.assignmentVersion,
        grantSha256: "sha256-grant",
        jti: "proof-jti-1234567890",
      };
    },
    introspectGrant: async () => {
      calls.push("introspection");
      return {
        active: true, grantActive: true,
        destinationCommunityId: grant.destinationCommunityId,
        incidentId: grant.incidentId,
        assignmentVersion: grant.assignmentVersion,
        grantId: grant.grantId,
      };
    },
    claimAuthorizationAtomically: async () => {
      calls.push("atomic-claim");
      return true;
    },
    sha256Base64url: async () => "sha256-grant",
    ...patch,
  };
  return { dependencies: defaults, calls };
}

const input = {
  grantJws: "synthetic-grant",
  destinationProofJws: "synthetic-destination-proof",
  expectedDestination: "tafi-4137",
  keyRegistry: {},
  nowSeconds: 1050,
};
const verifiedGrant = {
  grantId: grant.grantId, incidentId: grant.incidentId,
  issuerCommunityId: grant.issuerCommunityId,
  destinationCommunityId: grant.destinationCommunityId,
  assignmentVersion: grant.assignmentVersion,
  scopes: grant.scopes, attachmentIds: grant.attachmentIds,
  jti: grant.jti, exp: grant.exp,
};

Deno.test("requires live introspection before the atomic one-time claim", async () => {
  const { dependencies, calls } = deps();
  const result = await authorizeCommunityTransfer(input, dependencies as never);
  assert(result.grantId === grant.grantId, "authorized grant id returned");
  assert(calls.join(",") === "proof,introspection,atomic-claim",
    "must verify proof, introspect, then atomically claim");
  assert(!("description" in result), "must not return incident content");
});

Deno.test("fails closed when national introspection is unavailable", async () => {
  const { dependencies, calls } = deps({
    introspectGrant: async () => { calls.push("introspection"); throw new Error("network unavailable"); },
  });
  await assertDenied(authorizeCommunityTransfer(input, dependencies as never),
    "introspection outage");
  assert(!calls.includes("atomic-claim"), "must not claim or release data when introspection fails");
});

Deno.test("rejects revoked grants and stale assignment versions", async () => {
  for (const livePatch of [
    { active: false },
    { grantActive: false },
    { assignmentVersion: grant.assignmentVersion - 1 },
    { destinationCommunityId: "another-community" },
    { incidentId: "00000000-0000-4000-8000-000000000099" },
  ]) {
    const { dependencies, calls } = deps({
      introspectGrant: async () => ({
        active: true, grantActive: true,
        destinationCommunityId: grant.destinationCommunityId,
        incidentId: grant.incidentId,
        assignmentVersion: grant.assignmentVersion,
        grantId: grant.grantId,
        ...livePatch,
      }),
    });
    await assertDenied(authorizeCommunityTransfer(input, dependencies as never),
      "stale or revoked assignment");
    assert(!calls.includes("atomic-claim"), "must reject before consuming JTIs");
  }
});

Deno.test("rejects destination proof substitution and replay claim failures", async () => {
  const badProof = deps({
    verifyDestinationProof: async () => ({
      communityId: "attacker-community",
      incidentId: grant.incidentId,
      grantId: grant.grantId,
      assignmentVersion: grant.assignmentVersion,
      grantSha256: "sha256-grant",
      jti: "proof-jti-1234567890",
    }),
  });
  await assertDenied(authorizeCommunityTransfer(input, badProof.dependencies as never),
    "destination substitution");
  assert(!badProof.calls.includes("introspection"), "proof mismatch must stop before introspection");

  const replay = deps({ claimAuthorizationAtomically: async () => false });
  await assertDenied(authorizeCommunityTransfer(input, replay.dependencies as never),
    "durable replay or reassignment race");
});

Deno.test("rejects malformed destination proof JTI", async () => {
  const malformed = deps({
    verifyDestinationProof: async () => ({
      communityId: grant.destinationCommunityId,
      incidentId: grant.incidentId,
      grantId: grant.grantId,
      assignmentVersion: grant.assignmentVersion,
      grantSha256: "sha256-grant",
      jti: "short",
    }),
  });
  await assertDenied(authorizeCommunityTransfer(input, malformed.dependencies as never),
    "malformed destination proof");
});


function b64u(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replaceAll("+", "-").replaceAll("/", "_");
}

Deno.test("authorization uses the built-in ES256 destination proof verifier", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"],
  ) as CryptoKeyPair;
  const exported = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const jwk = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y } as JsonWebKey;
  const grantHash = b64u(new Uint8Array(32).fill(9));
  const header = b64u(new TextEncoder().encode(JSON.stringify({
    alg: "ES256", typ: "JWT", kid: "tafi-key-1",
  })));
  const claims = b64u(new TextEncoder().encode(JSON.stringify({
    iss: grant.destinationCommunityId,
    aud: grant.issuerCommunityId,
    purpose: "alert-gps-transfer-request",
    grant_id: grant.grantId,
    incident_id: grant.incidentId,
    assignment_version: grant.assignmentVersion,
    grant_sha256: grantHash,
    iat: 1000,
    exp: 1090,
    jti: "real-proof-jti-1234567890",
  })));
  const signingInput = header + "." + claims;
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, pair.privateKey,
    new TextEncoder().encode(signingInput),
  ));
  const registry = {
    [grant.destinationCommunityId]: {
      status: "active",
      keys: {
        "tafi-key-1": {
          jwk, status: "active", notBefore: 900, notAfter: 1200, revokedAt: null,
        },
      },
    },
  };
  const { dependencies, calls } = deps({
    verifyDestinationProof: undefined,
    sha256Base64url: async () => grantHash,
  });
  const verifiedProof = await verifyDestinationProofDeno({
    compactJws: signingInput + "." + b64u(signature),
    expectedIssuerCommunityId: grant.destinationCommunityId,
    expectedAudienceCommunityId: grant.issuerCommunityId,
    expectedGrantId: grant.grantId,
    expectedIncidentId: grant.incidentId,
    expectedAssignmentVersion: grant.assignmentVersion,
    expectedGrantSha256: grantHash,
    keyRegistry: registry,
    nowSeconds: 1050,
  });
  assert(verifiedProof.communityId === grant.destinationCommunityId, "cryptographic verifier binds destination");
  assert(verifiedProof.grantSha256 === grantHash, "cryptographic verifier binds grant hash");
  assert(verifiedProof.jti === "real-proof-jti-1234567890", "cryptographic verifier returns proof JTI");
  const result = await authorizeCommunityTransfer({
    ...input,
    keyRegistry: registry,
    destinationProofJws: signingInput + "." + b64u(signature),
  }, dependencies as never);
  assert(result.destinationCommunityId === grant.destinationCommunityId,
    "real ES256 proof authorizes the expected destination");
  assert(calls.join(",") === "introspection,atomic-claim",
    "built-in verifier runs before introspection and atomic claim");
});
