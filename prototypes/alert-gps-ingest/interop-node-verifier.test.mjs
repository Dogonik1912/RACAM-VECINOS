import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyAlertRequest } from "./receiver.mjs";

test("Node receiver verifies a compact ES256 assertion signed by Deno Web Crypto", () => {
  const fixture = JSON.parse(readFileSync("/tmp/alert-gps-deno-fixture.json", "utf8"));
  const result = verifyAlertRequest({
    authorization: fixture.authorization,
    rawBody: Buffer.from(fixture.rawBody, "base64url"),
    keyRegistry: {
      "fixture-community-deno": {
        status: "active",
        keys: {
          "deno-fixture-key": {
            jwk: fixture.jwk,
            notBefore: fixture.nowSeconds - 60,
            notAfter: fixture.nowSeconds + 3600,
            revokedAt: null
          }
        }
      }
    },
    nowSeconds: fixture.nowSeconds
  });
  assert.equal(result.receiptStatus, "verified_local_prototype");
  assert.equal(result.incidentId, "123e4567-e89b-42d3-a456-426614174001");
});
