import { createTransferAuthorizationRpcClaim } from "./transfer-authorization-rpc.deno.ts";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

const claim = {
  grantId: "00000000-0000-4000-8000-000000000001",
  grantJti: "grant-jti-1234567890",
  proofJti: "proof-jti-1234567890",
  incidentId: "00000000-0000-4000-8000-000000000002",
  issuerCommunityId: "00000000-0000-4000-8000-000000000003",
  destinationCommunityId: "00000000-0000-4000-8000-000000000004",
  assignmentVersion: 12,
  grantExpiresAt: 1090,
};

Deno.test("RPC adapter maps the claim to the exact private SQL function arguments", async () => {
  let invoked = false;
  const consume = createTransferAuthorizationRpcClaim({
    async rpc(name, args) {
      invoked = true;
      assert(name === "claim_transfer_authorization_v1", "exact RPC name");
      assert(args.p_grant_id === claim.grantId, "grant id mapped");
      assert(args.p_issuer_community_id === claim.issuerCommunityId, "issuer mapped");
      assert(args.p_destination_community_id === claim.destinationCommunityId, "destination mapped");
      assert(args.p_incident_id === claim.incidentId, "incident mapped");
      assert(args.p_assignment_version === claim.assignmentVersion, "version mapped");
      assert(args.p_grant_jti === claim.grantJti, "grant JTI mapped");
      assert(args.p_destination_proof_jti === claim.proofJti, "proof JTI mapped");
      return { data: true, error: null };
    },
  });
  assert(await consume(claim), "true RPC result accepted");
  assert(invoked, "RPC must be invoked");
});

Deno.test("RPC adapter denies false, malformed, and error responses", async () => {
  for (const response of [
    { data: false, error: null },
    { data: "true", error: null },
    { data: true, error: { code: "42501" } },
  ]) {
    const consume = createTransferAuthorizationRpcClaim({
      async rpc() { return response; },
    });
    assert(await consume(claim) === false, "non-success RPC response denied");
  }
});

Deno.test("RPC adapter denies thrown transport errors without leaking them", async () => {
  const consume = createTransferAuthorizationRpcClaim({
    async rpc() { throw new Error("sensitive transport detail"); },
  });
  assert(await consume(claim) === false, "transport exception denied");
});
