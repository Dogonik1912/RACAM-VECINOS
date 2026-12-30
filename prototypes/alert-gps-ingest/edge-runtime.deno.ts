import { handleAlertEdgeRequest } from "./edge-handler.ts";

function decodeIssuerHint(authorization: string | null): string | null {
  if (typeof authorization !== "string" || !authorization.startsWith("Bearer ")) return null;
  const parts = authorization.slice(7).split(".");
  if (parts.length !== 3 || !/^[A-Za-z0-9_-]+$/.test(parts[1])) return null;
  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(
      atob(normalized + "=".repeat((4 - normalized.length % 4) % 4)),
      (char) => char.charCodeAt(0),
    );
    const claims = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (claims === null || typeof claims !== "object" || Array.isArray(claims) ||
        typeof claims.iss !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(claims.iss)) return null;
    return claims.iss;
  } catch {
    return null;
  }
}

/**
 * Composes the per-issuer key lookup with the verified HTTP boundary.
 * The untrusted issuer claim is used only as a lookup hint; the receiver still
 * verifies ES256, audience, purpose, body hash, key state and JTI before any durable write.
 */
export function createAlertGpsEdgeRuntime(dependencies: Readonly<{
  loadIssuerKeyRegistry: (issuerSlug: string) => Promise<Record<string, unknown> | null>;
  receiveDurably: NonNullable<Parameters<typeof handleAlertEdgeRequest>[1]["receiveDurably"]>;
}>) {
  return async (request: Request): Promise<Response> => {
    const issuerHint = decodeIssuerHint(request.headers.get("authorization"));
    if (issuerHint === null) {
      return await handleAlertEdgeRequest(request, {
        keyRegistry: {},
        receiveDurably: dependencies.receiveDurably,
      });
    }
    let keyRegistry: Record<string, unknown> | null;
    try {
      keyRegistry = await dependencies.loadIssuerKeyRegistry(issuerHint);
    } catch {
      return Response.json(
        { code: "temporary_failure" },
        { status: 503, headers: { "cache-control": "no-store", "retry-after": "30" } },
      );
    }
    if (keyRegistry === null) {
      return Response.json(
        { code: "temporary_failure" },
        { status: 503, headers: { "cache-control": "no-store", "retry-after": "30" } },
      );
    }
    return await handleAlertEdgeRequest(request, {
      keyRegistry,
      receiveDurably: dependencies.receiveDurably,
    });
  };
}
