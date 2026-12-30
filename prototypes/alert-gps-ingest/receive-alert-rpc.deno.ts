/** Minimal PostgREST surface for the private atomic receive RPC. */
export type ReceiveAlertRpcClient = Readonly<{
  schema: (schemaName: "alert_gps_private") => Readonly<{
    rpc: (
      functionName: "receive_alert_v1",
      args: {
        p_issuer_slug: string;
        p_incident_id: string;
        p_jti: string;
        p_payload_sha256: string;
        p_category_code: string;
      },
    ) => Promise<Readonly<{ data: unknown; error: unknown | null }>>;
  }>;
}>;

export type DurableReceiveCode =
  | "accepted"
  | "duplicate"
  | "replay_detected"
  | "idempotency_conflict"
  | "issuer_not_allowed"
  | "invalid_payload";

const ALLOWED = new Set<DurableReceiveCode>([
  "accepted", "duplicate", "replay_detected", "idempotency_conflict",
  "issuer_not_allowed", "invalid_payload",
]);

/**
 * Calls only the SQL transaction that claims the issuer-scoped JTI and stores
 * the minimal national receipt/incident projection. No raw payload is passed.
 * A missing schema exposure, RPC error, malformed response or exception fails closed.
 */
export function createDurableAlertReceiver(client: ReceiveAlertRpcClient) {
  return async (input: Readonly<{
    issuer: string;
    incidentId: string;
    jti: string;
    payloadSha256Hex: string;
    categoryCode: string;
  }>): Promise<DurableReceiveCode | null> => {
    if (!/^[0-9a-f]{64}$/.test(input.payloadSha256Hex)) return null;
    try {
      const { data, error } = await client.schema("alert_gps_private").rpc(
        "receive_alert_v1",
        {
          p_issuer_slug: input.issuer,
          p_incident_id: input.incidentId,
          p_jti: input.jti,
          p_payload_sha256: "\\x" + input.payloadSha256Hex,
          p_category_code: input.categoryCode,
        },
      );
      if (error !== null || data === null || typeof data !== "object" ||
          Array.isArray(data) || Object.keys(data).length !== 1 ||
          !("code" in data) || typeof data.code !== "string" ||
          !ALLOWED.has(data.code as DurableReceiveCode)) return null;
      return data.code as DurableReceiveCode;
    } catch {
      return null;
    }
  };
}
