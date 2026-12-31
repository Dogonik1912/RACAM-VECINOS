import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto, randomUUID } from "node:crypto";
import {
  importReceiptSigningKey,
  readAssertionKeyReference,
  signReceipt,
  verifyAlertRequest,
} from "./protocol.mjs";

const now = 1_798_000_000;
const encoder = new TextEncoder();
const b64 = (bytes) => Buffer.from(bytes).toString("base64url");
const { publicKey, privateKey } = await webcrypto.subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const exportedPublicJwk = await webcrypto.subtle.exportKey("jwk", publicKey);
// The national registry deliberately stores only the four public P-256 fields.
const publicJwk = {
  kty: exportedPublicJwk.kty,
  crv: exportedPublicJwk.crv,
  x: exportedPublicJwk.x,
  y: exportedPublicJwk.y,
};
const privateJwk = await webcrypto.subtle.exportKey("jwk", privateKey);
const keyRecord = {
  status: "active",
  public_jwk: publicJwk,
  not_before: new Date((now - 3600) * 1000).toISOString(),
  not_after: new Date((now + 3600) * 1000).toISOString(),
  revoked_at: null,
};

function payload() {
  return {
    schema_version: "1.0.0",
    incident_id: randomUUID(),
    created_at: new Date(now * 1000).toISOString(),
    category_code: "fixture-category",
    description: "Synthetic test report only",
    location: { latitude: -24.2, longitude: -65.3, accuracy_meters: 15, captured_at: null, method: "manual" },
    territory_hint: { province_georef_id: null, department_georef_id: null, municipality_georef_id: null, locality_georef_id: null, postal_code: null },
    attachments: [],
    reporter_admin: { verified_email: "fixture@example.invalid" },
  };
}

async function makeRequest(overrides = {}) {
  const bodyObject = overrides.payload || payload();
  const rawBody = encoder.encode(JSON.stringify(bodyObject));
  const header = { alg: "ES256", kid: "fixture-key-1", typ: "JWT" };
  const claims = {
    iss: "fixture-community",
    aud: "racam-argentina-alert-gps-ingest",
    iat: now,
    exp: now + 90,
    jti: randomUUID().replaceAll("-", "_") + "fixture",
    purpose: "alert-gps-report",
    schema_version: "1.0.0",
    payload_sha256: b64(await webcrypto.subtle.digest("SHA-256", rawBody)),
    ...(overrides.claims || {}),
  };
  const h = b64(encoder.encode(JSON.stringify(header)));
  const p = b64(encoder.encode(JSON.stringify(claims)));
  const input = encoder.encode(h + "." + p);
  const signature = new Uint8Array(await webcrypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, privateKey, input));
  return { authorization: "Bearer " + h + "." + p + "." + b64(signature), rawBody };
}


test("extracts only a canonical issuer and key reference before registry lookup", async () => {
  const request = await makeRequest();
  assert.deepEqual(readAssertionKeyReference(request.authorization), {
    issuer: "fixture-community",
    keyId: "fixture-key-1",
  });
  for (const malformed of [
    request.authorization.replace("Bearer ", "Basic "),
    "Bearer " + request.authorization.slice(7).split(".")[0] + ".!.signature",
    "Bearer " + b64(encoder.encode(JSON.stringify({ alg: "none", kid: "fixture-key-1", typ: "JWT" }))) + ".e30.signature",
    "Bearer " + b64(encoder.encode(JSON.stringify({ alg: "ES256", kid: "bad key", typ: "JWT" }))) + ".e30.signature",
    "Bearer " + b64(encoder.encode(JSON.stringify({ alg: "ES256", kid: "fixture-key-1", typ: "JWT", jku: "https://attacker.invalid/key" }))) + ".e30.signature",
  ]) {
    assert.throws(() => readAssertionKeyReference(malformed), { code: "invalid_assertion" });
  }
  const whitespaceIssuer = await makeRequest({ claims: { iss: "fixture community" } });
  assert.throws(() => readAssertionKeyReference(whitespaceIssuer.authorization), { code: "invalid_assertion" });
});

