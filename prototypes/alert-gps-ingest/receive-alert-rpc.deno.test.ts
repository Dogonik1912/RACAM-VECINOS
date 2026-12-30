import { createDurableAlertReceiver } from "./receive-alert-rpc.deno.ts";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

const input = {
  issuer: "community-slug",
  incidentId: "00000000-0000-4000-8000-000000000001",
  jti: "issuer-jti-1234567890",
  payloadSha256Hex: "ab".repeat(32),
  categoryCode: "public_safety",
};

Deno.test("durable receive adapter maps only minimal fields to the private transaction", async () => {
  let schemaName = "";
  let functionName = "";
  const capturedArgs: Record<string, unknown>[] = [];
  const receive = createDurableAlertReceiver({
    schema(name) {
      schemaName = name;
      return {
        async rpc(name, args) {
          functionName = name;
          capturedArgs.push(args);
          return { data: { code: "accepted" }, error: null };
        },
      };
    },
  });
  assert(await receive(input) === "accepted", "accepted response returned");
  assert(schemaName === "alert_gps_private", "private schema selected");
  assert(functionName === "receive_alert_v1", "exact transaction invoked");
  const receivedArgs = capturedArgs[0];
  assert(receivedArgs.p_issuer_slug === input.issuer, "issuer mapped");
  assert(receivedArgs.p_incident_id === input.incidentId, "incident mapped");
  assert(receivedArgs.p_jti === input.jti, "JTI mapped");
  assert(receivedArgs.p_payload_sha256 === "\\\\x" + input.payloadSha256Hex, "bytea hash mapped");
  assert(receivedArgs.p_category_code === input.categoryCode, "category mapped");
  assert(Object.keys(receivedArgs).length === 5, "no description, coordinates, identity or attachment data sent");
});

Deno.test("durable receive adapter accepts only known transaction result codes", async () => {
  for (const code of ["duplicate", "replay_detected", "idempotency_conflict", "issuer_not_allowed", "invalid_payload"]) {
    const receive = createDurableAlertReceiver({
      schema: () => ({ rpc: async () => ({ data: { code }, error: null }) }),
    });
    assert(await receive(input) === code, "known transaction result returned");
  }
  for (const response of [
    { data: { code: "accepted", extra: "unexpected" }, error: null },
    { data: ["accepted"], error: null },
    { data: { code: "unknown" }, error: null },
    { data: { code: "accepted" }, error: { code: "42501" } },
  ]) {
    const receive = createDurableAlertReceiver({
      schema: () => ({ rpc: async () => response }),
    });
    assert(await receive(input) === null, "malformed/error response fails closed");
  }
});

Deno.test("durable receive adapter rejects malformed hash and transport exceptions", async () => {
  let called = false;
  const receive = createDurableAlertReceiver({
    schema: () => ({ rpc: async () => { called = true; throw new Error("sensitive"); } }),
  });
  assert(await receive({ ...input, payloadSha256Hex: "not-a-hash" }) === null, "malformed hash denied");
  assert(!called, "malformed hash never reaches RPC");
  assert(await receive(input) === null, "transport exception denied");
});
