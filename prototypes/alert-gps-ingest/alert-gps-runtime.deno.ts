import { createDurableAlertReceiver } from "./receive-alert-rpc.deno.ts";
import { createIssuerKeyRegistryLoader } from "./issuer-key-registry-rpc.deno.ts";
import { createAlertGpsEdgeRuntime } from "./edge-runtime.deno.ts";

export type AlertGpsRuntimeRpcClient = Readonly<{
  rpc: {
    (
      functionName: "get_alert_gps_issuer_keys_v1",
      args: { p_issuer_slug: string },
    ): PromiseLike<Readonly<{ data: unknown; error: unknown | null }>>;
    (
      functionName: "receive_alert_v1",
      args: {
        p_issuer_slug: string;
        p_incident_id: string;
        p_jti: string;
        p_payload_sha256: string;
        p_category_code: string;
      },
    ): PromiseLike<Readonly<{ data: unknown; error: unknown | null }>>;
  };
}>;

/** One RPC client, one scoped key lookup, and one atomic durable receive path. */
export function createAlertGpsRuntimeFromRpc(client: AlertGpsRuntimeRpcClient) {
  return createAlertGpsEdgeRuntime({
    loadIssuerKeyRegistry: createIssuerKeyRegistryLoader(client),
    receiveDurably: createDurableAlertReceiver(client),
  });
}