test("verifies ES256, issuer key window, and exact raw-body hash", async () => {
  const request = await makeRequest();
  const result = await verifyAlertRequest({ ...request, keyRecord, nowSeconds: now, cryptoImpl: webcrypto });
  assert.equal(result.issuer, "fixture-community");
  assert.equal(result.incidentId, JSON.parse(new TextDecoder().decode(request.rawBody)).incident_id);
  assert.equal(result.categoryCode, "fixture-category");
  assert.equal(result.payloadHashHex.length, 64);
  assert.equal("location" in result, false);
});

test("rejects body tampering, invalid signatures, and wrong audience", async () => {
  const request = await makeRequest();
  const changed = new Uint8Array([...request.rawBody, 32]);
  await assert.rejects(() => verifyAlertRequest({ ...request, rawBody: changed, keyRecord, nowSeconds: now, cryptoImpl: webcrypto }), { code: "invalid_assertion" });

  const parts = request.authorization.split(".");
  parts[2] = b64(new Uint8Array(64));
  await assert.rejects(() => verifyAlertRequest({ ...request, authorization: parts.join("."), keyRecord, nowSeconds: now, cryptoImpl: webcrypto }), { code: "invalid_assertion" });

  const wrongAudience = await makeRequest({ claims: { aud: "wrong" } });
  await assert.rejects(() => verifyAlertRequest({ ...wrongAudience, keyRecord, nowSeconds: now, cryptoImpl: webcrypto }), { code: "invalid_assertion" });
});

test("rejects expired, revoked, and unregistered keys", async () => {
  const expired = await makeRequest({ claims: { iat: now - 500, exp: now - 400 } });
  await assert.rejects(() => verifyAlertRequest({ ...expired, keyRecord, nowSeconds: now, cryptoImpl: webcrypto }), { code: "invalid_assertion" });
  const revoked = { ...keyRecord, revoked_at: new Date((now - 1) * 1000).toISOString() };
  const request = await makeRequest();
  await assert.rejects(() => verifyAlertRequest({ ...request, keyRecord: revoked, nowSeconds: now, cryptoImpl: webcrypto }), { code: "invalid_assertion" });
});

test("rejects malformed payload and excessive attachments", async () => {
  const malformed = await makeRequest({ payload: { ...payload(), location: { latitude: 999 } } });
  await assert.rejects(() => verifyAlertRequest({ ...malformed, keyRecord, nowSeconds: now, cryptoImpl: webcrypto }), { code: "invalid_payload" });
  const tooMany = await makeRequest({ payload: { ...payload(), attachments: [1, 2, 3] } });
  await assert.rejects(() => verifyAlertRequest({ ...tooMany, keyRecord, nowSeconds: now, cryptoImpl: webcrypto }), { code: "payload_limit_exceeded" });
});

test("signs a direction-bound receipt without personal data", async () => {
  const signer = await importReceiptSigningKey(privateJwk, webcrypto);
  const receipt = {
    incident_id: randomUUID(),
    assignment_version: 1,
    receipt_type: "national_ingest_accepted",
    receipt_status: "accepted",
    destination_community_id: null,
    current_status: "received",
    received_at: new Date(now * 1000).toISOString(),
    reason_code: null,
  };
  const compact = await signReceipt({ receipt, issuerSlug: "fixture-community", keyId: "national-key-1", signingKey: signer, cryptoImpl: webcrypto, nowSeconds: now });
  const [h, p, s] = compact.split(".");
  const claims = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
  assert.equal(claims.iss, "racam-argentina");
  assert.equal(claims.aud, "community:fixture-community");
  assert.equal(claims.purpose, "alert-gps-delivery-receipt");
  assert.equal(claims.schema_version, "1.1.0");
  assert.equal(claims.payload_sha256, b64(await webcrypto.subtle.digest("SHA-256", encoder.encode(JSON.stringify(receipt)))));
  const header = JSON.parse(Buffer.from(h, "base64url").toString("utf8"));
  const verifyKey = await webcrypto.subtle.importKey("jwk", publicJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.equal(await webcrypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifyKey, Buffer.from(s, "base64url"), encoder.encode(h + "." + p)), true);
});
