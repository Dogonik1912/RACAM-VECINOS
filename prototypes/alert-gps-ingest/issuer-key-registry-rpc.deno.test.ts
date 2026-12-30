import { createIssuerKeyRegistryLoader } from "./issuer-key-registry-rpc.deno.ts";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

const jwk = { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) };
const registry = {
  "community-a": {
    status: "active",
    keys: {
      "key-1": {
        jwk, status: "active", notBefore: 100, notAfter: 200, revokedAt: null,
      },
    },
  },
};

Deno.test("issuer key loader requests only the named issuer and validates public JWK shape", async () => {
  let calledWith = "";
  const load = createIssuerKeyRegistryLoader({
    rpc: async (name, args) => {
      calledWith = name + ":" + args.p_issuer_slug;
      return { data: registry, error: null };
    },
  });
  const result = await load("community-a");
  assert(calledWith === "get_alert_gps_issuer_keys_v1:community-a", "exact scoped RPC called");
  assert(result !== null && "community-a" in result, "issuer registry returned");
});

Deno.test("issuer key loader returns empty registry for an unknown issuer", async () => {
  const load = createIssuerKeyRegistryLoader({
    rpc: async () => ({ data: {}, error: null }),
  });
  const result = await load("missing-community");
  assert(result !== null && Object.keys(result).length === 0, "unknown issuer is not treated as transport failure");
});

Deno.test("issuer key loader rejects unexpected fields, malformed keys and RPC failures", async () => {
  const invalid = [
    { ...registry, extra: {} },
    { "community-a": { ...registry["community-a"], extra: true } },
    { "community-a": { status: "active", keys: { "key-1": { ...registry["community-a"].keys["key-1"], secret: "no" } } } },
    { "other-community": registry["community-a"] },
    ["community-a"],
  ];
  for (const data of invalid) {
    const load = createIssuerKeyRegistryLoader({
      rpc: async () => ({ data, error: null }),
    });
    assert(await load("community-a") === null, "malformed registry rejected");
  }
  const failed = createIssuerKeyRegistryLoader({
    rpc: async () => ({ data: registry, error: { code: "42501" } }),
  });
  assert(await failed("community-a") === null, "RPC error fails closed");
});

Deno.test("issuer key loader rejects invalid slugs before making an RPC call", async () => {
  let called = false;
  const load = createIssuerKeyRegistryLoader({
    rpc: async () => { called = true; return { data: {}, error: null }; },
  });
  assert(await load("bad slug") === null, "invalid slug rejected");
  assert(!called, "invalid slug does not reach RPC");
});
