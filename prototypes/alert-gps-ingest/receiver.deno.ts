const AUDIENCE = "racam-argentina-alert-gps-ingest";
const PURPOSE = "alert-gps-report";
const SCHEMA_VERSION = "1.1.0";
const MAX_LIFETIME_SECONDS = 120;
const CLOCK_SKEW_SECONDS = 30;
const MAX_BODY_BYTES = 256 * 1024;

function fail(code: string): never {
  throw Object.assign(new Error(code), { code });
}
function decodeBase64urlStrict(value: unknown): Uint8Array {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) fail("invalid_assertion");
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  let binary: string;
  try { binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4)); }
  catch { return fail("invalid_assertion"); }
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  if (toBase64url(bytes) !== value) fail("invalid_assertion");
  return bytes;
}
function toBase64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function parseJsonBytes(bytes: Uint8Array, code: string): any {
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { return fail(code); }
}
function parseJsonSegment(segment: string): any {
  return parseJsonBytes(decodeBase64urlStrict(segment), "invalid_assertion");
}
function hasExactKeys(value: any, expected: string[]): boolean {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...expected].sort().join(",");
}
function isUuid(value: unknown): boolean {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function isRfc3339(value: unknown): boolean {
  return typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value));
}
function validatePayload(p: any): void {
  const top = ["schema_version","incident_id","created_at","category_code","description","location","territory_hint","attachments"];
  if (!hasExactKeys(p, top) || p.schema_version !== SCHEMA_VERSION || !isUuid(p.incident_id) || !isRfc3339(p.created_at)) fail("invalid_payload");
  if (typeof p.category_code !== "string" || p.category_code.length < 1 || p.category_code.length > 64 ||
      typeof p.description !== "string" || p.description.trim().length < 1 || p.description.length > 5000) fail("invalid_payload");
  const l = p.location;
  if (!hasExactKeys(l, ["latitude","longitude","accuracy_meters","captured_at","method"]) ||
      typeof l.latitude !== "number" || !Number.isFinite(l.latitude) || l.latitude < -90 || l.latitude > 90 ||
      typeof l.longitude !== "number" || !Number.isFinite(l.longitude) || l.longitude < -180 || l.longitude > 180 ||
      !(l.accuracy_meters === null || (typeof l.accuracy_meters === "number" && Number.isFinite(l.accuracy_meters) && l.accuracy_meters >= 0)) ||
      !(l.captured_at === null || isRfc3339(l.captured_at)) || !["gps","manual"].includes(l.method)) fail("invalid_payload");
  const t = p.territory_hint;
  const territoryKeys = ["province_georef_id","department_georef_id","municipality_georef_id","locality_georef_id","postal_code"];
  if (!hasExactKeys(t, territoryKeys) || territoryKeys.some((k) => !(t[k] === null || (typeof t[k] === "string" && t[k].length <= 32)))) fail("invalid_payload");
  if (!Array.isArray(p.attachments)) fail("invalid_payload");
  if (p.attachments.length > 2) fail("payload_limit_exceeded");
  for (const a of p.attachments) {
    if (!hasExactKeys(a, ["attachment_id","private_transfer_reference","media_type","byte_size"]) ||
        !isUuid(a.attachment_id) || typeof a.private_transfer_reference !== "string" ||
        !/^[A-Za-z0-9_-]{16,256}$/.test(a.private_transfer_reference) ||
        !["image/jpeg","image/png","image/webp"].includes(a.media_type) ||
        !Number.isSafeInteger(a.byte_size) || a.byte_size <= 0 || a.byte_size > 10 * 1024 * 1024) fail("invalid_payload");
  }
}
function toOwnedArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}
function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
export async function verifyAlertRequestDeno({
  authorization, rawBody, keyRegistry, consumedJtis = new Set<string>(),
  nowSeconds = Math.floor(Date.now() / 1000),
}: {
  authorization: string; rawBody: Uint8Array; keyRegistry: Record<string, any>;
  consumedJtis?: Set<string>; nowSeconds?: number;
}) {
  if (!(rawBody instanceof Uint8Array)) fail("invalid_payload");
  if (rawBody.byteLength > MAX_BODY_BYTES) fail("payload_limit_exceeded");
  if (typeof authorization !== "string" || !authorization.startsWith("Bearer ")) fail("invalid_assertion");
  const parts = authorization.slice(7).split(".");
  if (parts.length !== 3 || parts.some((v) => !v)) fail("invalid_assertion");
  const [encodedHeader, encodedClaims, encodedSignature] = parts;
  const header = parseJsonSegment(encodedHeader);
  if (!header || header.alg !== "ES256" || header.typ !== "JWT" || typeof header.kid !== "string" ||
      Object.keys(header).some((k) => !["alg","kid","typ"].includes(k))) fail("invalid_assertion");
  const claims = parseJsonSegment(encodedClaims);
  const required = ["iss","aud","iat","exp","jti","purpose","schema_version","payload_sha256"];
  if (!hasExactKeys(claims, required)) fail("invalid_assertion");
  if (typeof claims.iss !== "string" || typeof claims.aud !== "string" || typeof claims.purpose !== "string" ||
      typeof claims.schema_version !== "string" || !Number.isSafeInteger(claims.iat) ||
      !Number.isSafeInteger(claims.exp) || typeof claims.jti !== "string" ||
      !/^[A-Za-z0-9_-]{16,256}$/.test(claims.jti)) fail("invalid_assertion");
  if (claims.aud !== AUDIENCE || claims.purpose !== PURPOSE || claims.schema_version !== SCHEMA_VERSION) fail("invalid_assertion");
  if (claims.exp <= claims.iat || claims.exp - claims.iat > MAX_LIFETIME_SECONDS ||
      claims.iat > nowSeconds + CLOCK_SKEW_SECONDS || claims.exp < nowSeconds - CLOCK_SKEW_SECONDS) fail("invalid_assertion");
  const replayKey = claims.iss + ":" + claims.jti;
  if (consumedJtis.has(replayKey)) fail("replay_detected");
  const issuer = keyRegistry?.[claims.iss];
  if (!issuer || issuer.status !== "active") fail("issuer_not_allowed");
  const keyRecord = issuer.keys?.[header.kid];
  if (!keyRecord || keyRecord.revokedAt != null || !Number.isSafeInteger(keyRecord.notBefore) ||
      !Number.isSafeInteger(keyRecord.notAfter) || keyRecord.notAfter <= keyRecord.notBefore ||
      nowSeconds < keyRecord.notBefore || nowSeconds > keyRecord.notAfter) fail("invalid_assertion");
  const jwk = keyRecord.jwk;
  if (!hasExactKeys(jwk, ["kty","crv","x","y"]) || jwk.kty !== "EC" || jwk.crv !== "P-256" ||
      decodeBase64urlStrict(jwk.x).length !== 32 || decodeBase64urlStrict(jwk.y).length !== 32) fail("invalid_assertion");
  const signature = decodeBase64urlStrict(encodedSignature);
  if (signature.length !== 64) fail("invalid_assertion");
  let publicKey: CryptoKey;
  try { publicKey = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]); }
  catch { return fail("invalid_assertion"); }
  const signingInput = new TextEncoder().encode(encodedHeader + "." + encodedClaims);
  const signatureOk = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, publicKey, toOwnedArrayBuffer(signature), toOwnedArrayBuffer(signingInput));
  if (!signatureOk) fail("invalid_assertion");
  const expectedHash = decodeBase64urlStrict(claims.payload_sha256);
  if (expectedHash.length !== 32) fail("invalid_assertion");
  const actualHash = new Uint8Array(await crypto.subtle.digest("SHA-256", toOwnedArrayBuffer(rawBody)));
  if (!equalBytes(expectedHash, actualHash)) fail("invalid_assertion");
  const payload = parseJsonBytes(rawBody, "invalid_payload");
  validatePayload(payload);
  consumedJtis.add(replayKey);
  const payloadHashHex = Array.from(actualHash, (byte) => byte.toString(16).padStart(2, "0")).join("");
  // Only the minimum national projection leaves this verifier. Description,
  // coordinates, territory hints, reporter data and attachment references stay local.
  return Object.freeze({
    issuer: claims.iss,
    incidentId: payload.incident_id,
    jti: claims.jti,
    categoryCode: payload.category_code,
    payloadHashHex,
  });
}
