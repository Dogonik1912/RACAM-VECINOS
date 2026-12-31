import test from "node:test";
import assert from "node:assert/strict";
import {
  createHash,
  generateKeyPairSync,
  randomUUID,
  sign,
} from "node:crypto";
import { verifyAlertRequest } from "./receiver.mjs";

const now = 1_798_000_000;
const { publicKey, privateKey } = generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
});
const jwk = publicKey.export({ format: "jwk" });
const registry = {
  "fixture-community-a": {
    status: "active",
    keys: {
      "fixture-key-1": {
        jwk,
        notBefore: now - 3600,
        notAfter: now + 3600,
        revokedAt: null,
      },
    },
  },
};

function b64url(value) {
  return Buffer.from(value).toString("base64url");
}

function makePayload(overrides = {}) {
  return {
    schema_version: "1.0.0",
    incident_id: randomUUID(),
    created_at: new Date(now * 1000).toISOString(),
    category_code: "fixture-category",
    description: "Synthetic test report only",
    location: {
      latitude: -24.2,
      longitude: -65.3,
      accuracy_meters: 15,
      captured_at: null,
      method: "manual",
    },
    territory_hint: {
      province_georef_id: null,
      department_georef_id: null,
      municipality_georef_id: null,
      locality_georef_id: null,
      postal_code: null,
    },
    attachments: [],
    reporter_admin: { verified_email: "fixture-admin@example.invalid" },
    ...overrides,
  };
}

function makeRequest({ payload = makePayload(), claimOverrides = {}, headerOverrides = {}, signingKey = privateKey } = {}) {
  const rawBody = Buffer.from(JSON.stringify(payload), "utf8");
  const header = { alg: "ES256", kid: "fixture-key-1", typ: "JWT", ...headerOverrides };
  const claims = {
    iss: "fixture-community-a",
    aud: "racam-argentina-alert-gps-ingest",
    iat: now,
    exp: now + 90,
    jti: randomUUID().replaceAll("-", "_") + "fixture",
    purpose: "alert-gps-report",
    schema_version: "1.0.0",
    payload_sha256: createHash("sha256").update(rawBody).digest("base64url"),
    ...claimOverrides,
  };
  const encodedHeader = b64url(JSON.stringify(header));
  const encodedClaims = b64url(JSON.stringify(claims));
  const input = Buffer.from(`${encodedHeader}.${encodedClaims}`, "ascii");
  const signature = sign("sha256", input, {
    key: signingKey,
    dsaEncoding: "ieee-p1363",
  });
  const token = `${encodedHeader}.${encodedClaims}.${signature.toString("base64url")}`;
  return { authorization: `Bearer ${token}`, rawBody, token, claims };
}

test("HTTP boundary rejects methods other than POST", async () => {
  const { handleAlertHttpRequest } = await import("./http-boundary.mjs");
  const response = await handleAlertHttpRequest(new Request("https://local.invalid/ingest", {
    method: "GET",
  }), { keyRegistry: registry, nowSeconds: now });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "POST");
});

