import { createAlertGpsEdgeRuntime } from "./edge-runtime.deno.ts";

function b64u(value: string): string {
  return btoa(value).replace(/=/g, "").replaceAll("+", "-").replaceAll("/", "_");
}
function requestWithClaims(claims: Record<string, unknown>, header: Record<string, unknown> = {}) {
  const token = b64u(JSON.stringify(header)) + "." + b64u(JSON.stringify(claims)) + ".AA";
  return new Request("https://local.test/alert-gps", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + token,
    },
    body: "{}",
  });
}
function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

Deno.test("edge runtime uses untrusted issuer only to load a key set, then requires normal ES256 verification", async () => {
  let lookedUp = "";
  let durableCalls = 0;
  const runtime = createAlertGpsEdgeRuntime({
    loadIssuerKeyRegistry: async (slug) => {
      lookedUp = slug;
      return { [slug]: { status: "active", keys: {} } };
    },
    receiveDurably: async () => { durableCalls++; return "accepted"; },
  });
  const response = await runtime(requestWithClaims(
    { iss: "community-a" },
    { alg: "none", typ: "JWT", kid: "key-1" },
  ));
  assert(lookedUp === "community-a", "issuer used as scoped key lookup hint");
  assert(response.status === 401, "unsigned assertion rejected by verified boundary");
  assert(durableCalls === 0, "no durable receive before signature verification");
});

Deno.test("edge runtime does not query key registry for malformed issuer assertions", async () => {
  let lookups = 0;
  const runtime = createAlertGpsEdgeRuntime({
    loadIssuerKeyRegistry: async () => { lookups++; return {}; },
    receiveDurably: async () => "accepted",
  });
  const response = await runtime(requestWithClaims({ iss: "invalid issuer" }));
  assert(response.status === 401, "malformed issuer assertion rejected");
  assert(lookups === 0, "malformed issuer does not trigger lookup");
});

Deno.test("edge runtime fails closed when issuer registry is unavailable", async () => {
  let durableCalls = 0;
  const runtime = createAlertGpsEdgeRuntime({
    loadIssuerKeyRegistry: async () => null,
    receiveDurably: async () => { durableCalls++; return "accepted"; },
  });
  const response = await runtime(requestWithClaims({ iss: "community-a" }));
  assert(response.status === 503, "registry outage is temporary failure");
  assert(durableCalls === 0, "no write when key registry cannot be loaded");
  const body = await response.json();
  assert(body.code === "temporary_failure", "generic response contains no sensitive details");
});
