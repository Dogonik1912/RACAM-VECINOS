import test from "node:test";
import assert from "node:assert/strict";
import { handleAlertHttpRequest } from "./http-boundary.mjs";

const options = { keyRegistry: {} };

test("HTTP boundary rejects missing or comma-combined authorization", async () => {
  for (const authorization of [null, "Bearer a, Bearer b"]) {
    const headers = { "content-type": "application/json" };
    if (authorization !== null) headers.authorization = authorization;
    const response = await handleAlertHttpRequest(new Request("https://local.test/ingest", {
      method: "POST", headers, body: "{}",
    }), options);
    assert.equal(response.status, 401);
  }
});

test("HTTP boundary does not reflect report content in error responses", async () => {
  const marker = "PRIVATE-TEST-MARKER";
  const response = await handleAlertHttpRequest(new Request("https://local.test/ingest", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer invalid" },
    body: JSON.stringify({ marker }),
  }), options);
  const text = await response.text();
  assert.equal(response.status, 401);
  assert.equal(text.includes(marker), false);
});