test("HTTP boundary requires JSON and a bounded authorization header", async () => {
  const { handleAlertHttpRequest } = await import("./http-boundary.mjs");
  const noJson = await handleAlertHttpRequest(new Request("https://local.invalid/ingest", {
    method: "POST", headers: { "content-type": "text/plain" }, body: "{}",
  }), { keyRegistry: registry, nowSeconds: now });
  assert.equal(noJson.status, 415);

  const hugeAuth = await handleAlertHttpRequest(new Request("https://local.invalid/ingest", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${"x".repeat(8200)}` },
    body: "{}",
  }), { keyRegistry: registry, nowSeconds: now });
  assert.equal(hugeAuth.status, 401);
});

test("HTTP boundary rejects oversized bodies before verification", async () => {
  const { handleAlertHttpRequest } = await import("./http-boundary.mjs");
  const response = await handleAlertHttpRequest(new Request("https://local.invalid/ingest", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer invalid" },
    body: "x".repeat(256 * 1024 + 1),
  }), { keyRegistry: registry, nowSeconds: now });
  assert.equal(response.status, 413);
});

test("HTTP boundary never acknowledges a valid report without durable persistence", async () => {
  const { handleAlertHttpRequest } = await import("./http-boundary.mjs");
  const request = makeRequest();
  const response = await handleAlertHttpRequest(new Request("https://local.invalid/ingest", {
    method: "POST",
    headers: {
      "content-type": "application/json; charset=utf-8",
      authorization: request.authorization,
    },
    body: request.rawBody,
  }), { keyRegistry: registry, nowSeconds: now });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { code: "temporary_failure" });
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("accepts a valid ES256 assertion and exact body hash", () => {
  const request = makeRequest();
  const consumed = new Set();
  const result = verifyAlertRequest({
    ...request, keyRegistry: registry, consumedJtis: consumed, nowSeconds: now,
  });
  assert.equal(result.receiptStatus, "verified_local_prototype");
  assert.equal(result.incidentId.length, 36);
  assert.equal(consumed.size, 1);
  assert.equal("location" in result, false);
});

test("rejects a modified compact JWS signature", () => {
  const request = makeRequest();
  const [scheme, compact] = request.authorization.split(" ");
  const parts = compact.split(".");
  const first = parts[2][0];
  parts[2] = (first === "A" ? "B" : "A") + parts[2].slice(1);
  const altered = `${scheme} ${parts.join(".")}`;
  assert.throws(() => verifyAlertRequest({
    ...request, authorization: altered, keyRegistry: registry, nowSeconds: now,
  }), { code: "invalid_assertion" });
});

test("rejects a body changed after its hash was signed", () => {
  const request = makeRequest();
  const changedBody = Buffer.from(request.rawBody.toString("utf8") + " ");
  assert.throws(() => verifyAlertRequest({
    ...request, rawBody: changedBody, keyRegistry: registry, nowSeconds: now,
  }), { code: "invalid_assertion" });
});

test("rejects an expired assertion", () => {
  const request = makeRequest({ claimOverrides: { iat: now - 500, exp: now - 400 } });
  assert.throws(() => verifyAlertRequest({
    ...request, keyRegistry: registry, nowSeconds: now,
  }), { code: "invalid_assertion" });
});

test("rejects a replayed JTI", () => {
  const request = makeRequest();
  const consumed = new Set();
  verifyAlertRequest({
    ...request, keyRegistry: registry, consumedJtis: consumed, nowSeconds: now,
  });
  assert.throws(() => verifyAlertRequest({
    ...request, keyRegistry: registry, consumedJtis: consumed, nowSeconds: now,
  }), { code: "replay_detected" });
});

test("accepts zero, one, or two attachment metadata entries", () => {
  for (const count of [0, 1, 2]) {
    const attachments = Array.from({ length: count }, () => ({
      attachment_id: randomUUID(),
      private_transfer_reference: "opaque_fixture_reference_123456",
      media_type: "image/webp",
      byte_size: 128,
    }));
    const request = makeRequest({ payload: makePayload({ attachments }) });
    const result = verifyAlertRequest({
      ...request, keyRegistry: registry, nowSeconds: now,
    });
    assert.equal(result.receiptStatus, "verified_local_prototype");
    assert.equal(result.incidentId, JSON.parse(request.rawBody).incident_id);
  }
});

test("rejects more than two attachments before marking JTI consumed", () => {
  const attachments = [1, 2, 3].map(() => ({
    attachment_id: randomUUID(),
    private_transfer_reference: "opaque_fixture_reference_123456",
    media_type: "image/jpeg",
    byte_size: 128,
  }));
  const request = makeRequest({ payload: makePayload({ attachments }) });
  const consumed = new Set();
  assert.throws(() => verifyAlertRequest({
    ...request, keyRegistry: registry, consumedJtis: consumed, nowSeconds: now,
  }), { code: "payload_limit_exceeded" });
  assert.equal(consumed.size, 0);
});

test("rejects an unregistered issuer", () => {
  const request = makeRequest({ claimOverrides: { iss: "unknown-fixture" } });
  assert.throws(() => verifyAlertRequest({
    ...request, keyRegistry: registry, nowSeconds: now,
  }), { code: "issuer_not_allowed" });
});


test("rejects additional signed claims, including personal-data fields", () => {
  const request = makeRequest({ claimOverrides: { reporter_email: "private@example.invalid" } });
  assert.throws(() => verifyAlertRequest({
    ...request, keyRegistry: registry, nowSeconds: now,
  }), { code: "invalid_assertion" });
});

test("rejects an incorrect audience, purpose, or schema version", () => {
  for (const claimOverrides of [
    { aud: "wrong-audience" },
    { purpose: "wrong-purpose" },
    { schema_version: "9.9.9" },
  ]) {
    const request = makeRequest({ claimOverrides });
    assert.throws(() => verifyAlertRequest({
      ...request, keyRegistry: registry, nowSeconds: now,
    }), { code: "invalid_assertion" });
  }
});

test("rejects unsupported JOSE header parameters", () => {
  const request = makeRequest({ headerOverrides: { crit: ["b64"] } });
  assert.throws(() => verifyAlertRequest({
    ...request, keyRegistry: registry, nowSeconds: now,
  }), { code: "invalid_assertion" });
});

test("rejects an assertion issued too far in the future or valid for over 120 seconds", () => {
  for (const claimOverrides of [
    { iat: now + 31, exp: now + 90 },
    { iat: now, exp: now + 121 },
  ]) {
    const request = makeRequest({ claimOverrides });
    assert.throws(() => verifyAlertRequest({
      ...request, keyRegistry: registry, nowSeconds: now,
    }), { code: "invalid_assertion" });
  }
});

test("rejects revoked, not-yet-valid, expired, or malformed key windows", () => {
  const request = makeRequest();
  const variants = [
    { ...registry["fixture-community-a"].keys["fixture-key-1"], revokedAt: now - 1 },
    { ...registry["fixture-community-a"].keys["fixture-key-1"], notBefore: now + 1 },
    { ...registry["fixture-community-a"].keys["fixture-key-1"], notAfter: now - 1 },
    { jwk, revokedAt: null },
  ];
  for (const keyRecord of variants) {
    const isolatedRegistry = {
      "fixture-community-a": {
        status: "active",
        keys: { "fixture-key-1": keyRecord },
      },
    };
    assert.throws(() => verifyAlertRequest({
      ...request, keyRegistry: isolatedRegistry, nowSeconds: now,
    }), { code: "invalid_assertion" });
  }
});


test("isolates identical kid values between different community issuers", () => {
  const request = makeRequest();
  const isolatedRegistry = {
    "fixture-community-a": { status: "active", keys: {} },
    "fixture-community-b": {
      status: "active",
      keys: { "fixture-key-1": { jwk, notBefore: now - 3600, notAfter: now + 3600, revokedAt: null } },
    },
  };
  assert.throws(() => verifyAlertRequest({
    ...request, keyRegistry: isolatedRegistry, nowSeconds: now,
  }), { code: "invalid_assertion" });
  assert.equal(request.claims.iss, "fixture-community-a");
});

test("supports controlled key rotation with overlap and rejects the revoked old key", () => {
  const nextPair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const nextJwk = nextPair.publicKey.export({ format: "jwk" });
  const overlapRegistry = {
    "fixture-community-a": {
      status: "active",
      keys: {
        "fixture-key-1": { jwk, notBefore: now - 3600, notAfter: now + 3600, revokedAt: null },
        "fixture-key-2": { jwk: nextJwk, notBefore: now - 60, notAfter: now + 7200, revokedAt: null },
      },
    },
  };
  const oldRequest = makeRequest();
  const newRequest = makeRequest({
    headerOverrides: { kid: "fixture-key-2" },
    signingKey: nextPair.privateKey,
  });
  assert.equal(verifyAlertRequest({
    ...oldRequest, keyRegistry: overlapRegistry, nowSeconds: now,
  }).receiptStatus, "verified_local_prototype");
  assert.equal(verifyAlertRequest({
    ...newRequest, keyRegistry: overlapRegistry, nowSeconds: now,
  }).receiptStatus, "verified_local_prototype");

  const afterRevocation = {
    "fixture-community-a": {
      status: "active",
      keys: {
        "fixture-key-1": { jwk, notBefore: now - 3600, notAfter: now + 3600, revokedAt: now + 1 },
        "fixture-key-2": { jwk: nextJwk, notBefore: now - 60, notAfter: now + 7200, revokedAt: null },
      },
    },
  };
  assert.throws(() => verifyAlertRequest({
    ...oldRequest, keyRegistry: afterRevocation, nowSeconds: now,
  }), { code: "invalid_assertion" });
  assert.equal(verifyAlertRequest({
    ...newRequest, keyRegistry: afterRevocation, nowSeconds: now,
  }).receiptStatus, "verified_local_prototype");
});


test("rejects private, non-P-256, extended, or non-canonical JWK records", () => {
  const request = makeRequest();
  const invalidJwks = [
    { ...jwk, d: b64url(Buffer.alloc(32, 7)) },
    { ...jwk, crv: "P-384" },
    { ...jwk, use: "sig" },
    { ...jwk, x: b64url(Buffer.alloc(31, 1)) },
    { ...jwk, y: "not*base64url" },
  ];
  for (const invalidJwk of invalidJwks) {
    const invalidRegistry = {
      "fixture-community-a": {
        status: "active",
        keys: {
          "fixture-key-1": {
            jwk: invalidJwk,
            notBefore: now - 3600,
            notAfter: now + 3600,
            revokedAt: null,
          },
        },
      },
    };
    assert.throws(() => verifyAlertRequest({
      ...request, keyRegistry: invalidRegistry, nowSeconds: now,
    }), { code: "invalid_assertion" });
  }
});

test("rejects a correctly encoded P-256 JWK point that is not on the curve", () => {
  const request = makeRequest();
  const invalidPointJwk = {
    kty: "EC",
    crv: "P-256",
    x: Buffer.alloc(32, 0).toString("base64url"),
    y: Buffer.alloc(32, 0).toString("base64url"),
  };
  const invalidRegistry = {
    "fixture-community-a": {
      status: "active",
      keys: {
        "fixture-key-1": {
          jwk: invalidPointJwk,
          notBefore: now - 3600,
          notAfter: now + 3600,
          revokedAt: null,
        },
      },
    },
  };
  assert.throws(() => verifyAlertRequest({
    ...request, keyRegistry: invalidRegistry, nowSeconds: now,
  }), { code: "invalid_assertion" });
});

test("rejects a payload hash that is not exactly 32 bytes", () => {
  const request = makeRequest({ claimOverrides: { payload_sha256: "YWJj" } });
  assert.throws(() => verifyAlertRequest({
    ...request, keyRegistry: registry, nowSeconds: now,
  }), { code: "invalid_assertion" });
});

test("rejects malformed attachment metadata", () => {
  const cases = [
    [{ attachment_id: randomUUID(), private_transfer_reference: "opaque_reference_123456", media_type: "image/gif", byte_size: 128 }],
    [{ attachment_id: randomUUID(), private_transfer_reference: "opaque", media_type: "image/jpeg", byte_size: 0 }],
    [{ attachment_id: randomUUID(), private_transfer_reference: "opaque", media_type: "image/jpeg", byte_size: 1.5 }],
  ];
  for (const attachments of cases) {
    const request = makeRequest({ payload: makePayload({ attachments }) });
    assert.throws(() => verifyAlertRequest({
      ...request, keyRegistry: registry, nowSeconds: now,
    }), { code: "invalid_payload" });
  }
});

test("rejects a non-string authorization value, including duplicate-header representations", () => {
  const request = makeRequest();
  assert.throws(() => verifyAlertRequest({
    ...request, authorization: [request.authorization, request.authorization],
    keyRegistry: registry, nowSeconds: now,
  }), { code: "invalid_assertion" });
});

test("allows a legitimate retry with a fresh JTI and the same incident and body", () => {
  const payload = makePayload();
  const first = makeRequest({ payload });
  const retry = makeRequest({ payload });
  assert.equal(first.claims.payload_sha256, retry.claims.payload_sha256);
  assert.equal(first.claims.jti === retry.claims.jti, false);
  const consumed = new Set();
  const firstResult = verifyAlertRequest({
    ...first, keyRegistry: registry, consumedJtis: consumed, nowSeconds: now,
  });
  const retryResult = verifyAlertRequest({
    ...retry, keyRegistry: registry, consumedJtis: consumed, nowSeconds: now,
  });
  assert.equal(firstResult.incidentId, retryResult.incidentId);
  assert.equal(consumed.size, 2);
});

test("rejects unknown and prohibited top-level payload fields", () => {
  for (const extra of [
    { full_name: "Synthetic Person" },
    { DNI: "00000000" },
    { client_supplied_email: "fake@example.invalid" },
    { public_attachment_urls: ["https://example.invalid/photo.jpg"] },
    { unexpected: true },
  ]) {
    const request = makeRequest({ payload: makePayload(extra) });
    assert.throws(() => verifyAlertRequest({
      ...request, keyRegistry: registry, nowSeconds: now,
    }), { code: "invalid_payload" });
  }
});

test("rejects malformed coordinates, timestamps, reporter identity and attachment references", () => {
  const invalidPayloads = [
    makePayload({ location: { latitude: 91, longitude: 0, accuracy_meters: null, captured_at: null, method: "gps" } }),
    makePayload({ created_at: "not-a-date" }),
    makePayload({ created_at: "2026-02-30T12:00:00Z" }),
    makePayload({ created_at: "2026-13-01T12:00:00Z" }),
    makePayload({ created_at: "2026-01-01T24:00:00Z" }),
    makePayload({ created_at: "2026-01-01T12:60:00Z" }),
    makePayload({ reporter_admin: { verified_email: "not-an-email" } }),
    makePayload({ attachments: [{ attachment_id: randomUUID(), private_transfer_reference: "short", media_type: "image/jpeg", byte_size: 100 }] }),
    makePayload({ location: { latitude: 0, longitude: 0, accuracy_meters: -1, captured_at: null, method: "gps" } }),
  ];
  for (const payload of invalidPayloads) {
    const request = makeRequest({ payload });
    assert.throws(() => verifyAlertRequest({
      ...request, keyRegistry: registry, nowSeconds: now,
    }), { code: "invalid_payload" });
  }
});

test("rejects extra nested location and attachment fields", () => {
  const payloads = [
    makePayload({ location: { latitude: 0, longitude: 0, accuracy_meters: null, captured_at: null, method: "gps", address: "private" } }),
    makePayload({ attachments: [{ attachment_id: randomUUID(), private_transfer_reference: "opaque_reference_123456", media_type: "image/jpeg", byte_size: 100, public_url: "https://example.invalid" }] }),
  ];
  for (const payload of payloads) {
    const request = makeRequest({ payload });
    assert.throws(() => verifyAlertRequest({
      ...request, keyRegistry: registry, nowSeconds: now,
    }), { code: "invalid_payload" });
  }
});
