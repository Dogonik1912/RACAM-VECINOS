import { verifyCommunityJws, type CommunityKeyRegistry } from "./community-jws.deno.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COMMUNITY = /^[a-z0-9][a-z0-9_-]{0,127}$/;
const HASH = /^[a-f0-9]{64}$/;
const MEDIA = ["image/jpeg", "image/png", "image/webp"];

export async function verifyAttachmentTicketDeno(input: {
  compactJws: string; expectedIssuer: string; expectedDestination: string;
  expectedGrantId: string; expectedIncidentId: string; expectedAssignmentVersion: number;
  expectedAttachmentId: string; keyRegistry: CommunityKeyRegistry; nowSeconds?: number;
}): Promise<Readonly<{
  issuerCommunityId: string; destinationCommunityId: string; grantId: string;
  incidentId: string; assignmentVersion: number; attachmentId: string;
  mediaType: string; byteSize: number; sha256: string; jti: string; expiresAt: number;
}>> {
  if (!COMMUNITY.test(input.expectedIssuer) || !COMMUNITY.test(input.expectedDestination) ||
      !UUID.test(input.expectedGrantId) || !UUID.test(input.expectedIncidentId) ||
      !UUID.test(input.expectedAttachmentId) || !Number.isSafeInteger(input.expectedAssignmentVersion) ||
      input.expectedAssignmentVersion < 1) throw new Error("invalid_attachment_ticket");
  let c: Record<string, unknown>;
  try {
    c = await verifyCommunityJws({ compactJws: input.compactJws,
      expectedIssuer: input.expectedIssuer, expectedAudience: input.expectedDestination,
      expectedPurpose: "alert-gps-attachment", keyRegistry: input.keyRegistry, nowSeconds: input.nowSeconds });
  } catch { throw new Error("invalid_attachment_ticket"); }
  const expected = ["contract_version","iss","aud","purpose","grant_id","incident_id",
    "assignment_version","attachment_id","media_type","byte_size","sha256","iat","exp","jti"];
  if (Object.keys(c).sort().join(",") !== expected.sort().join(",") ||
      c.contract_version !== "1.0.0" || c.grant_id !== input.expectedGrantId ||
      c.incident_id !== input.expectedIncidentId || c.assignment_version !== input.expectedAssignmentVersion ||
      c.attachment_id !== input.expectedAttachmentId || !MEDIA.includes(c.media_type as string) ||
      !Number.isSafeInteger(c.byte_size) || (c.byte_size as number) < 1 ||
      typeof c.sha256 !== "string" || !HASH.test(c.sha256)) throw new Error("invalid_attachment_ticket");
  return Object.freeze({
    issuerCommunityId: input.expectedIssuer, destinationCommunityId: input.expectedDestination,
    grantId: c.grant_id as string, incidentId: c.incident_id as string,
    assignmentVersion: c.assignment_version as number, attachmentId: c.attachment_id as string,
    mediaType: c.media_type as string, byteSize: c.byte_size as number,
    sha256: c.sha256 as string, jti: c.jti as string, expiresAt: c.exp as number,
  });
}
