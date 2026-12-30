const encoder = new TextEncoder();
const now = 1_798_000_000;
const body = encoder.encode(JSON.stringify({
  schema_version: "1.0.0",
  incident_id: "123e4567-e89b-42d3-a456-426614174001",
  created_at: new Date(now * 1000).toISOString(),
  category_code: "fixture-category",
  description: "Synthetic cross-runtime test only",
  location: { latitude: -24.2, longitude: -65.3, accuracy_meters: 15, captured_at: null, method: "manual" },
  territory_hint: { province_georef_id: null, department_georef_id: null, municipality_georef_id: null, locality_georef_id: null, postal_code: null },
  attachments: [],
  reporter_admin: { verified_email: "fixture-admin@example.invalid" }
}));
const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const exported = await crypto.subtle.exportKey("jwk", pair.publicKey);
const jwk = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y };
const b64 = (bytes) => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\\+/g, "-").replace(/\\//g, "_");
};
const header = b64(encoder.encode(JSON.stringify({ alg: "ES256", kid: "deno-fixture-key", typ: "JWT" })));
const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", body));
const claims = b64(encoder.encode(JSON.stringify({
  iss: "fixture-community-deno",
  aud: "racam-argentina-alert-gps-ingest",
  iat: now,
  exp: now + 90,
  jti: "deno-fixture-jti-123456789012",
  purpose: "alert-gps-report",
  schema_version: "1.0.0",
  payload_sha256: b64(hash)
})));
const signingInput = encoder.encode(header + "." + claims);
const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, signingInput));
await Deno.writeTextFile("/tmp/alert-gps-deno-fixture.json", JSON.stringify({
  jwk, rawBody: b64(body), authorization: "Bearer " + header + "." + claims + "." + b64(signature), nowSeconds: now
}));
