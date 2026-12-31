import { verifyCommunityJws, type CommunityKeyRegistry } from "./community-jws.deno.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COMMUNITY = /^[a-z0-9][a-z0-9_-]{0,127}$/;
const HASH = /^[a-f0-9]{64}$/;

export async function verifyTransferReceiptDeno(input: {
  compactJws: string; expectedDestination: string; expectedIssuerCommunityId: string;
  expectedIncidentId: string; expectedAssignmentVersion: number; expectedProjectionSha256: string;
  expectedAttachmentReceipts: readonly { attachmentId: string; sha256: string }[];
  keyRegistry: CommunityKeyRegistry; nowSeconds?: number;
}): Promise<Readonly<{
  receiptId: string; incidentId: string; issuerCommunityId: string;
  destinationCommunityId: string; assignmentVersion: number; projectionSha256: string;
  attachmentReceipts: readonly { attachmentId: string; sha256: string }[];
  receivedAt: string; jti: string; expiresAt: number;
}>> {
  if (!COMMUNITY.test(input.expectedDestination) || !COMMUNITY.test(input.expectedIssuerCommunityId) ||
      !UUID.test(input.expectedIncidentId) || !Number.isSafeInteger(input.expectedAssignmentVersion) ||
      input.expectedAssignmentVersion < 1 || !HASH.test(input.expectedProjectionSha256) ||
      input.expectedAttachmentReceipts.length > 2) throw new Error("invalid_transfer_receipt");
  let c: Record<string, unknown>;
  try {
    c = await verifyCommunityJws({ compactJws: input.compactJws,
      expectedIssuer: input.expectedDestination, expectedAudience: "racam-argentina-alert-gps",
      expectedPurpose: "alert-gps-transfer-receipt", keyRegistry: input.keyRegistry, nowSeconds: input.nowSeconds });
  } catch { throw new Error("invalid_transfer_receipt"); }
  const expected = ["contract_version","iss","aud","purpose","receipt_id","incident_id",
    "issuer_community_id","destination_community_id","assignment_version","projection_sha256",
    "attachment_receipts","received_at","iat","exp","jti"];
  if (Object.keys(c).sort().join(",") !== expected.sort().join(",") || c.contract_version !== "1.0.0" ||
      c.receipt_id === undefined || !UUID.test(c.receipt_id as string) ||
      c.incident_id !== input.expectedIncidentId || c.issuer_community_id !== input.expectedIssuerCommunityId ||
      c.destination_community_id !== input.expectedDestination ||
      c.assignment_version !== input.expectedAssignmentVersion ||
      c.projection_sha256 !== input.expectedProjectionSha256 ||
      typeof c.received_at !== "string" || !Number.isFinite(Date.parse(c.received_at)) ||
      !Array.isArray(c.attachment_receipts) || c.attachment_receipts.length > 2) {
    throw new Error("invalid_transfer_receipt");
  }
  const actual = c.attachment_receipts as Array<Record<string, unknown>>;
  const normalize = (items: readonly { attachmentId: string; sha256: string }[]) =>
    items.map(x => x.attachmentId + ":" + x.sha256).sort().join("|");
  const validActual = actual.every(x => x && Object.keys(x).sort().join(",") === "attachment_id,sha256" &&
    typeof x.attachment_id === "string" && UUID.test(x.attachment_id) &&
    typeof x.sha256 === "string" && HASH.test(x.sha256));
  const expectedPairs = input.expectedAttachmentReceipts.map(x => ({ attachment_id: x.attachmentId, sha256: x.sha256 }));
  if (!validActual || new Set(actual.map(x => x.attachment_id)).size !== actual.length ||
      normalize(actual.map(x => ({ attachmentId: x.attachment_id as string, sha256: x.sha256 as string }))) !==
      normalize(input.expectedAttachmentReceipts) || expectedPairs.some(x => !UUID.test(x.attachment_id) || !HASH.test(x.sha256))) {
    throw new Error("invalid_transfer_receipt");
  }
  return Object.freeze({
    receiptId: c.receipt_id as string, incidentId: c.incident_id as string,
    issuerCommunityId: c.issuer_community_id as string, destinationCommunityId: c.destination_community_id as string,
    assignmentVersion: c.assignment_version as number, projectionSha256: c.projection_sha256 as string,
    attachmentReceipts: Object.freeze(actual.map(x => Object.freeze({
      attachmentId: x.attachment_id as string, sha256: x.sha256 as string,
    }))),
    receivedAt: c.received_at as string, jti: c.jti as string, expiresAt: c.exp as number,
  });
}
