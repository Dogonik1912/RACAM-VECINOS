// Verifies a destination community's ES256 proof for one exact transfer grant.
// This verifies cryptographic identity and claims only; durable replay protection
// and live assignment checks remain the responsibility of the authorization RPC.
const PURPOSE = "alert-gps-transfer-request";
const MAX_LIFETIME_SECONDS = 120;
const CLOCK_SKEW_SECONDS = 30;

function reject(): never { throw new Error("invalid_destination_proof"); }
function exactKeys(value: unknown, expected: string[]): boolean {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...expected].sort().join(",");
}
function decode(value: unknown): Uint8Array<ArrayBuffer> {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) return reject();
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  let binary: string;
  try { binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4)); }
  catch { return reject(); }
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (encode(bytes) !== value) return reject();
  return bytes;
}
function encode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\\+/g, "-").replace(/\\//g, "_");
}
function parseSegment(segment: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decode(segment)));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return reject();
    return parsed;
  } catch { return reject(); }
}
function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function isCommunityId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,127}$/.test(value);
}
export async function verifyDestinationProofDeno(input: {
  compactJws: string;
  expectedIssuerCommunityId: string;
  expectedAudienceCommunityId: string;
  expectedGrantId: string;
  expectedIncidentId: string;
  expectedAssignmentVersion: number;
  expectedGrantSha256: string;
  keyRegistry: Record<string, { status: string; keys: Record<string, {
    jwk: JsonWebKey; status: string; notBefore: number; notAfter: number; revokedAt?: number | null;
  }> }>;
  nowSeconds?: number;
}): Promise<Readonly<{
  communityId: string; incidentId: string; grantId: string;
  assignmentVersion: number; grantSha256: string; jti: string;
}>> {
  if (typeof input.compactJws !== "string" ||
      !isCommunityId(input.expectedIssuerCommunityId) ||
      !isCommunityId(input.expectedAudienceCommunityId) ||
      !isUuid(input.expectedGrantId) || !isUuid(input.expectedIncidentId) ||
      !Number.isSafeInteger(input.expectedAssignmentVersion) || input.expectedAssignmentVersion < 1 ||
      decode(input.expectedGrantSha256).length !== 32) return reject();

  const parts = input.compactJws.split(".");
  if (parts.length !== 3 || parts.some((part) => !part)) return reject();
  const [encodedHeader, encodedClaims, encodedSignature] = parts;
  const header = parseSegment(encodedHeader);
  if (!exactKeys(header, ["alg", "kid", "typ"]) || header.alg !== "ES256" ||
      header.typ !== "JWT" || typeof header.kid !== "string" ||
      !/^[A-Za-z0-9._-]{1,128}$/.test(header.kid)) return reject();

  const claims = parseSegment(encodedClaims);
  if (!exactKeys(claims, [
    "iss", "aud", "purpose", "grant_id", "incident_id",
    "assignment_version", "grant_sha256", "iat", "exp", "jti",
  ]) || claims.iss !== input.expectedIssuerCommunityId ||
      claims.aud !== input.expectedAudienceCommunityId ||
      claims.purpose !== PURPOSE || claims.grant_id !== input.expectedGrantId ||
      claims.incident_id !== input.expectedIncidentId ||
      claims.assignment_version !== input.expectedAssignmentVersion ||
      claims.grant_sha256 !== input.expectedGrantSha256 ||
      !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp) ||
      typeof claims.jti !== "string" || !/^[A-Za-z0-9_-]{16,256}$/.test(claims.jti)) return reject();

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const iat = claims.iat as number, exp = claims.exp as number;
  if (exp <= iat || exp - iat > MAX_LIFETIME_SECONDS ||
      iat > now + CLOCK_SKEW_SECONDS || exp < now - CLOCK_SKEW_SECONDS) return reject();

  const issuer = input.keyRegistry[input.expectedIssuerCommunityId];
  if (!issuer || issuer.status !== "active") return reject();
  const record = issuer.keys?.[header.kid as string];
  if (!record || record.status !== "active" || record.revokedAt != null ||
      !Number.isSafeInteger(record.notBefore) || !Number.isSafeInteger(record.notAfter) ||
      record.notAfter <= record.notBefore || now < record.notBefore || now > record.notAfter) return reject();

  const jwk = record.jwk;
  if (!exactKeys(jwk, ["kty", "crv", "x", "y"]) || jwk.kty !== "EC" ||
      jwk.crv !== "P-256" || typeof jwk.x !== "string" || typeof jwk.y !== "string" ||
      decode(jwk.x).length !== 32 || decode(jwk.y).length !== 32) return reject();

  const signature = decode(encodedSignature);
  if (signature.length !== 64) return reject();
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" }, key, signature,
      new TextEncoder().encode(encodedHeader + "." + encodedClaims),
    );
    if (!valid) return reject();
  } catch { return reject(); }

  return Object.freeze({
    communityId: claims.iss as string,
    incidentId: claims.incident_id as string,
    grantId: claims.grant_id as string,
    assignmentVersion: claims.assignment_version as number,
    grantSha256: claims.grant_sha256 as string,
    jti: claims.jti as string,
  });
}
