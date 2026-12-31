import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import postgres from "npm:postgres@3.4.5";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const DATABASE_URL = Deno.env.get("ALERT_GPS_DATABASE_URL") || Deno.env.get("SUPABASE_DB_URL") || "";
const ORIGINS = new Set(["https://racam-argentina.vercel.app"]);
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ORIGINS.has(origin) ? origin : "null",
  "Access-Control-Allow-Headers": "apikey,content-type",
  "Access-Control-Allow-Methods": "GET,OPTIONS",
  "Vary": "Origin",
});
const reply = (status: number, body: unknown, origin: string | null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });

let sql: ReturnType<typeof postgres> | null = null;
function db() {
  if (!DATABASE_URL || !SERVICE || !SUPABASE_URL) throw new Error("not_configured");
  if (!sql) sql = postgres(DATABASE_URL, { max: 1, idle_timeout: 10, connect_timeout: 5, ssl: "require", prepare: false });
  return sql;
}
async function signPhoto(path: string) {
  const safePath = path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(SUPABASE_URL + "/storage/v1/object/sign/alert-gps-private/" + safePath, {
    method: "POST",
    headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE, "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: 3600 }),
  });
  if (!response.ok) throw new Error("photo_sign_failed");
  const data = await response.json();
  if (typeof data.signedURL !== "string" || !data.signedURL) throw new Error("photo_sign_invalid");
  const signedPath = data.signedURL.startsWith("/") ? data.signedURL : "/" + data.signedURL;
  return SUPABASE_URL + "/storage/v1" + signedPath;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "GET") return reply(405, { error: "method_not_allowed" }, origin);
  if (origin && !ORIGINS.has(origin)) return reply(403, { error: "origin_not_allowed" }, origin);
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return reply(400, { error: "invalid_incident_id" }, origin);
  }
  try {
    const photos = await db().begin(async (tx) => {
      await tx.unsafe("set local role service_role");
      const visible = await tx.unsafe(
        "select id from public.alert_gps_map_incidents where id=$1::uuid and expires_at > now() limit 1",
        [id],
      );
      if (!visible.length) return null;
      const rows = await tx.unsafe(
        "select i.attachment_paths from racam_alert_bridge.incidents i " +
        "join racam_alert_bridge.communities c on c.id=i.community_id " +
        "where i.incident_id=$1::uuid and c.community_slug='tafi-del-valle' and c.status='active' limit 1",
        [id],
      );
      const paths = rows.length && Array.isArray(rows[0].attachment_paths) ? rows[0].attachment_paths : [];
      const signedPhotos = [];
      for (const path of paths.slice(0, 5)) {
        if (typeof path === "string" && path.length > 0 && !path.startsWith("/") && !path.includes("..")) {
          signedPhotos.push(await signPhoto(path));
        }
      }
      return signedPhotos;
    });
    if (photos === null) return reply(404, { error: "incident_not_public" }, origin);
    return reply(200, { photos }, origin);
  } catch {
    return reply(503, { error: "temporary_failure" }, origin);
  }
});
