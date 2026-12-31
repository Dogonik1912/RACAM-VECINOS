export type AttachmentTransferClaim = Readonly<{
  grantId: string; issuerCommunityId: string; destinationCommunityId: string;
  incidentId: string; assignmentVersion: number; attachmentId: string;
  ticketJti: string; requestJti: string;
}>;
export type TransferReceiptClaim = Readonly<{
  receiptId: string; grantId: string; issuerCommunityId: string; destinationCommunityId: string;
  incidentId: string; assignmentVersion: number; receiptJti: string;
  projectionSha256: string; receivedAt: string;
  attachmentReceipts: readonly { attachmentId: string; sha256: string }[];
}>;
type RpcResult = Promise<Readonly<{ data: unknown; error: unknown | null }>>;
export type TransferArtifactsRpcClient = Readonly<{
  rpc: {
    (name: "claim_attachment_transfer_v1", args: {
      p_grant_id: string; p_issuer_community_id: string; p_destination_community_id: string;
      p_incident_id: string; p_assignment_version: number; p_attachment_id: string;
      p_ticket_jti: string; p_request_jti: string;
    }): RpcResult;
    (name: "accept_transfer_receipt_v1", args: {
      p_receipt_id: string; p_grant_id: string; p_issuer_community_id: string;
      p_destination_community_id: string; p_incident_id: string; p_assignment_version: number;
      p_receipt_jti: string; p_projection_sha256: string; p_received_at: string;
      p_attachment_receipts: Array<{ attachment_id: string; sha256: string }>;
    }): RpcResult;
  };
}>;

function hexBytea(value: string): string {
  if (!/^[a-f0-9]{64}$/.test(value)) throw new Error("invalid_artifact_hash");
  return "\\\\x" + value;
}

/** Fail-closed PostgREST adapters. Never log RPC arguments or signed tokens. */
export function createAttachmentTransferClaim(client: TransferArtifactsRpcClient) {
  return async (claim: AttachmentTransferClaim): Promise<boolean> => {
    try {
      const { data, error } = await client.rpc("claim_attachment_transfer_v1", {
        p_grant_id: claim.grantId,
        p_issuer_community_id: claim.issuerCommunityId,
        p_destination_community_id: claim.destinationCommunityId,
        p_incident_id: claim.incidentId,
        p_assignment_version: claim.assignmentVersion,
        p_attachment_id: claim.attachmentId,
        p_ticket_jti: claim.ticketJti,
        p_request_jti: claim.requestJti,
      });
      return error === null && data === true;
    } catch { return false; }
  };
}

export function createTransferReceiptAcceptance(client: TransferArtifactsRpcClient) {
  return async (claim: TransferReceiptClaim): Promise<boolean> => {
    try {
      if (!Array.isArray(claim.attachmentReceipts) || claim.attachmentReceipts.length > 2) return false;
      const { data, error } = await client.rpc("accept_transfer_receipt_v1", {
        p_receipt_id: claim.receiptId,
        p_grant_id: claim.grantId,
        p_issuer_community_id: claim.issuerCommunityId,
        p_destination_community_id: claim.destinationCommunityId,
        p_incident_id: claim.incidentId,
        p_assignment_version: claim.assignmentVersion,
        p_receipt_jti: claim.receiptJti,
        p_projection_sha256: hexBytea(claim.projectionSha256),
        p_received_at: claim.receivedAt,
        p_attachment_receipts: claim.attachmentReceipts.map(item => ({
          attachment_id: item.attachmentId, sha256: item.sha256,
        })),
      });
      return error === null && data === true;
    } catch { return false; }
  };
}
