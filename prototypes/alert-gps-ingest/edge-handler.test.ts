function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error("Assertion failed: " + JSON.stringify(actual) + " !== " + JSON.stringify(expected));
  }
}
import { handleAlertEdgeRequest } from "./edge-handler.ts";

const fixturePath = "/tmp/alert-gps-node-fixture.json";
const fixture = JSON.parse(await Deno.readTextFile(fixturePath));
const keyRegistry = {
  "fixture-community-node": {
    status: "active",
    keys: {
      "node-fixture-key": {
        jwk: fixture.jwk,
        notBefore: fixture.nowSeconds - 60,
        notAfter: fixture.nowSeconds + 3600,
        revokedAt: null,
      },
    },
  },
};
const options = { keyRegistry, nowSeconds: fixture.nowSeconds };

function encodeBase64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_");
}
async function signedBodyRequest(payload: Record<string, unknown>, suffix: string) {
  const rawBody = new TextEncoder().encode(JSON.stringify(payload));
  const header = encodeBase64url(new TextEncoder().encode(JSON.stringify({
    alg: "ES256", kid: "node-fixture-key", typ: "JWT",
  })));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", rawBody));
  const claims = encodeBase64url(new TextEncoder().encode(JSON.stringify({
    iss: "fixture-community-node",
    aud: "racam-argentina-alert-gps-ingest",
    iat: fixture.nowSeconds,
    exp: fixture.nowSeconds + 90,
    jti: "edge-negative-test-" + suffix.padEnd(20, "x"),
    purpose: "alert-gps-report",
    schema_version: "1.1.0",
    payload_sha256: encodeBase64url(digest),
  })));
  const privateKey = await crypto.subtle.importKey(
    "jwk", fixture.privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, privateKey,
    new TextEncoder().encode(header + "." + claims),
  ));
  return { authorization: "Bearer " + header + "." + claims + "." + encodeBase64url(signature), rawBody };
}


Deno.test("Edge adapter rejects non-POST methods", async () => {
  const response = await handleAlertEdgeRequest(new Request("https://local.test/ingest"), options);
  assertEquals(response.status, 405);
  assertEquals(response.headers.get("allow"), "POST");
});
Deno.test("Edge adapter requires JSON before reading body", async () => {
  const response = await handleAlertEdgeRequest(new Request("https://local.test/ingest", {
    method: "POST", headers: { "content-type": "text/plain", authorization: "Bearer x" }, body: "x",
  }), options);
  assertEquals(response.status, 415);
});
Deno.test("Edge adapter rejects missing or combined authorization", async () => {
  for (const auth of [null, "Bearer a, Bearer b"]) {
    const headers = new Headers({ "content-type": "application/json" });
    if (auth) headers.set("authorization", auth);
    const response = await handleAlertEdgeRequest(new Request("https://local.test/ingest", {
      method: "POST", headers, body: "{}",
    }), options);
    assertEquals(response.status, 401);
  }
});
Deno.test("Edge adapter bounds body while streaming", async () => {
  const response = await handleAlertEdgeRequest(new Request("https://local.test/ingest", {
    method: "POST", headers: { "content-type": "application/json", authorization: "Bearer x" },
    body: "x".repeat(256 * 1024 + 1),
  }), options);
  assertEquals(response.status, 413);
});
Deno.test("Edge adapter verifies Node-signed JWS but refuses false acceptance without persistence", async () => {
  const response = await handleAlertEdgeRequest(new Request("https://local.test/ingest", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: fixture.authorization },
    body: Uint8Array.from(atob(fixture.rawBody.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - fixture.rawBody.length % 4) % 4)), c => c.charCodeAt(0)),
  }), options);
  assertEquals(response.status, 503);
  assertEquals(await response.json(), { code: "temporary_failure" });
  assertEquals(response.headers.get("retry-after"), "30");
});


