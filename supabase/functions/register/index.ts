import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ALLOWED_ORIGINS = new Set(["https://localhost","https://racam-vecinos.vercel.app","https://racam-vecinos-elgallegodogonik5-4647.vercel.app"]);
function allowed(origin: string | null) { return !!origin && (ALLOWED_ORIGINS.has(origin) || /^https:\/\/racam-vecinos-[a-z0-9-]+-elgallegodogonik5-4647\.vercel\.app$/.test(origin)); }
function cors(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": allowed(origin) ? origin! : "null",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function reply(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
function str(v: unknown, max: number) { return typeof v === "string" ? v.trim().slice(0, max) : ""; }
function validCuit(value: string) {
  const d = value.replace(/\D/g, "");
  if (!/^\d{11}$/.test(d)) return false;
  const weights = [5,4,3,2,7,6,5,4,3,2]; let sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(d[i]) * weights[i];
  let check = 11 - (sum % 11);
  if (check === 11) check = 0; else if (check === 10) check = 9;
  return check === Number(d[10]);
}
async function hash(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function rest(path: string, init: RequestInit = {}) {
  return await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    ...init,
    headers: { apikey: SERVICE_KEY, Authorization: "Bearer " + SERVICE_KEY,
      "Content-Type": "application/json", ...(init.headers || {}) },
  });
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return reply({ error: "Método no permitido." }, 405, origin);
  if (!allowed(origin)) return reply({ error: "Origen no autorizado." }, 403, origin);
  if (Number(req.headers.get("content-length") || "0") > 12000)
    return reply({ error: "Solicitud demasiado grande." }, 413, origin);
  try {
    const body = await req.json();
    if (str(body.website, 200)) return reply({ ok: true }, 200, origin);
    const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
      || req.headers.get("cf-connecting-ip") || "unknown";
    const ipHash = await hash(forwarded);
    const since = new Date(Date.now() - 3600000).toISOString();
    const recent = await rest("registration_rate_limits?select=id&ip_hash=eq." + ipHash +
      "&attempted_at=gte." + encodeURIComponent(since));
    if (!recent.ok) return reply({ error: "Servicio temporalmente no disponible." }, 503, origin);
    const attempts = await recent.json();
    if (Array.isArray(attempts) && attempts.length >= 5)
      return reply({ error: "Se alcanzó el límite de envíos. Probá nuevamente más tarde." }, 429, origin);
    const logged = await rest("registration_rate_limits", {
      method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ ip_hash: ipHash }),
    });
    if (!logged.ok) return reply({ error: "Servicio temporalmente no disponible." }, 503, origin);
    const now = new Date().toISOString();
    let table = ""; let record: Record<string, unknown>;
    if (body.type === "partner") {
      const organization_name = str(body.organization_name, 180), cuit = str(body.cuit, 20).replace(/\D/g, "");
      const representative_name = str(body.representative_name, 160);
      const email = str(body.email, 254).toLowerCase(), phone = str(body.phone, 40);
      const coordinator_name = str(body.coordinator_name, 160);
      if (organization_name.length < 2 || !validCuit(cuit) || representative_name.length < 2 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.length < 6 ||
        coordinator_name.length < 2 || body.consent !== true)
        return reply({ error: "Revisá los datos obligatorios. El CUIT o el consentimiento no son válidos." }, 400, origin);
      table = "partner_registrations";
      record = { organization_name, cuit, representative_name, email, phone, coordinator_name, consent_at: now };
    } else if (body.type === "neighbor") {
      const full_name = str(body.full_name, 160), dni = str(body.dni, 8);
      const email = str(body.email, 254).toLowerCase(), phone = str(body.phone, 40);
      const address = str(body.address, 240), profile = str(body.profile, 30);
      const callsign = str(body.callsign, 20) || null;
      if (full_name.length < 2 || !/^\d{7,8}$/.test(dni) ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.length < 6 ||
        address.length < 3 || !["neighbor","radio_amateur","both"].includes(profile) || body.consent !== true)
        return reply({ error: "Revisá los datos obligatorios y el consentimiento." }, 400, origin);
      table = "neighbor_registrations";
      record = { full_name, dni, email, phone, address, profile, callsign, consent_at: now };
    } else return reply({ error: "Tipo de registro no válido." }, 400, origin);
    // Prevent repeat requests using stable identifiers; this is enforced server-side.
    const emailCheck = await rest(table + "?select=id&email=eq." + encodeURIComponent(String(record.email)) + "&limit=1");
    if (!emailCheck.ok) return reply({ error: "No se pudo verificar si ya existe un registro." }, 503, origin);
    if ((await emailCheck.json()).length) return reply({ error: "Ya existe una solicitud con ese correo. No necesitás registrarte nuevamente; consultá el estado con administración." }, 409, origin);
    if (body.type === "neighbor") {
      const dniCheck = await rest("neighbor_registrations?select=id&dni=eq." + encodeURIComponent(String(record.dni)) + "&limit=1");
      if (!dniCheck.ok) return reply({ error: "No se pudo verificar si ya existe un registro." }, 503, origin);
      if ((await dniCheck.json()).length) return reply({ error: "Ya existe una solicitud con ese DNI. No envíes otro formulario." }, 409, origin);
    } else {
      const cuitCheck = await rest("partner_registrations?select=id&cuit=eq." + encodeURIComponent(String(record.cuit)) + "&limit=1");
      if (!cuitCheck.ok) return reply({ error: "No se pudo verificar si ya existe un registro." }, 503, origin);
      if ((await cuitCheck.json()).length) return reply({ error: "Ya existe una solicitud con ese CUIT. No envíes otro formulario." }, 409, origin);
    }
    const saved = await rest(table, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(record) });
    if (!saved.ok) { if (saved.status === 409) return reply({ error: "Ya existe un registro con esos datos. No necesitás enviar otro formulario." }, 409, origin); return reply({ error: "No se pudo guardar el registro. Intentá nuevamente." }, 500, origin); }
    return reply({ ok: true, message: "Registro recibido y pendiente de revisión." }, 200, origin);
  } catch (_error) {
    return reply({ error: "No se pudo procesar la solicitud." }, 400, origin);
  }
});
