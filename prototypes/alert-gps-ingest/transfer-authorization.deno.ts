import { verifyTransferGrantDeno } from "./transfer-grant.deno.ts";
import { verifyDestinationProofDeno } from "./destination-proof.deno.ts";

/**
 * Orchestrates transfer authorization only. No incident data or attachments are
 * returned. Production adapters MUST implement the atomic claim in PostgreSQL.
 */
export type TransferGrant = Awaited<ReturnType<typeof verifyTransferGrantDeno>>;

export type DestinationProof = Readonly<{
  communityId: string;
  incidentId: string;
  grantId: string;
  assignmentVersion: number;
  grantSha256: string;
  jti: string;
}>;

export type LiveAssignment = Readonly<{
  active: boolean;
  grantActive: boolean;
  destinationCommunityId: string;
  incidentId: string;
  assignmentVersion: number;
  grantId: string;
}>;

export type AtomicClaim = Readonly<{
  grantId: string;
  grantJti: string;
  proofJti: string;
  incidentId: string;
  issuerCommunityId: string;
  destinationCommunityId: string;
  assignmentVersion: number;
  grantExpiresAt: number;
}>;

export type TransferAuthorizationDependencies = Readonly<{
  verifyGrant: typeof verifyTransferGrantDeno;
  /** Optional test seam; production defaults to the built-in ES256 verifier. */
  verifyDestinationProof?: (input: {
    compactJws: string;
    expectedIssuerCommunityId: string;
    expectedAudienceCommunityId: string;
    expectedGrantId: string;
    expectedIncidentId: string;
    expectedAssignmentVersion: number;
    expectedGrantSha256: string;
    nowSeconds: number;
  }) => Promise<DestinationProof>;
  introspectGrant: (grantId: string) => Promise<LiveAssignment>;
  /**
   * Must be one database transaction. It must re-check current assignment
   * version/destination and insert unique grant_jti + proof_jti claims.
   * Return false for any replay, revocation, or assignment race.
   */
  claimAuthorizationAtomically: (claim: AtomicClaim) => Promise<boolean>;
  sha256Base64url: (value: string) => Promise<string>;
}>;

function deny(): never {
  throw new Error("transfer_authorization_denied");
}

function validateLiveAssignment(
  live: LiveAssignment,
  grant: TransferGrant,
): void {
  if (!live || live.active !== true || live.grantActive !== true ||
      live.grantId !== grant.grantId ||
      live.incidentId !== grant.incidentId ||
      live.destinationCommunityId !== grant.destinationCommunityId ||
      live.assignmentVersion !== grant.assignmentVersion) deny();
}

export async function authorizeCommunityTransfer(input: {
  grantJws: string;
  destinationProofJws: string;
  expectedDestination: string;
  keyRegistry: Parameters<typeof verifyTransferGrantDeno>[0]["keyRegistry"];
  nowSeconds?: number;
}, dependencies: TransferAuthorizationDependencies): Promise<Readonly<{
  grantId: string;
  incidentId: string;
  issuerCommunityId: string;
  destinationCommunityId: string;
  assignmentVersion: number;
  scopes: readonly string[];
  attachmentIds: readonly string[];
  expiresAt: number;
}>> {
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const grant = await dependencies.verifyGrant({
    compactJws: input.grantJws,
    expectedDestination: input.expectedDestination,
    keyRegistry: input.keyRegistry,
    nowSeconds: now,
  });

  const grantSha256 = await dependencies.sha256Base64url(input.grantJws);
  const verifyProof = dependencies.verifyDestinationProof ?? verifyDestinationProofDeno;
  const proof = await verifyProof({
    compactJws: input.destinationProofJws,
    expectedIssuerCommunityId: grant.destinationCommunityId,
    expectedAudienceCommunityId: grant.issuerCommunityId,
    expectedGrantId: grant.grantId,
    expectedIncidentId: grant.incidentId,
    expectedAssignmentVersion: grant.assignmentVersion,
    expectedGrantSha256: grantSha256,
    keyRegistry: input.keyRegistry,
    nowSeconds: now,
  });

  if (!proof || proof.communityId !== grant.destinationCommunityId ||
      proof.incidentId !== grant.incidentId || proof.grantId !== grant.grantId ||
      proof.assignmentVersion !== grant.assignmentVersion ||
      proof.grantSha256 !== grantSha256 ||
      typeof proof.jti !== "string" || !/^[A-Za-z0-9_-]{16,256}$/.test(proof.jti)) deny();

  // Online check fails closed. No fallback to cached assignment state.
  let live: LiveAssignment;
  try {
    live = await dependencies.introspectGrant(grant.grantId);
    validateLiveAssignment(live, grant);
  } catch {
    return deny();
  }

  // Critical race barrier: the database transaction must re-check the live
  // assignment version and atomically consume both one-time JTIs.
  let claimed = false;
  try {
    claimed = await dependencies.claimAuthorizationAtomically({
      grantId: grant.grantId,
      grantJti: grant.jti,
      proofJti: proof.jti,
      incidentId: grant.incidentId,
      issuerCommunityId: grant.issuerCommunityId,
      destinationCommunityId: grant.destinationCommunityId,
      assignmentVersion: grant.assignmentVersion,
      grantExpiresAt: grant.exp,
    });
  } catch {
    return deny();
  }
  if (claimed !== true) deny();

  return Object.freeze({
    grantId: grant.grantId,
    incidentId: grant.incidentId,
    issuerCommunityId: grant.issuerCommunityId,
    destinationCommunityId: grant.destinationCommunityId,
    assignmentVersion: grant.assignmentVersion,
    scopes: grant.scopes,
    attachmentIds: grant.attachmentIds,
    expiresAt: grant.exp,
  });
}
