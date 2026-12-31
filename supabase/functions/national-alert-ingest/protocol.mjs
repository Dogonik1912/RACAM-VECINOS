const AUDIENCE = "racam-argentina-alert-gps-ingest";
const PURPOSE = "alert-gps-report";
const SCHEMA_VERSION = "1.0.0";
const MAX_LIFETIME_SECONDS = 120;
const CLOCK_SKEW_SECONDS = 30;
const MAX_BODY_BYTES = 256 * 1024;

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

function exactKeys(value, expected) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...expected].sort().join(",");
}

function decodeBase64url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) fail("invalid_assertion");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  let binary;
  try { binary = atob(padded); } catch { fail("invalid_assertion"); }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  if (encodeBase64url(bytes) !== value) fail("invalid_assertion");
  return bytes;
}

function encodeBase64url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  }
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function parseJsonBytes(bytes, code) {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    fail(code);
  }
}

function parseSegment(segment) {
  return parseJsonBytes(decodeBase64url(segment), "invalid_assertion");
}

export function readAssertionKeyReference(authorization) {
  if (typeof authorization !== "string" || !authorization.startsWith("Bearer ") ||
      authorization.length > 8192 || authorization.includes(",")) fail("invalid_assertion");
  const segments = authorization.slice(7).split(".");
  if (segments.length !== 3 || segments.some((part) => !part)) fail("invalid_assertion");
  const header = parseSegment(segments[0]);
  if (!exactKeys(header, ["alg", "kid", "typ"]) || header.alg !== "ES256" ||
      header.typ !== "JWT" || typeof header.kid !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(header.kid)) fail("invalid_assertion");
  const claims = parseSegment(segments[1]);
  if (!claims || typeof claims !== "object" || Array.isArray(claims) ||
      typeof claims.iss !== "string" || !claims.iss || claims.iss.length > 128 ||
      /\\s/.test(claims.iss)) fail("invalid_assertion");
  return Object.freeze({ issuer: claims.iss, keyId: header.kid });
}

function isUuid(value) {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isRfc3339(value) {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-](\d{2}):(\d{2}))$/.exec(value);
  if (!match) return false;
  const [, y, m, d, hh, mm, ss, , oh, om] = match;
  const year = Number(y), month = Number(m), day = Number(d);
  const hour = Number(hh), minute = Number(mm), second = Number(ss);
  const offsetHour = oh === undefined ? 0 : Number(oh);
  const offsetMinute = om === undefined ? 0 : Number(om);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59 ||
      offsetHour > 23 || offsetMinute > 59) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day >= 1 && day <= days && Number.isFinite(Date.parse(value));
}

