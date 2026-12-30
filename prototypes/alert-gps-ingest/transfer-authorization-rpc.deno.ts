import type { AtomicClaim } from "./transfer-authorization.deno.ts";

/** Minimal Supabase/PostgREST RPC surface; no client construction or credentials here. */
export type TransferAuthorizationRpcClient = Readonly<{
  rpc: (
    functionName: "claim_transfer_authorization_v1",
    args: {
      p_grant_id: string;
      p_issuer_community_id: string;
      p_destination_community_id: string;
      p_incident_id: string;
      p_assignment_version: number;
      p_grant_jti: string;
      p_destination_proof_jti: string;
    },
  ) => Promise<Readonly<{ data: unknown; error: unknown | null }>>;
}>;

/**
 * Adapter for the private transactional RPC. A PostgREST error, malformed
 * response, false result, or thrown exception is a denial. Never log RPC args.
 * The caller must use a server-side client with the narrowly scoped service role.
 */
export function createTransferAuthorizationRpcClaim(
  client: TransferAuthorizationRpcClient,
): (claim: AtomicClaim) => Promise<boolean> {
  return async (claim) => {
    try {
      const { data, error } = await client.rpc("claim_transfer_authorization_v1", {
        p_grant_id: claim.grantId,
        p_issuer_community_id: claim.issuerCommunityId,
        p_destination_community_id: claim.destinationCommunityId,
        p_incident_id: claim.incidentId,
        p_assignment_version: claim.assignmentVersion,
        p_grant_jti: claim.grantJti,
        p_destination_proof_jti: claim.proofJti,
      });
      return error === null && data === true;
    } catch {
      return false;
    }
  };
}
