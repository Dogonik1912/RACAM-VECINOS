import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { writeFileSync } from "node:fs";

const now = 1_798_000_000;
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const jwk = publicKey.export({ format: "jwk" });
const body = Buffer.from(JSON.stringify({
  schema_version: "1.0.0",
  incident_id: "123e4567-e89b-42d3-a456-426614174000",
  created_at: new Date(now * 1000).toISOString(),
  category_code: "fixture-category",
  description: "Synthetic cross-runtime test only",
  location: { latitude: -24.2, longitude: -65.3, accuracy_meters: 15, captured_at: null, method: "manual" },
  territory_hint: { province_georef_id: null, department_georef_id: null, municipality_georef_id: null, locality_georef_id: null, postal_code: null },
  attachments: [],
  reporter_admin: { verified_email: "fixture-admin@example.invalid" }
}), "utf8");
const header = Buffer.from(JSON.stringify({ alg: "ES256", kid: "node-fixture-key", typ: "JWT" })).toString("base64url");
const claims = Buffer.from(JSON.stringify({
  iss: "fixture-community-node",
  aud: "racam-argentina-alert-gps-ingest",
  iat: now,
  exp: now + 90,
  jti: "node-fixture-jti-123456789012",
  purpose: "alert-gps-report",
  schema_version: "1.0.0",
  payload_sha256: createHash("sha256").update(body).digest("base64url")
})).toString("base64url");
const signingInput = Buffer.from(header + "." + claims, "ascii");
const signature = sign("sha256", signingInput, { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
writeFileSync("/tmp/alert-gps-node-fixture.json", JSON.stringify({
  jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
  privateJwk: privateKey.export({ format: "jwk" }),
  rawBody: body.toString("base64url"),
  authorization: "Bearer " + header + "." + claims + "." + signature,
  nowSeconds: now
}));
