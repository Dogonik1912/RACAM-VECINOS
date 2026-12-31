import {
  createHash,
  createPublicKey,
  timingSafeEqual,
  verify as cryptoVerify,
} from "node:crypto";

const AUDIENCE = "racam-argentina-alert-gps-ingest";
const PURPOSE = "alert-gps-report";
const SCHEMA_VERSION = "1.0.0";
const MAX_LIFETIME_SECONDS = 120;
const CLOCK_SKEW_SECONDS = 30;

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

function decodeBase64urlStrict(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    fail("invalid_assertion");
  }
  const decoded = Buffer.from(value, "base64url");
  if (decoded.toString("base64url") !== value) fail("invalid_assertion");
  return decoded;
}

function parseJsonBytes(bytes, errorCode) {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return JSON.parse(text);
  } catch {
    fail(errorCode);
  }
}

function parseJsonSegment(segment) {
  return parseJsonBytes(decodeBase64urlStrict(segment), "invalid_assertion");
}


function validatePublicP256Jwk(jwk) {
  if (!jwk || typeof jwk !== "object" || Array.isArray(jwk)) fail("invalid_assertion");
  const keys = Object.keys(jwk).sort();
  if (keys.join(",") !== "crv,kty,x,y" ||
      jwk.kty !== "EC" || jwk.crv !== "P-256") {
    fail("invalid_assertion");
  }
  const x = decodeBase64urlStrict(jwk.x);
  const y = decodeBase64urlStrict(jwk.y);
  if (x.length !== 32 || y.length !== 32) fail("invalid_assertion");
  return createPublicKey({ key: jwk, format: "jwk" });
}

function hasExactKeys(value, expected) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...expected].sort().join(",");
}

function isUuid(value) {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isRfc3339(value) {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-](\d{2}):(\d{2}))$/.exec(value);
  if (!match) return false;

  const [, yearText, monthText, dayText, hourText, minuteText, secondText,
    , offsetHourText, offsetMinuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const offsetHour = offsetHourText === undefined ? 0 : Number(offsetHourText);
  const offsetMinute = offsetMinuteText === undefined ? 0 : Number(offsetMinuteText);

  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59 ||
      offsetHour > 23 || offsetMinute > 59) return false;

  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30,
    31, 31, 30, 31, 30, 31][month - 1];
  return day >= 1 && day <= daysInMonth && Number.isFinite(Date.parse(value));
}

function validatePayload(payload) {
  const topKeys = ["schema_version", "incident_id", "created_at", "category_code",
    "description", "location", "territory_hint", "attachments", "reporter_admin"];
  if (!hasExactKeys(payload, topKeys) || payload.schema_version !== SCHEMA_VERSION ||
      !isUuid(payload.incident_id) || !isRfc3339(payload.created_at)) {
    fail("invalid_payload");
  }
  if (typeof payload.category_code !== "string" ||
      payload.category_code.length < 1 || payload.category_code.length > 64 ||
      typeof payload.description !== "string" ||
      payload.description.trim().length < 1 || payload.description.length > 5000) {
    fail("invalid_payload");
  }

  const location = payload.location;
  if (!hasExactKeys(location, ["latitude", "longitude", "accuracy_meters", "captured_at", "method"]) ||
      typeof location.latitude !== "number" || !Number.isFinite(location.latitude) ||
      location.latitude < -90 || location.latitude > 90 ||
      typeof location.longitude !== "number" || !Number.isFinite(location.longitude) ||
      location.longitude < -180 || location.longitude > 180 ||
      !(location.accuracy_meters === null ||
        (typeof location.accuracy_meters === "number" &&
          Number.isFinite(location.accuracy_meters) && location.accuracy_meters >= 0)) ||
      !(location.captured_at === null || isRfc3339(location.captured_at)) ||
      !["gps", "manual"].includes(location.method)) {
    fail("invalid_payload");
  }

  const territory = payload.territory_hint;
  const territoryKeys = ["province_georef_id", "department_georef_id",
    "municipality_georef_id", "locality_georef_id", "postal_code"];
  if (!hasExactKeys(territory, territoryKeys) ||
      territoryKeys.some((key) => !(territory[key] === null ||
        (typeof territory[key] === "string" && territory[key].length <= 32)))) {
    fail("invalid_payload");
  }

  if (!Array.isArray(payload.attachments)) fail("invalid_payload");
  if (payload.attachments.length > 2) fail("payload_limit_exceeded");
  for (const attachment of payload.attachments) {
    if (!hasExactKeys(attachment, ["attachment_id", "private_transfer_reference", "media_type", "byte_size"]) ||
        !isUuid(attachment.attachment_id) ||
        typeof attachment.private_transfer_reference !== "string" ||
        !/^[A-Za-z0-9_-]{16,256}$/.test(attachment.private_transfer_reference) ||
        !["image/jpeg", "image/png", "image/webp"].includes(attachment.media_type) ||
        !Number.isSafeInteger(attachment.byte_size) || attachment.byte_size <= 0 ||
        attachment.byte_size > 10 * 1024 * 1024) {
      fail("invalid_payload");
    }
  }

  const reporter = payload.reporter_admin;
  if (!hasExactKeys(reporter, ["verified_email"]) ||
      typeof reporter.verified_email !== "string" ||
      reporter.verified_email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reporter.verified_email)) {
    fail("invalid_payload");
  }
  return payload;
}

