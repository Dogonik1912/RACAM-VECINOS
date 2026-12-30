import test from "node:test";
import assert from "node:assert/strict";
import { handleAlertHttpRequest } from "./http-boundary.mjs";

const options = { keyRegistry: {} };

test("HTTP boundary rejects methods other than POST", async () => {
  const response = await handleAlertHttpRequest(new Request("https://local.test/ingest", {
    method: "GET",
  }), options);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "POST");
});

test("HTTP boundary requires application/json", async () => {
  const response = await handleAlertHttpRequest(new Request("https://local.test/ingest", {
    method: "POST",
    headers: { "content-type": "text/plain", authorization: "Bearer invalid" },
    body: "not-json",
  }), options);
  assert.equal(response.status, 415);
});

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

test("HTTP boundary rejects authorization headers above its character limit", async () => {
  const response = await handleAlertHttpRequest(new Request("https://local.test/ingest", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "x".repeat(8193),
    },
    body: "{}",
  }), options);
  assert.equal(response.status, 401);
});

test("HTTP boundary enforces the body limit while streaming", async () => {
  const body = "x".repeat(256 * 1024 + 1);
  const response = await handleAlertHttpRequest(new Request("https://local.test/ingest", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer invalid",
    },
    body,
  }), options);
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { code: "payload_limit_exceeded" });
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
