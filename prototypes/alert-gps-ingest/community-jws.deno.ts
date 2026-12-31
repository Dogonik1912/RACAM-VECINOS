// Strict ES256 compact-JWS verification for registered RACAM community keys.
// This verifies signatures and claims only; durable replay protection remains a DB responsibility.
export type CommunityKeyRegistry = Record<string, { status: string; keys: Record<string, {
  jwk: JsonWebKey; status: string; notBefore: number; notAfter: number; revokedAt?: number | null;
}> }>;

function reject(): never { throw new Error("invalid_community_jws"); }
function exactKeys(value: unknown, expected: string[]): boolean {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...expected].sort().join(",");
}
function decode(value: unknown): Uint8Array<ArrayBuffer> {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) return reject();
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  let binary: string;
  try { binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4)); }
  catch { return reject(); }
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  let canonical = "";
  for (const byte of bytes) canonical += String.fromCharCode(byte);
  canonical = btoa(canonical).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  if (canonical !== value) return reject();
  return bytes;
}
function parse(segment: string): Record<string, unknown> {
  try {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decode(segment)));
    if (!value || typeof value !== "object" || Array.isArray(value)) return reject();
    return value;
  } catch { return reject(); }
}
export async function verifyCommunityJws(input: {
  compactJws: string; expectedIssuer: string; expectedAudience: string;
  expectedPurpose: string; keyRegistry: CommunityKeyRegistry; nowSeconds?: number;
}): Promise<Readonly<Record<string, unknown>>> {
  const parts = input.compactJws.split(".");
  if (parts.length !== 3 || parts.some((part) => !part)) return reject();
  const [h, p, s] = parts;
  const header = parse(h);
  if (!exactKeys(header, ["alg", "kid", "typ"]) || header.alg !== "ES256" ||
      header.typ !== "JWT" || typeof header.kid !== "string" ||
      !/^[A-Za-z0-9._-]{1,128}$/.test(header.kid)) return reject();
  const claims = parse(p);
  if (claims.iss !== input.expectedIssuer || claims.aud !== input.expectedAudience ||
      claims.purpose !== input.expectedPurpose) return reject();
  if (!Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp) ||
      typeof claims.jti !== "string" || !/^[A-Za-z0-9_-]{16,256}$/.test(claims.jti)) return reject();
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const iat = claims.iat as number, exp = claims.exp as number;
  if (exp <= iat || exp - iat > 120 || iat > now + 30 || exp < now - 30) return reject();
  const issuer = input.keyRegistry[input.expectedIssuer];
  if (!issuer || issuer.status !== "active") return reject();
  const record = issuer.keys?.[header.kid];
  if (!record || record.status !== "active" || record.revokedAt != null ||
      !Number.isSafeInteger(record.notBefore) || !Number.isSafeInteger(record.notAfter) ||
      record.notAfter <= record.notBefore || now < record.notBefore || now > record.notAfter) return reject();
  const jwk = record.jwk;
  if (!exactKeys(jwk, ["kty", "crv", "x", "y"]) || jwk.kty !== "EC" || jwk.crv !== "P-256" ||
      typeof jwk.x !== "string" || typeof jwk.y !== "string" ||
      decode(jwk.x).length !== 32 || decode(jwk.y).length !== 32) return reject();
  const signature = decode(s);
  if (signature.length !== 64) return reject();
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, signature,
      new TextEncoder().encode(h + "." + p))) return reject();
  } catch { return reject(); }
  return Object.freeze({ ...claims });
}
