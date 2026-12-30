// Isolated cryptographic/schema verifier for national ALERTA GPS transfer grants.
// This module does NOT consume JTI durably, introspect assignment state, or deliver data.
// Those operations must be implemented transactionally by the service adapter.
const ISSUER = "racam-argentina";
const PURPOSE = "alert-gps-transfer";
const MAX_LIFETIME_SECONDS = 120;
const CLOCK_SKEW_SECONDS = 30;
const REQUIRED_SCOPES = ["incident:read", "location:read"];
const ALLOWED_SCOPES = [...REQUIRED_SCOPES, "description:read"];

function reject(): never { throw new Error("invalid_transfer_grant"); }
function exactKeys(value: unknown, expected: string[]): boolean {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...expected].sort().join(",");
}
function b64uDecode(value: unknown): Uint8Array<ArrayBuffer> {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) return reject();
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  let binary: string;
  try { binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4)); }
  catch { return reject(); }
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (b64uEncode(bytes) !== value) return reject();
  return bytes;
}
function b64uEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function parseSegment(segment: string): Record<string, unknown> {
  try {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b64uDecode(segment)));
    if (!value || typeof value !== "object" || Array.isArray(value)) return reject();
    return value;
  } catch { return reject(); }
}
function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function isCommunityId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,127}$/.test(value);
}
function ownPublicJwk(jwk: unknown): JsonWebKey {
  if (!exactKeys(jwk, ["kty", "crv", "x", "y"])) return reject();
  const key = jwk as JsonWebKey;
  if (key.kty !== "EC" || key.crv !== "P-256" ||
      typeof key.x !== "string" || typeof key.y !== "string" ||
      b64uDecode(key.x).length !== 32 || b64uDecode(key.y).length !== 32) return reject();
  return key;
}
function validateClaims(claims: Record<string, unknown>, expectedDestination: string, now: number): void {
  const keys = [
    "contract_version", "iss", "aud", "purpose", "grant_id", "incident_id",
    "issuer_community_id", "destination_community_id", "assignment_version",
    "scope", "attachment_ids", "iat", "exp", "jti",
  ];
  if (!exactKeys(claims, keys)) return reject();
  if (claims.contract_version !== "1.0.0" || claims.iss !== ISSUER ||
      claims.aud !== expectedDestination || claims.destination_community_id !== expectedDestination ||
      claims.purpose !== PURPOSE) return reject();
  if (!isUuid(claims.grant_id) || !isUuid(claims.incident_id) ||
      !isCommunityId(claims.issuer_community_id) ||
      !isCommunityId(claims.destination_community_id)) return reject();
  if (!Number.isSafeInteger(claims.assignment_version) || (claims.assignment_version as number) < 1) return reject();
  if (!Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp)) return reject();
  const iat = claims.iat as number, exp = claims.exp as number;
  if (exp <= iat || exp - iat > MAX_LIFETIME_SECONDS ||
      iat > now + CLOCK_SKEW_SECONDS || exp < now - CLOCK_SKEW_SECONDS) return reject();
  if (typeof claims.jti !== "string" || !/^[A-Za-z0-9_-]{16,256}$/.test(claims.jti)) return reject();
  if (!Array.isArray(claims.scope) || claims.scope.length < 2 || claims.scope.length > 3 ||
      new Set(claims.scope).size !== claims.scope.length ||
      claims.scope.some((s) => typeof s !== "string" || !ALLOWED_SCOPES.includes(s)) ||
      REQUIRED_SCOPES.some((s) => !(claims.scope as string[]).includes(s))) return reject();
  if (!Array.isArray(claims.attachment_ids) || claims.attachment_ids.length > 2 ||
      claims.attachment_ids.some((id) => !isUuid(id)) ||
      new Set(claims.attachment_ids).size !== claims.attachment_ids.length) return reject();
}
export async function verifyTransferGrantDeno(input: {
  compactJws: string;
  expectedDestination: string;
  keyRegistry: Record<string, { status: string; keys: Record<string, {
    jwk: JsonWebKey; status: string; notBefore: number; notAfter: number; revokedAt?: number | null;
  }> }>;
  nowSeconds?: number;
}): Promise<Readonly<{
  grantId: string; incidentId: string; issuerCommunityId: string;
  destinationCommunityId: string; assignmentVersion: number;
  scopes: readonly string[]; attachmentIds: readonly string[]; jti: string; exp: number;
}>> {
  if (!isCommunityId(input.expectedDestination) || typeof input.compactJws !== "string") return reject();
  const parts = input.compactJws.split(".");
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) return reject();
  const [encodedHeader, encodedClaims, encodedSignature] = parts;
  const header = parseSegment(encodedHeader);
  if (!exactKeys(header, ["alg", "kid", "typ"]) ||
      header.alg !== "ES256" || header.typ !== "JWT" ||
      typeof header.kid !== "string" || !/^[A-Za-z0-9._-]{1,128}$/.test(header.kid)) return reject();
  const claims = parseSegment(encodedClaims);
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  validateClaims(claims, input.expectedDestination, now);
  const issuer = input.keyRegistry[ISSUER];
  if (!issuer || issuer.status !== "active") return reject();
  const record = issuer.keys?.[header.kid as string];
  if (!record || record.status !== "active" || record.revokedAt != null ||
      !Number.isSafeInteger(record.notBefore) || !Number.isSafeInteger(record.notAfter) ||
      record.notAfter <= record.notBefore || now < record.notBefore || now > record.notAfter) return reject();
  const jwk = ownPublicJwk(record.jwk);
  const signature = b64uDecode(encodedSignature);
  if (signature.length !== 64) return reject();
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  } catch { return reject(); }
  const signingInput = new TextEncoder().encode(encodedHeader + "." + encodedClaims);
  let valid = false;
  try {
    valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" }, key, signature, signingInput,
    );
  } catch { return reject(); }
  if (!valid) return reject();
  return Object.freeze({
    grantId: claims.grant_id as string,
    incidentId: claims.incident_id as string,
    issuerCommunityId: claims.issuer_community_id as string,
    destinationCommunityId: claims.destination_community_id as string,
    assignmentVersion: claims.assignment_version as number,
    scopes: Object.freeze([...(claims.scope as string[])]),
    attachmentIds: Object.freeze([...(claims.attachment_ids as string[])]),
    jti: claims.jti as string,
    exp: claims.exp as number,
  });
}
