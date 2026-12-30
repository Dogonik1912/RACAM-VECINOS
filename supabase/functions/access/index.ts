import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const COMMUNITY_ID = "5a9366ba-104c-408b-b8fb-267682599a92";
const ORIGINS = new Set([
  "https://racam-vecinos.vercel.app",
  "https://racam-vecinos-elgallegodogonik5-4647.vercel.app"
]);
const allowed = (origin: string | null) => !!origin && (
  ORIGINS.has(origin) ||
  /^https:\/\/racam-vecinos-[a-z0-9-]+-elgallegodogonik5-4647\.vercel\.app$/.test(origin)
);
const headers = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin === null ? "*" : allowed(origin) ? origin! : "null",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
});
const reply = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...headers(origin), "Content-Type": "application/json", "Cache-Control": "no-store" }
  });

const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
async function db(path: string, init: RequestInit = {}) {
  return fetch(URL + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: SERVICE,
      Authorization: "Bearer " + SERVICE,
      "Content-Type": "application/json",
      ...(init.headers || {})
    }
  });
}
async function findAuthUserByEmail(email: string) {
  const response = await fetch(URL + "/auth/v1/admin/users?page=1&per_page=1000", {
    headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE }
  });
  if (!response.ok) throw new Error("auth_lookup");
  const users = (await response.json()).users || [];
  return users.find((user: any) => String(user.email || "").trim().toLowerCase() === email) || null;
}
async function isCommunityAdmin(userId: string) {
  const response = await db(
    "racam_community_admins?select=role&community_id=eq." + COMMUNITY_ID +
    "&user_id=eq." + encodeURIComponent(userId) + "&active=eq.true&limit=1"
  );
  if (!response.ok) throw new Error("admin_lookup");
  const rows = await response.json();
  return Array.isArray(rows) && rows.some((row: any) =>
    ["local_admin", "local_moderator"].includes(row.role)
  );
}
async function registrationForEmail(email: string) {
  const q = encodeURIComponent(email);
  const results: any[] = [];
  for (const [table, type, nameField] of [
    ["neighbor_registrations", "neighbor", "full_name"],
    ["partner_registrations", "partner", "organization_name"]
  ] as const) {
    const response = await db(
      table + "?select=status," + nameField + "&email=eq." + q +
      "&order=created_at.desc&limit=5"
    );
    if (!response.ok) throw new Error("registration_lookup");
    const rows = await response.json();
    for (const row of rows) results.push({
      type,
      name: row[nameField],
      status: String(row.status || "pending").toLowerCase()
    });
  }
  const priority = (status: string) =>
    status === "approved" ? 0 :
    status === "pending" ? 1 :
    status === "reviewing" ? 2 : 3;
  results.sort((a, b) => priority(a.status) - priority(b.status));
  return results[0] || null;
}
async function ensureAuthUser(email: string, existing: any | null) {
  if (existing) return existing;
  const password = Array.from(crypto.getRandomValues(new Uint8Array(48)))
    .map(value => value.toString(16).padStart(2, "0")).join("");
  const response = await fetch(URL + "/auth/v1/admin/users", {
    method: "POST",
    headers: {
      apikey: SERVICE,
      Authorization: "Bearer " + SERVICE,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ email, password, email_confirm: false })
  });
  if (response.ok) {
    const created = await response.json();
    return created.user || created;
  }
  if (response.status === 409 || response.status === 422) {
    const raced = await findAuthUserByEmail(email);
    if (raced) return raced;
  }
  throw new Error("auth_create");
}
async function hash(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
}
async function accessRateLimited(ip: string, email: string) {
  const ipHash = await hash("access:ip:" + ip);
  const emailHash = await hash("access:email:" + email);
  const response = await fetch(URL + "/rest/v1/rpc/racam_check_access_rate_limit", {
    method: "POST",
    headers: {
      apikey: SERVICE,
      Authorization: "Bearer " + SERVICE,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ p_ip_hash: ipHash, p_email_hash: emailHash })
  });
  if (!response.ok) throw new Error("rate_limit_check");
  const allowed = await response.json();
  if (typeof allowed !== "boolean") throw new Error("rate_limit_response");
  return !allowed;
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  if (request.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (request.method !== "POST")
    return reply({ error: "Método no permitido." }, 405, origin);

  try {
    const body = await request.json();
    const hasBearer = (request.headers.get("authorization") || "").startsWith("Bearer ");
    // Some installed Android web-app contexts omit Origin. Permit only the
    // authenticated session check in that case; public email actions remain origin-restricted.
    if (!allowed(origin) && !(origin === null && body.action === "check" && hasBearer))
      return reply({ error: "Solicitud no autorizada." }, 403, origin);

    if (body.action === "lookup") {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!validEmail(email)) return reply({ error: "Ingresá un correo válido." }, 400, origin);
      // Do not disclose whether an email exists or expose a registration status.
      return reply({ registered: false }, 200, origin);
    }

    if (body.action === "request") {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!validEmail(email)) return reply({ error: "Ingresá un correo válido." }, 400, origin);

      const ip = request.headers.get("cf-connecting-ip") ||
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
      if (await accessRateLimited(ip, email))
        return reply({ error: "Demasiadas solicitudes. Probá nuevamente más tarde." }, 429, origin);

      const [record, existingUser] = await Promise.all([
        registrationForEmail(email),
        findAuthUserByEmail(email)
      ]);
      const invitedAdmin = existingUser?.id ? await isCommunityAdmin(existingUser.id) : false;

      if (record) {
        // Create an unprivileged Auth identity only for an existing application.
        // The person must still prove access to the email through the magic link.
        await ensureAuthUser(email, existingUser);
      } else if (invitedAdmin) {
        // Invited administrators already have an Auth identity and active membership.
      }

      // Identical public response for existing and unknown addresses.
      return reply({ ok: true }, 200, origin);
    }

    if (body.action === "check") {
      const authorization = request.headers.get("authorization") || "";
      if (!authorization.startsWith("Bearer "))
        return reply({ error: "Iniciá sesión para continuar." }, 401, origin);

      const userResponse = await fetch(URL + "/auth/v1/user", {
        headers: { apikey: SERVICE, Authorization: authorization }
      });
      if (!userResponse.ok)
        return reply({ error: "La sesión no es válida. Volvé a ingresar." }, 401, origin);

      const user = await userResponse.json();
      const email = String(user.email || "").trim().toLowerCase();

      if (await isCommunityAdmin(user.id))
        return reply({ approved: true, registered: true, type: "admin", name: email, role: "administrator" }, 200, origin);

      const record = await registrationForEmail(email);
      if (!record) return reply({ approved: false, registered: false }, 200, origin);
      if (record.status === "approved")
        return reply({ approved: true, registered: true, type: record.type, name: record.name, status: "approved" }, 200, origin);

      return reply({
        approved: false,
        registered: true,
        type: record.type,
        name: record.name,
        status: record.status
      }, 200, origin);
    }

    return reply({ error: "Acción no válida." }, 400, origin);
  } catch (_error) {
    return reply({ error: "No se pudo procesar la solicitud. Intentá nuevamente." }, 503, origin);
  }
});