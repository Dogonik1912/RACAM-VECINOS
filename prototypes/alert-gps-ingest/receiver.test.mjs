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
    ...overrides,
  };
}

function makeRequest({ payload = makePayload(), claimOverrides = {}, headerOverrides = {} } = {}) {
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
    key: privateKey,
    dsaEncoding: "ieee-p1363",
  });
  const token = `${encodedHeader}.${encodedClaims}.${signature.toString("base64url")}`;
  return { authorization: `Bearer ${token}`, rawBody, token, claims };
}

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

test("rejects more than two attachments before marking JTI consumed", () => {
  const attachments = [1, 2, 3].map(() => ({
    attachment_id: randomUUID(),
    private_transfer_reference: "opaque-fixture-reference",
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