function validatePayload(payload) {
  const keys = ["schema_version", "incident_id", "created_at", "category_code",
    "description", "location", "territory_hint", "attachments", "reporter_admin"];
  if (!exactKeys(payload, keys) || payload.schema_version !== SCHEMA_VERSION ||
      !isUuid(payload.incident_id) || !isRfc3339(payload.created_at)) fail("invalid_payload");
  if (typeof payload.category_code !== "string" || payload.category_code.trim().length < 1 ||
      payload.category_code.length > 64 || typeof payload.description !== "string" ||
      payload.description.trim().length < 1 || payload.description.length > 5000) fail("invalid_payload");

  const location = payload.location;
  if (!exactKeys(location, ["latitude", "longitude", "accuracy_meters", "captured_at", "method"]) ||
      typeof location.latitude !== "number" || !Number.isFinite(location.latitude) ||
      location.latitude < -90 || location.latitude > 90 ||
      typeof location.longitude !== "number" || !Number.isFinite(location.longitude) ||
      location.longitude < -180 || location.longitude > 180 ||
      !(location.accuracy_meters === null ||
        (typeof location.accuracy_meters === "number" && Number.isFinite(location.accuracy_meters) && location.accuracy_meters >= 0)) ||
      !(location.captured_at === null || isRfc3339(location.captured_at)) ||
      !["gps", "manual"].includes(location.method)) fail("invalid_payload");

  const territoryKeys = ["province_georef_id", "department_georef_id", "municipality_georef_id", "locality_georef_id", "postal_code"];
  const territory = payload.territory_hint;
  if (!exactKeys(territory, territoryKeys) ||
      territoryKeys.some((key) => !(territory[key] === null ||
        (typeof territory[key] === "string" && territory[key].length <= 32)))) fail("invalid_payload");

  if (!Array.isArray(payload.attachments)) fail("invalid_payload");
  if (payload.attachments.length > 2) fail("payload_limit_exceeded");
  for (const item of payload.attachments) {
    if (!exactKeys(item, ["attachment_id", "private_transfer_reference", "media_type", "byte_size"]) ||
        !isUuid(item.attachment_id) ||
        typeof item.private_transfer_reference !== "string" ||
        !/^[A-Za-z0-9_-]{16,256}$/.test(item.private_transfer_reference) ||
        !["image/jpeg", "image/png", "image/webp"].includes(item.media_type) ||
        !Number.isSafeInteger(item.byte_size) || item.byte_size <= 0 || item.byte_size > 10 * 1024 * 1024) {
      fail("invalid_payload");
    }
  }

  const reporter = payload.reporter_admin;
  if (!exactKeys(reporter, ["verified_email"]) || typeof reporter.verified_email !== "string" ||
      reporter.verified_email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reporter.verified_email)) fail("invalid_payload");
  return payload;
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function validatePublicJwk(jwk) {
  if (!exactKeys(jwk, ["kty", "crv", "x", "y"]) || jwk.kty !== "EC" || jwk.crv !== "P-256") {
    fail("invalid_assertion");
  }
  if (decodeBase64url(jwk.x).length !== 32 || decodeBase64url(jwk.y).length !== 32) fail("invalid_assertion");
}

export async function verifyAlertRequest({ authorization, rawBody, keyRecord, nowSeconds = Math.floor(Date.now() / 1000), cryptoImpl = globalThis.crypto }) {
  if (!(rawBody instanceof Uint8Array) || rawBody.length > MAX_BODY_BYTES) fail("payload_limit_exceeded");
  if (typeof authorization !== "string" || authorization.length > 8192 ||
      !authorization.startsWith("Bearer ") || authorization.includes(",")) fail("invalid_assertion");

  const compact = authorization.slice(7);
  const segments = compact.split(".");
  if (segments.length !== 3 || segments.some((part) => !part)) fail("invalid_assertion");
  const [encodedHeader, encodedClaims, encodedSignature] = segments;
  const header = parseSegment(encodedHeader);
  if (!exactKeys(header, ["alg", "kid", "typ"]) || header.alg !== "ES256" ||
      header.typ !== "JWT" || typeof header.kid !== "string" || header.kid.length < 1 || header.kid.length > 128) {
    fail("invalid_assertion");
  }

  const claims = parseSegment(encodedClaims);
  const required = ["iss", "aud", "iat", "exp", "jti", "purpose", "schema_version", "payload_sha256"];
  if (!exactKeys(claims, required) ||
      typeof claims.iss !== "string" || !claims.iss || claims.iss.length > 128 || /\s/.test(claims.iss) ||
      claims.aud !== AUDIENCE || claims.purpose !== PURPOSE || claims.schema_version !== SCHEMA_VERSION ||
      !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp) ||
      typeof claims.jti !== "string" || !/^[A-Za-z0-9_-]{16,256}$/.test(claims.jti)) fail("invalid_assertion");
  if (claims.exp <= claims.iat || claims.exp - claims.iat > MAX_LIFETIME_SECONDS ||
      claims.iat > nowSeconds + CLOCK_SKEW_SECONDS || claims.exp < nowSeconds - CLOCK_SKEW_SECONDS) {
    fail("invalid_assertion");
  }

  if (!keyRecord || keyRecord.status !== "active" || keyRecord.revoked_at !== null ||
      !Number.isFinite(Date.parse(keyRecord.not_before)) ||
      !Number.isFinite(Date.parse(keyRecord.not_after)) ||
      nowSeconds * 1000 < Date.parse(keyRecord.not_before) ||
      nowSeconds * 1000 > Date.parse(keyRecord.not_after)) fail("invalid_assertion");
  validatePublicJwk(keyRecord.public_jwk);

  let publicKey;
  try {
    publicKey = await cryptoImpl.subtle.importKey("jwk", keyRecord.public_jwk,
      { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  } catch {
    fail("invalid_assertion");
  }
  const signature = decodeBase64url(encodedSignature);
  if (signature.length !== 64) fail("invalid_assertion");
  const signingInput = new TextEncoder().encode(encodedHeader + "." + encodedClaims);
  let valid = false;
  try {
    valid = await cryptoImpl.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, publicKey, signature, signingInput);
  } catch {
    fail("invalid_assertion");
  }
  if (!valid) fail("invalid_assertion");

  const expectedHash = decodeBase64url(claims.payload_sha256);
  if (expectedHash.length !== 32) fail("invalid_assertion");
  const actualHash = new Uint8Array(await cryptoImpl.subtle.digest("SHA-256", rawBody));
  if (!constantTimeEqual(expectedHash, actualHash)) fail("invalid_assertion");

  const payload = validatePayload(parseJsonBytes(rawBody, "invalid_payload"));
  return Object.freeze({
    issuer: claims.iss,
    keyId: header.kid,
    incidentId: payload.incident_id,
    jti: claims.jti,
    categoryCode: payload.category_code,
    payloadHashHex: Array.from(actualHash, (b) => b.toString(16).padStart(2, "0")).join(""),
  });
}

