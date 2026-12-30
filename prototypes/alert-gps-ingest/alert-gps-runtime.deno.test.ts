import { createAlertGpsRuntimeFromRpc } from "./alert-gps-runtime.deno.ts";

function b64u(value: string): string {
  return btoa(value).replace(/=/g, "").replaceAll("+", "-").replaceAll("/", "_");
}
function requestFor(issuer: string) {
  const header = b64u(JSON.stringify({ alg: "none", typ: "JWT", kid: "key-1" }));
  const claims = b64u(JSON.stringify({ iss: issuer }));
  return new Request("https://local.test/alert-gps", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + header + "." + claims + ".AA",
    },
    body: "{}",
  });
}
function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

Deno.test("composed RPC runtime loads issuer keys but never receives before ES256 verification", async () => {
  const calls: string[] = [];
  const runtime = createAlertGpsRuntimeFromRpc({
    rpc: async (name, args) => {
      calls.push(name);
      if (name === "get_alert_gps_issuer_keys_v1") {
        assert(args.p_issuer_slug === "community-a", "issuer slug scoped");
        return {
          data: { "community-a": { status: "active", keys: {} } },
          error: null,
        };
      }
      return { data: { code: "accepted" }, error: null };
    },
  });
  const response = await runtime(requestFor("community-a"));
  assert(response.status === 401, "unsigned token rejected");
  assert(calls.length === 1 && calls[0] === "get_alert_gps_issuer_keys_v1",
    "receive RPC is not called before ES256 verification");
});
