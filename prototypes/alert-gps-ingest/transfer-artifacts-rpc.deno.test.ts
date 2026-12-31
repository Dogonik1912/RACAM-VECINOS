import {
  createAttachmentTransferClaim, createTransferReceiptAcceptance,
  type TransferArtifactsRpcClient,
} from "./transfer-artifacts-rpc.deno.ts";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const hash = "ab".repeat(32);

Deno.test("attachment claim adapter sends only opaque ids and one-time JTIs", async () => {
  let called = false;
  const client = { rpc: async (name: string, args: Record<string, unknown>) => {
    called = name === "claim_attachment_transfer_v1" &&
      args.p_ticket_jti === "ticket-jti-123456789" &&
      args.p_request_jti === "request-jti-12345678" &&
      !("description" in args) && !("coordinates" in args);
    return { data: true, error: null };
  } } as unknown as TransferArtifactsRpcClient;
  const ok = await createAttachmentTransferClaim(client)({
    grantId: uuid(1), issuerCommunityId: "origin-1000", destinationCommunityId: "tafi-4137",
    incidentId: uuid(2), assignmentVersion: 4, attachmentId: uuid(3),
    ticketJti: "ticket-jti-123456789", requestJti: "request-jti-12345678",
  });
  assert(ok && called, "attachment claim must use exact RPC and minimal arguments");
});

Deno.test("receipt adapter encodes hashes as bytea and sends metadata only", async () => {
  let seen: Record<string, unknown> | undefined;
  const client = { rpc: async (_name: string, args: Record<string, unknown>) => {
    seen = args; return { data: true, error: null };
  } } as unknown as TransferArtifactsRpcClient;
  const ok = await createTransferReceiptAcceptance(client)({
    receiptId: uuid(4), grantId: uuid(1), issuerCommunityId: "origin-1000",
    destinationCommunityId: "tafi-4137", incidentId: uuid(2), assignmentVersion: 4,
    receiptJti: "receipt-jti-123456789", projectionSha256: hash,
    receivedAt: "2026-12-31T00:00:00.000Z",
    attachmentReceipts: [{ attachmentId: uuid(3), sha256: hash }],
  });
  assert(ok, "valid receipt RPC must succeed");
  assert(seen?.p_projection_sha256 === "\\\\x" + hash, "projection digest must use PostgreSQL bytea hex");
  const rows = seen?.p_attachment_receipts as Array<Record<string, unknown>>;
  assert(rows.length === 1 && rows[0].attachment_id === uuid(3) && rows[0].sha256 === hash,
    "only attachment integrity metadata may be sent");
});

Deno.test("artifact RPC adapters fail closed on RPC errors, false, exceptions and invalid hashes", async () => {
  const failed = { rpc: async () => ({ data: true, error: new Error("db unavailable") }) } as unknown as TransferArtifactsRpcClient;
  assert(!(await createAttachmentTransferClaim(failed)({
    grantId: uuid(1), issuerCommunityId: "origin-1000", destinationCommunityId: "tafi-4137",
    incidentId: uuid(2), assignmentVersion: 4, attachmentId: uuid(3),
    ticketJti: "ticket-jti-123456789", requestJti: "request-jti-12345678",
  })), "RPC error must deny");
  const throwing = { rpc: async () => { throw new Error("network"); } } as unknown as TransferArtifactsRpcClient;
  assert(!(await createTransferReceiptAcceptance(throwing)({
    receiptId: uuid(4), grantId: uuid(1), issuerCommunityId: "origin-1000",
    destinationCommunityId: "tafi-4137", incidentId: uuid(2), assignmentVersion: 4,
    receiptJti: "receipt-jti-123456789", projectionSha256: hash, receivedAt: "2026-12-31T00:00:00Z",
    attachmentReceipts: [],
  })), "network failure must deny");
  assert(!(await createTransferReceiptAcceptance({ rpc: async () => ({ data: false, error: null }) } as unknown as TransferArtifactsRpcClient)({
    receiptId: uuid(4), grantId: uuid(1), issuerCommunityId: "origin-1000",
    destinationCommunityId: "tafi-4137", incidentId: uuid(2), assignmentVersion: 4,
    receiptJti: "receipt-jti-123456789", projectionSha256: "bad", receivedAt: "2026-12-31T00:00:00Z",
    attachmentReceipts: [],
  })), "invalid hash must deny");
});
