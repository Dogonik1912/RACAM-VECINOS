import { verifyAlertRequest } from "./receiver.mjs";

const MAX_BODY_BYTES = 256 * 1024;
const MAX_AUTHORIZATION_CHARS = 8192;

function response(status, code, extraHeaders = {}) {
  return new Response(JSON.stringify({ code }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

async function readBodyBounded(request) {
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        const error = new Error("payload_limit_exceeded");
        error.code = "payload_limit_exceeded";
        throw error;
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

function mapVerificationError(error) {
  switch (error?.code) {
    case "invalid_payload": return response(400, "invalid_payload");
    case "payload_limit_exceeded": return response(413, "payload_limit_exceeded");
    case "issuer_not_allowed": return response(403, "issuer_not_allowed");
    case "replay_detected": return response(409, "replay_detected");
    default: return response(401, "invalid_assertion");
  }
}

/**
 * HTTP-boundary laboratory adapter only.
 * It validates transport and cryptographic structure but deliberately cannot
 * accept an incident: there is no durable JTI claim, database transaction,
 * receipt, or incident persistence connected to this adapter.
 */
export async function handleAlertHttpRequest(request, {
  keyRegistry,
  nowSeconds,
} = {}) {
  if (request.method !== "POST") {
    return response(405, "method_not_allowed", { allow: "POST" });
  }

  const contentType = request.headers.get("content-type") || "";
  if (!/^application\\/json(?:\\s*;\\s*charset=utf-8)?$/i.test(contentType)) {
    return response(415, "unsupported_media_type");
  }

  const authorization = request.headers.get("authorization");
  if (!authorization || authorization.length > MAX_AUTHORIZATION_CHARS ||
      authorization.includes(",")) {
    return response(401, "invalid_assertion");
  }

  let rawBody;
  try {
    rawBody = await readBodyBounded(request);
  } catch (error) {
    if (error?.code === "payload_limit_exceeded") {
      return response(413, "payload_limit_exceeded");
    }
    return response(400, "invalid_payload");
  }

  try {
    verifyAlertRequest({
      authorization,
      rawBody,
      keyRegistry,
      // A fresh in-memory set prevents this adapter from pretending to offer
      // durable replay protection. Production must claim JTI atomically in DB.
      consumedJtis: new Set(),
      ...(Number.isSafeInteger(nowSeconds) ? { nowSeconds } : {}),
    });
  } catch (error) {
    return mapVerificationError(error);
  }

  // A cryptographically valid request is NOT accepted without persistence.
  return response(503, "temporary_failure", { "retry-after": "30" });
}
