import { verifyAlertRequestDeno } from "./receiver.deno.ts";

const MAX_BODY_BYTES = 256 * 1024;
const MAX_AUTHORIZATION_CHARS = 8192;
function reply(status: number, code: string, headers: Record<string,string> = {}) {
  return Response.json({ code }, { status, headers: { "cache-control": "no-store", ...headers } });
}
async function readBounded(request: Request): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw Object.assign(new Error("payload_limit_exceeded"), { code: "payload_limit_exceeded" });
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return body;
}
function mapError(error: any) {
  if (error?.code === "invalid_payload") return reply(400, "invalid_payload");
  if (error?.code === "payload_limit_exceeded") return reply(413, "payload_limit_exceeded");
  if (error?.code === "issuer_not_allowed") return reply(403, "issuer_not_allowed");
  if (error?.code === "replay_detected") return reply(409, "replay_detected");
  return reply(401, "invalid_assertion");
}
/** Deno/Supabase-Edge-compatible laboratory boundary. A valid request still returns 503:
 * no durable JTI claim, receipt, or incident transaction is connected. */
export async function handleAlertEdgeRequest(request: Request, options: {
  keyRegistry: Record<string, any>; nowSeconds?: number;
}) {
  if (request.method !== "POST") return reply(405, "method_not_allowed", { allow: "POST" });
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("content-type") || "")) {
    return reply(415, "unsupported_media_type");
  }
  const authorization = request.headers.get("authorization");
  if (!authorization || authorization.length > MAX_AUTHORIZATION_CHARS || authorization.includes(",")) {
    return reply(401, "invalid_assertion");
  }
  let rawBody: Uint8Array;
  try { rawBody = await readBounded(request); }
  catch (error) { return mapError(error); }
  try {
    await verifyAlertRequestDeno({
      authorization, rawBody, keyRegistry: options.keyRegistry, consumedJtis: new Set(),
      ...(Number.isSafeInteger(options.nowSeconds) ? { nowSeconds: options.nowSeconds } : {}),
    });
  } catch (error) { return mapError(error); }
  return reply(503, "temporary_failure", { "retry-after": "30" });
}
