import { verifyAttachmentTicketDeno } from "./attachment-ticket.deno.ts";
import { verifyTransferReceiptDeno } from "./transfer-receipt.deno.ts";

const enc = new TextEncoder();
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const hash = (n: string) => n.repeat(64);
function b64u(bytes: Uint8Array): string {
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/=/g, "").replace(/\\+/g, "-").replace(/\\//g, "_");
}
async function signer(issuer: string, claims: Record<string, unknown>) {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const exported = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const jwk = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y } as JsonWebKey;
  const header = b64u(enc.encode(JSON.stringify({ alg: "ES256", typ: "JWT", kid: "community-test-key" })));
  const payload = b64u(enc.encode(JSON.stringify(claims)));
  const input = enc.encode(header + "." + payload);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, input));
  return {
    compactJws: header + "." + payload + "." + b64u(sig),
    registry: { [issuer]: { status: "active", keys: { "community-test-key": {
      jwk, status: "active", notBefore: 900, notAfter: 1200, revokedAt: null,
    } } } },
  };
}
async function rejected(p: Promise<unknown>, label: string) {
  let ok = false; try { await p; } catch { ok = true; }
  if (!ok) throw new Error(label + " must be rejected");
}
const ticketBase = {
  contract_version: "1.0.0", iss: "origin-1000", aud: "tafi-4137", purpose: "alert-gps-attachment",
  grant_id: uuid(1), incident_id: uuid(2), assignment_version: 7, attachment_id: uuid(3),
  media_type: "image/jpeg", byte_size: 12345, sha256: hash("a"), iat: 1000, exp: 1090,
  jti: "attachment-ticket-jti-1234",
};
function ticketArgs(f: Awaited<ReturnType<typeof signer>>, compactJws = f.compactJws) {
  return { compactJws, expectedIssuer: "origin-1000", expectedDestination: "tafi-4137",
    expectedGrantId: uuid(1), expectedIncidentId: uuid(2), expectedAssignmentVersion: 7,
    expectedAttachmentId: uuid(3), keyRegistry: f.registry, nowSeconds: 1050 };
}

Deno.test("accepts a valid attachment ticket bound to exact origin, destination, grant and file", async () => {
  const f = await signer("origin-1000", ticketBase);
  const result = await verifyAttachmentTicketDeno(ticketArgs(f));
  if (result.byteSize !== 12345 || result.attachmentId !== uuid(3) || result.sha256 !== hash("a"))
    throw new Error("ticket metadata binding failed");
  if (!Object.isFrozen(result)) throw new Error("verified ticket must be immutable");
});

Deno.test("rejects attachment ticket substitution, invalid MIME, hash and extra claims", async () => {
  for (const patch of [
    { aud: "other-community" }, { grant_id: uuid(9) }, { incident_id: uuid(9) },
    { assignment_version: 8 }, { attachment_id: uuid(8) }, { media_type: "text/html" },
    { byte_size: 0 }, { sha256: "bad" }, { private_url: "https://example.invalid/file" },
  ]) {
    const f = await signer("origin-1000", { ...ticketBase, ...patch });
    await rejected(verifyAttachmentTicketDeno(ticketArgs(f)), "invalid attachment ticket");
  }
});

const receiptBase = {
  contract_version: "1.0.0", iss: "tafi-4137", aud: "racam-argentina-alert-gps",
  purpose: "alert-gps-transfer-receipt", receipt_id: uuid(10), incident_id: uuid(2),
  issuer_community_id: "origin-1000", destination_community_id: "tafi-4137",
  assignment_version: 7, projection_sha256: hash("b"),
  attachment_receipts: [{ attachment_id: uuid(3), sha256: hash("a") }],
  received_at: "2026-12-31T00:00:00.000Z", iat: 1000, exp: 1090, jti: "transfer-receipt-jti-123",
};
function receiptArgs(f: Awaited<ReturnType<typeof signer>>, compactJws = f.compactJws) {
  return { compactJws, expectedDestination: "tafi-4137", expectedIssuerCommunityId: "origin-1000",
    expectedIncidentId: uuid(2), expectedAssignmentVersion: 7, expectedProjectionSha256: hash("b"),
    expectedAttachmentReceipts: [{ attachmentId: uuid(3), sha256: hash("a") }],
    keyRegistry: f.registry, nowSeconds: 1050 };
}

Deno.test("accepts a valid signed receipt only when projection and stored attachment hashes match", async () => {
  const f = await signer("tafi-4137", receiptBase);
  const result = await verifyTransferReceiptDeno(receiptArgs(f));
  if (result.incidentId !== uuid(2) || result.attachmentReceipts.length !== 1 ||
      result.attachmentReceipts[0].attachmentId !== uuid(3)) throw new Error("receipt binding failed");
  if (!Object.isFrozen(result) || !Object.isFrozen(result.attachmentReceipts))
    throw new Error("verified receipt must be immutable");
});

Deno.test("rejects stale assignment, wrong destination, altered projection and attachment receipts", async () => {
  for (const patch of [
    { destination_community_id: "other-community" }, { issuer_community_id: "other-origin" },
    { assignment_version: 8 }, { projection_sha256: hash("c") },
    { attachment_receipts: [] },
    { attachment_receipts: [{ attachment_id: uuid(3), sha256: hash("c") }] },
    { attachment_receipts: [{ attachment_id: uuid(3), sha256: hash("a") }, { attachment_id: uuid(3), sha256: hash("a") }] },
    { private_description: "must-not-be-in-receipt" },
  ]) {
    const f = await signer("tafi-4137", { ...receiptBase, ...patch });
    await rejected(verifyTransferReceiptDeno(receiptArgs(f)), "invalid transfer receipt");
  }
});

Deno.test("rejects tampered signatures and expired community tickets/receipts", async () => {
  const f = await signer("origin-1000", ticketBase);
  const parts = f.compactJws.split(".");
  const bad = parts[2].split(""); bad[0] = bad[0] === "A" ? "B" : "A";
  await rejected(verifyAttachmentTicketDeno(ticketArgs(f, parts[0] + "." + parts[1] + "." + bad.join(""))), "tampered ticket");
  const expired = await signer("origin-1000", { ...ticketBase, iat: 800, exp: 950 });
  await rejected(verifyAttachmentTicketDeno(ticketArgs(expired)), "expired ticket");
  const expiredReceipt = await signer("tafi-4137", { ...receiptBase, iat: 800, exp: 950 });
  await rejected(verifyTransferReceiptDeno(receiptArgs(expiredReceipt)), "expired receipt");
});
