import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import postgres from "npm:postgres@3.4.5";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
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
  if (!DATABASE_URL || !SERVICE || !SUPABASE_URL || !ANON) throw new Error("not_configured");
  if (!sql) sql = postgres(DATABASE_URL, { max: 1, idle_timeout: 10, connect_timeout: 5, ssl: "require", prepare: false });
  return sql;
}

async function getPublicIncident(id: string) {
  const url = new URL(SUPABASE_URL + "/rest/v1/alert_gps_map_incidents");
  url.searchParams.set("select", "id,received_at,category_code");
  url.searchParams.set("id", "eq." + id);
  url.searchParams.set("expires_at", "gt." + new Date().toISOString());
  url.searchParams.set("limit", "1");
  const response = await fetch(url, {
    headers: { apikey: ANON, Authorization: "Bearer " + ANON, Accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error("public_incident_lookup_failed");
  const rows = await response.json();
  return Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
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
    const publicIncident = await getPublicIncident(id);
    if (!publicIncident) return reply(404, { error: "incident_not_public" }, origin);
    const photos = await db().begin(async (tx) => {
      await tx.unsafe("set local role service_role");
      const rows = await tx.unsafe(
        "select i.description, unnest(i.attachment_paths)::text as attachment_path from racam_alert_bridge.incidents i " +
        "join racam_alert_bridge.communities c on c.id=i.community_id " +
        "where i.created_at between ($1::timestamptz - interval '2 seconds') and ($1::timestamptz + interval '2 seconds') " +
        "and i.category_code=$2 and c.community_slug='tafi-del-valle' and c.status='active' " +
        "order by abs(extract(epoch from (i.created_at - $1::timestamptz))) asc limit 1",
        [publicIncident.received_at, publicIncident.category_code],
      );
      console.info("public-media attachment lookup", { received_at: publicIncident.received_at, category: publicIncident.category_code, row_count: rows.length, first_value_type: rows.length ? typeof rows[0].attachment_path : "none" });
      if (rows.length === 0) return { description: "", photos: [] };
      const rawDescription = typeof rows[0].description === "string" ? rows[0].description : "";
      const description = rawDescription
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/gi, "[dato personal oculto]")
        .replace(/\\+?\\d[\\d\\s().-]{7,}\\d/g, "[dato personal oculto]")
        .slice(0, 1200);
      const signedPhotos = [];
      for (const row of rows.slice(0, 5)) {
        const path = row.attachment_path;
        if (typeof path === "string" && path.length > 0 && !path.startsWith("/") && !path.includes("..")) {
          signedPhotos.push(await signPhoto(path));
        }
      }
      console.info("public-media signing result", { candidate_count: rows.length, signed_count: signedPhotos.length });
      return { description, photos: signedPhotos };
    });
    return reply(200, photos, origin);
  } catch (error) {
    console.error("national-alert-public-media failed", error instanceof Error ? error.message : "unknown_error");
    return reply(503, { error: "temporary_failure" }, origin);
  }
});
