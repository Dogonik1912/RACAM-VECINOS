import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import postgres from "npm:postgres@3.4.5";

const URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const PUBLIC = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
const DATABASE_URL = Deno.env.get("ALERT_GPS_DATABASE_URL") || Deno.env.get("SUPABASE_DB_URL") || "";
const COMMUNITY_SLUG = "tafi-del-valle";
const ORIGINS = new Set([
  "https://racam-argentina.vercel.app",
  "https://racam-argentina-elgallegodogonik5-4647.vercel.app",
  "https://racam-argentina-git-main-elgallegodogonik5-4647.vercel.app",
]);
const allowed = (origin: string | null) =>
  !!origin && (ORIGINS.has(origin) || /^https:\/\/racam-argentina-[a-z0-9-]+-elgallegodogonik5-4647\.vercel\.app$/.test(origin));
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": allowed(origin) ? origin! : "null",
  "Access-Control-Allow-Headers": "authorization,apikey,content-type",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Vary": "Origin",
});
const reply = (status: number, body: unknown, origin: string | null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

let sql: ReturnType<typeof postgres> | null = null;
function db() {
  if (!DATABASE_URL) throw new Error("database_not_configured");
  if (!sql) sql = postgres(DATABASE_URL, { max: 1, idle_timeout: 10, connect_timeout: 5, ssl: "require", prepare: false });
  return sql;
}
async function withAdminDb<T>(fn: (tx: any) => Promise<T>): Promise<T> {
  return await db().begin(async (tx) => {
    await tx.unsafe("set local role service_role");
    return await fn(tx);
  });
}
async function admin(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) throw new Response("unauthorized", { status: 401 });
  const authResponse = await fetch(URL + "/auth/v1/user", {
    headers: { apikey: PUBLIC, Authorization: "Bearer " + token },
  });
  if (!authResponse.ok) throw new Response("unauthorized", { status: 401 });
  const user = await authResponse.json();
  const roleResponse = await fetch(
    URL + "/rest/v1/racam_national_admins?select=role&auth_user_id=eq." +
      encodeURIComponent(user.id) + "&active=eq.true&limit=1",
    { headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE } },
  );
  if (!roleResponse.ok) throw new Error("role_check");
  const rows = await roleResponse.json();
  if (!rows.length || !["national_admin", "national_editor", "national_supervisor"].includes(rows[0].role)) {
    throw new Response("forbidden", { status: 403 });
  }
  return user;
}
async function signed(path: string) {
  const response = await fetch(URL + "/storage/v1/object/sign/alert-gps-private/" + path, {
    method: "POST",
    headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE, "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: 3600 }),
  });
  if (!response.ok) throw new Error("sign_url");
  const data = await response.json();
  return URL + (data.signedURL?.startsWith("/") ? data.signedURL : "/" + data.signedURL);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (!allowed(origin)) return reply(403, { error: "origin_not_allowed" }, origin);
  try {
    const actor = await admin(req);
    if (req.method === "GET") {
      const rows = await withAdminDb((tx) => tx.unsafe(
        "select i.incident_id,i.created_at,i.description,i.reporter_id,i.attachment_paths," +
          "i.reviewed_at,i.reviewed_by,c.display_name,c.community_slug " +
          "from racam_alert_bridge.incidents i " +
          "join racam_alert_bridge.communities c on c.id=i.community_id " +
          "where c.community_slug=$1 and c.status='active' " +
          "order by i.created_at desc limit 100",
        [COMMUNITY_SLUG],
      ));
      const reports = [];
      for (const row of rows) {
        const photos = [];
        for (const path of (row.attachment_paths || [])) photos.push(await signed(path));
        let reporterEmail = "Cuenta registrada";
        if (row.reporter_id) {
          const userResponse = await fetch(URL + "/auth/v1/admin/users/" + encodeURIComponent(row.reporter_id), {
            headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE },
          });
          if (userResponse.ok) {
            const userData = await userResponse.json();
            reporterEmail = userData.user?.email || reporterEmail;
          }
        }
        reports.push({
          id: row.incident_id,
          created_at: row.created_at,
          category_code: "Reporte GPS",
          description: row.description,
          reporter_id: row.reporter_id,
          reporter_email: reporterEmail,
          community: row.display_name,
          community_slug: row.community_slug,
          reviewed_at: row.reviewed_at,
          photos,
        });
      }
      return reply(200, { reports, unread: reports.filter((report) => !report.reviewed_at).length }, origin);
    }
    if (req.method === "POST") {
      const body = await req.json();
      if (body?.action !== "review" || typeof body.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id)) {
        return reply(400, { error: "invalid_action" }, origin);
      }
      const rows = await withAdminDb((tx) => tx.unsafe(
        "update racam_alert_bridge.incidents " +
          "set reviewed_at=coalesce(reviewed_at,now()), reviewed_by=$2 " +
          "where incident_id=$1::uuid and community_id=(" +
          "select id from racam_alert_bridge.communities where community_slug=$3 and status='active') " +
          "returning incident_id",
        [body.id, actor.id, COMMUNITY_SLUG],
      ));
      if (!rows.length) return reply(404, { error: "not_found" }, origin);
      return reply(200, { ok: true }, origin);
    }
    return reply(405, { error: "method_not_allowed" }, origin);
  } catch (error) {
    if (error instanceof Response) {
      return reply(error.status, { error: error.status === 401 ? "unauthorized" : "forbidden" }, origin);
    }
    return reply(503, { error: "temporary_failure" }, origin);
  }
});
