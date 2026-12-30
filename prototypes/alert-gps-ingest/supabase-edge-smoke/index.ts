import { createAlertGpsRuntimeFromRpc, type AlertGpsRuntimeRpcClient } from "../_shared/alert-gps-runtime.deno.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

const rpcClient: AlertGpsRuntimeRpcClient = {
  rpc: async (
    functionName: "get_alert_gps_issuer_keys_v1" | "receive_alert_v1",
    args: { p_issuer_slug: string } | {
      p_issuer_slug: string;
      p_incident_id: string;
      p_jti: string;
      p_payload_sha256: string;
      p_category_code: string;
    },
  ) => {
    if (!supabaseUrl || !serviceRoleKey) return { data: null, error: { code: "runtime_config_missing" } };
    try {
      const response = await fetch(
        supabaseUrl.replace(/\/$/, "") + "/rest/v1/rpc/" + functionName,
        {
          method: "POST",
          headers: {
            apikey: serviceRoleKey,
            authorization: "Bearer " + serviceRoleKey,
            "content-type": "application/json",
          },
          body: JSON.stringify(args),
        },
      );
      if (!response.ok) return { data: null, error: { status: response.status } };
      return { data: await response.json(), error: null };
    } catch {
      return { data: null, error: { code: "rpc_transport_failure" } };
    }
  },
};

Deno.serve(createAlertGpsRuntimeFromRpc(rpcClient));