/**
 * Local-only cryptographic/structural prototype.
 * It does not access Supabase, persist incidents, transfer files, or log request data.
 *
 * keyRegistry shape:
 * {
 *   [issuer]: {
 *     status: "active",
 *     keys: {
 *       [kid]: { jwk, notBefore: unixSeconds, notAfter: unixSeconds, revokedAt: null }
 *     }
 *   }
 * }
 */
export function verifyAlertRequest({
  authorization,
  rawBody,
  keyRegistry,
  consumedJtis = new Set(),
  nowSeconds = Math.floor(Date.now() / 1000),
}) {
  if (!Buffer.isBuffer(rawBody)) fail("invalid_payload");
  if (rawBody.length > 256 * 1024) fail("payload_limit_exceeded");
  if (typeof authorization !== "string" || !authorization.startsWith("Bearer ")) {
    fail("invalid_assertion");
  }

  const token = authorization.slice(7);
  const segments = token.split(".");
  if (segments.length !== 3 || segments.some((part) => part.length === 0)) {
    fail("invalid_assertion");
  }

  const [encodedHeader, encodedClaims, encodedSignature] = segments;
  const header = parseJsonSegment(encodedHeader);
  if (!header || header.alg !== "ES256" || header.typ !== "JWT" ||
      typeof header.kid !== "string" ||
      Object.keys(header).some((key) => !["alg", "kid", "typ"].includes(key))) {
    fail("invalid_assertion");
  }

  const claims = parseJsonSegment(encodedClaims);
  if (!claims || typeof claims !== "object" || Array.isArray(claims)) {
    fail("invalid_assertion");
  }
  const required = ["iss", "aud", "iat", "exp", "jti", "purpose", "schema_version", "payload_sha256"];
  // The signed assertion is restricted to protocol claims only; reject any
  // additional field so personal/report data cannot be smuggled into the JWS.
  if (!hasExactKeys(claims, required)) fail("invalid_assertion");
  if (typeof claims.iss !== "string" || typeof claims.aud !== "string" ||
      typeof claims.purpose !== "string" || typeof claims.schema_version !== "string" ||
      !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp) ||
      typeof claims.jti !== "string" || !/^[A-Za-z0-9_-]{16,256}$/.test(claims.jti)) {
    fail("invalid_assertion");
  }
  if (claims.aud !== AUDIENCE || claims.purpose !== PURPOSE ||
      claims.schema_version !== SCHEMA_VERSION) fail("invalid_assertion");
  if (claims.exp <= claims.iat ||
      claims.exp - claims.iat > MAX_LIFETIME_SECONDS ||
      claims.iat > nowSeconds + CLOCK_SKEW_SECONDS ||
      claims.exp < nowSeconds - CLOCK_SKEW_SECONDS) {
    fail("invalid_assertion");
  }
  if (consumedJtis.has(`${claims.iss}:${claims.jti}`)) fail("replay_detected");

  const issuer = keyRegistry?.[claims.iss];
  if (!issuer || issuer.status !== "active") fail("issuer_not_allowed");
  const keyRecord = issuer.keys?.[header.kid];
  if (!keyRecord || keyRecord.revokedAt != null ||
      !Number.isSafeInteger(keyRecord.notBefore) ||
      !Number.isSafeInteger(keyRecord.notAfter) ||
      keyRecord.notAfter <= keyRecord.notBefore ||
      nowSeconds < keyRecord.notBefore || nowSeconds > keyRecord.notAfter) {
    fail("invalid_assertion");
  }

  const signature = decodeBase64urlStrict(encodedSignature);
  if (signature.length !== 64) fail("invalid_assertion");
  let validSignature = false;
  try {
    const signingInput = Buffer.from(`${encodedHeader}.${encodedClaims}`, "ascii");
    validSignature = cryptoVerify(
      "sha256",
      signingInput,
      { key: validatePublicP256Jwk(keyRecord.jwk), dsaEncoding: "ieee-p1363" },
      signature,
    );
  } catch {
    fail("invalid_assertion");
  }
  if (!validSignature) fail("invalid_assertion");

  const expectedHash = decodeBase64urlStrict(claims.payload_sha256);
  if (expectedHash.length !== 32) fail("invalid_assertion");
  const actualHash = createHash("sha256").update(rawBody).digest();
  if (expectedHash.length !== actualHash.length ||
      !timingSafeEqual(expectedHash, actualHash)) {
    fail("invalid_assertion");
  }

  const payload = parseJsonBytes(rawBody, "invalid_payload");
  validatePayload(payload);

  // In production this consumption must be atomic with receipt/incident persistence.
  // This Set is only a local test double and is not concurrency-safe or durable.
  consumedJtis.add(`${claims.iss}:${claims.jti}`);

  // Return only non-sensitive identifiers; never echo the payload or its location.
  return Object.freeze({
    issuer: claims.iss,
    incidentId: payload.incident_id,
    payloadHash: claims.payload_sha256,
    receiptStatus: "verified_local_prototype",
  });
}
