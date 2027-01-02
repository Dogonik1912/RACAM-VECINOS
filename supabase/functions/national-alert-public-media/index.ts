import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// Retired for privacy: public incident media and free-text descriptions must
// never be retrievable from the public map. Keep this tombstone temporarily so
// older clients receive a safe response while they are upgraded.
const ALLOWED_ORIGINS = new Set([
  "https://racam-argentina.vercel.app",
  "https://localhost",
]);
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin) ? origin : "null",
  "Access-Control-Allow-Headers": "apikey,content-type",
  "Access-Control-Allow-Methods": "GET,OPTIONS",
  "Vary": "Origin",
});
const reply = (status: number, body: unknown, origin: string | null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors(origin),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });

Deno.serve((req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    if (origin && !ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 403, headers: cors(origin) });
    return new Response("ok", { headers: cors(origin) });
  }
  if (req.method !== "GET") return reply(405, { error: "method_not_allowed" }, origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply(403, { error: "origin_not_allowed" }, origin);
  return reply(410, { error: "public_media_retired" }, origin);
});