export async function importReceiptSigningKey(privateJwk, cryptoImpl = globalThis.crypto) {
  const allowed = ["kty", "crv", "x", "y", "d", "key_ops", "ext", "alg"];
  if (!privateJwk || typeof privateJwk !== "object" || Array.isArray(privateJwk) ||
      Object.keys(privateJwk).some((key) => !allowed.includes(key)) ||
      !["kty", "crv", "x", "y", "d"].every((key) => key in privateJwk) ||
      privateJwk.kty !== "EC" || privateJwk.crv !== "P-256" ||
      (privateJwk.key_ops !== undefined &&
        (!Array.isArray(privateJwk.key_ops) || privateJwk.key_ops.length !== 1 || privateJwk.key_ops[0] !== "sign")) ||
      (privateJwk.ext !== undefined && privateJwk.ext !== true) ||
      (privateJwk.alg !== undefined && privateJwk.alg !== "ES256") ||
      decodeBase64url(privateJwk.x).length !== 32 ||
      decodeBase64url(privateJwk.y).length !== 32 ||
      decodeBase64url(privateJwk.d).length !== 32) fail("receipt_signing_not_configured");
  try {
    return await cryptoImpl.subtle.importKey("jwk", privateJwk,
      { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  } catch {
    fail("receipt_signing_not_configured");
  }
}

export async function signReceipt({ receipt, issuerSlug, keyId, signingKey, cryptoImpl = globalThis.crypto, nowSeconds = Math.floor(Date.now() / 1000) }) {
  const body = new TextEncoder().encode(JSON.stringify(receipt));
  const digest = new Uint8Array(await cryptoImpl.subtle.digest("SHA-256", body));
  const header = { alg: "ES256", kid: keyId, typ: "JWT" };
  const claims = {
    iss: "racam-argentina",
    aud: "community:" + issuerSlug,
    iat: nowSeconds,
    exp: nowSeconds + 120,
    jti: cryptoImpl.randomUUID().replaceAll("-", "_") + "receipt",
    purpose: "alert-gps-delivery-receipt",
    schema_version: "1.1.0",
    payload_sha256: encodeBase64url(digest),
  };
  const encodedHeader = encodeBase64url(new TextEncoder().encode(JSON.stringify(header)));
  const encodedClaims = encodeBase64url(new TextEncoder().encode(JSON.stringify(claims)));
  const signingInput = new TextEncoder().encode(encodedHeader + "." + encodedClaims);
  const signature = new Uint8Array(await cryptoImpl.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, signingKey, signingInput));
  return encodedHeader + "." + encodedClaims + "." + encodeBase64url(signature);
}

export function validateReceiptSigningConfig(keyId, privateJwk) {
  if (typeof keyId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(keyId) ||
      typeof privateJwk !== "object" || privateJwk === null) fail("receipt_signing_not_configured");
}