Deno.test("Edge adapter rejects reporter identity with a valid signature and body hash", async () => {
  const payload = JSON.parse(new TextDecoder().decode(
    Uint8Array.from(atob(fixture.rawBody.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - fixture.rawBody.length % 4) % 4)), c => c.charCodeAt(0)),
  ));
  payload.reporter_admin = { verified_email: "private@example.invalid" };
  const signed = await signedBodyRequest(payload, "identity");
  const response = await handleAlertEdgeRequest(new Request("https://local.test/ingest", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: signed.authorization },
    body: signed.rawBody,
  }), options);
  assertEquals(response.status, 400);
  assertEquals(await response.json(), { code: "invalid_payload" });
});


function validSignedRequest() {
  const body = Uint8Array.from(
    atob(fixture.rawBody.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - fixture.rawBody.length % 4) % 4)),
    (c) => c.charCodeAt(0),
  );
  return new Request("https://local.test/ingest", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: fixture.authorization },
    body,
  });
}

Deno.test("Edge adapter calls durable transaction with minimal projection and returns accepted only after commit", async () => {
  const captured: Record<string, unknown>[] = [];
  const response = await handleAlertEdgeRequest(validSignedRequest(), {
    ...options,
    receiveDurably: async (input) => {
      captured.push(input);
      return "accepted";
    },
  });
  assertEquals(response.status, 202);
  assertEquals(await response.json(), { code: "accepted" });
  const received = captured[0];
  assertEquals(Object.keys(received).sort(), [
    "categoryCode", "incidentId", "issuer", "jti", "payloadSha256Hex",
  ]);
  assertEquals(received.issuer, "fixture-community-node");
});

Deno.test("Edge adapter keeps 503 on RPC failure or missing durable transaction", async () => {
  const missing = await handleAlertEdgeRequest(validSignedRequest(), options);
  assertEquals(missing.status, 503);
  const failed = await handleAlertEdgeRequest(validSignedRequest(), {
    ...options,
    receiveDurably: async () => null,
  });
  assertEquals(failed.status, 503);
  assertEquals(await failed.json(), { code: "temporary_failure" });
});

Deno.test("Edge adapter maps duplicate and conflict transaction outcomes safely", async () => {
  const duplicate = await handleAlertEdgeRequest(validSignedRequest(), {
    ...options, receiveDurably: async () => "duplicate",
  });
  assertEquals(duplicate.status, 200);
  assertEquals(await duplicate.json(), { code: "duplicate" });
  const conflict = await handleAlertEdgeRequest(validSignedRequest(), {
    ...options, receiveDurably: async () => "idempotency_conflict",
  });
  assertEquals(conflict.status, 409);
  assertEquals(await conflict.json(), { code: "idempotency_conflict" });
});


Deno.test("Edge handler composes the server RPC client with the durable receiver", async () => {
  let called = false;
  const response = await handleAlertEdgeRequest(validSignedRequest(), {
    ...options,
    rpcClient: {
      async rpc(name, args) {
        called = true;
        assertEquals(name, "receive_alert_v1");
        assertEquals(args.p_issuer_slug, "fixture-community-node");
        assertEquals(args.p_category_code, "fixture-category");
        assertEquals(Object.keys(args).sort(), [
          "p_category_code", "p_incident_id", "p_issuer_slug", "p_jti", "p_payload_sha256",
        ]);
        return { data: { code: "accepted" }, error: null };
      },
    },
  });
  assertEquals(called, true);
  assertEquals(response.status, 202);
  assertEquals(await response.json(), { code: "accepted" });
});

Deno.test("Edge handler never returns success when the server RPC reports an error", async () => {
  const response = await handleAlertEdgeRequest(validSignedRequest(), {
    ...options,
    rpcClient: {
      async rpc() { return { data: null, error: { code: "42501" } }; },
    },
  });
  assertEquals(response.status, 503);
  assertEquals(await response.json(), { code: "temporary_failure" });
});
