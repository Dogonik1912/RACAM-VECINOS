/** Loads one issuer's public ES256 key set through the service-only public RPC. */
export type IssuerKeyRegistryRpcClient = Readonly<{
  rpc: (
    functionName: "get_alert_gps_issuer_keys_v1",
    args: { p_issuer_slug: string },
  ) => PromiseLike<Readonly<{ data: unknown; error: unknown | null }>>;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}

/** Returns null on RPC/shape failure; unknown issuers return an empty registry. */
export function createIssuerKeyRegistryLoader(client: IssuerKeyRegistryRpcClient) {
  return async (issuerSlug: string): Promise<Record<string, unknown> | null> => {
    if (typeof issuerSlug !== "string" ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(issuerSlug)) return null;
    try {
      const { data, error } = await client.rpc(
        "get_alert_gps_issuer_keys_v1",
        { p_issuer_slug: issuerSlug },
      );
      if (error !== null || !isRecord(data)) return null;
      const issuers = Object.keys(data);
      if (issuers.length === 0) return {};
      if (issuers.length !== 1 || issuers[0] !== issuerSlug) return null;
      const issuer = data[issuerSlug];
      if (!isRecord(issuer) || !hasExactKeys(issuer, ["status", "keys"]) ||
          !["active", "pending", "suspended", "revoked"].includes(String(issuer.status)) ||
          !isRecord(issuer.keys)) return null;
      for (const [kid, key] of Object.entries(issuer.keys)) {
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(kid) || !isRecord(key) ||
            !hasExactKeys(key, ["jwk", "status", "notBefore", "notAfter", "revokedAt"]) ||
            !["active", "revoked"].includes(String(key.status)) ||
            !Number.isSafeInteger(key.notBefore) || !Number.isSafeInteger(key.notAfter) ||
            !(key.revokedAt === null || Number.isSafeInteger(key.revokedAt)) ||
            !isRecord(key.jwk) ||
            !hasExactKeys(key.jwk, ["kty", "crv", "x", "y"])) return null;
      }
      return data;
    } catch {
      return null;
    }
  };
}
