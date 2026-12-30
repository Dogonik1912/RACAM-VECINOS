import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
const ORIGINS = new Set([
  "https://racam-argentina.vercel.app",
  "https://racam-argentina-elgallegodogonik5-4647.vercel.app",
  "https://racam-argentina-git-main-elgallegodogonik5-4647.vercel.app"
]);
const allowedOrigin = (origin: string | null) => !!origin && (ORIGINS.has(origin) || /^https:\/\/racam-argentina-[a-z0-9-]+-elgallegodogonik5-4647\.vercel\.app$/.test(origin));
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": allowedOrigin(origin) ? origin! : "null",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Vary": "Origin"
});
const reply = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" } });
const uuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const str = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const allowedTypes = new Set(["short_text", "long_text", "url", "email", "phone", "date", "number", "boolean", "single_choice", "multi_choice"]);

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
async function rows(path: string) {
  const response = await db(path);
  if (!response.ok) throw new Error("No se pudieron consultar los contenidos.");
  return await response.json();
}
async function writeAudit(actor: string, action: string, type: string, id: string | null, outcome = "success") {
  const response = await db("racam_national_audit_log", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ actor_auth_user_id: actor, action, entity_type: type, entity_id: id, outcome })
  });
  if (!response.ok) throw new Error("No se pudo registrar la auditoría de la operación.");
}
async function requireAdmin(request: Request) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) throw new Response(JSON.stringify({ error: "Iniciá sesión para continuar." }), { status: 401 });
  const auth = await fetch(URL + "/auth/v1/user", {
    headers: { apikey: PUBLIC_KEY, Authorization: "Bearer " + token }
  });
  if (!auth.ok) throw new Response(JSON.stringify({ error: "La sesión no es válida." }), { status: 401 });
  const user = await auth.json();
  const result = await db("racam_national_admins?select=role&auth_user_id=eq." + encodeURIComponent(user.id) + "&active=eq.true&limit=1");
  if (!result.ok) throw new Error("No se pudo verificar el rol nacional.");
  const admins = await result.json();
  if (!admins.length || !["national_admin", "national_editor", "national_supervisor"].includes(admins[0].role)) {
    throw new Response(JSON.stringify({ error: "La cuenta existe, pero todavía no tiene permisos de administración nacional." }), { status: 403 });
  }
  return { id: user.id as string, email: user.email as string, role: admins[0].role as string };
}
function cleanSlug(value: unknown) {
  return str(value, 200).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 200);
}
async function saveRow(table: string, id: unknown, payload: Record<string, unknown>) {
  const existing = uuid(id);
  const response = await db(table + (existing ? "?id=eq." + encodeURIComponent(id) : ""), {
    method: existing ? "PATCH" : "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error("No se pudo guardar el contenido. Verificá los datos y los campos obligatorios.");
  const saved = await response.json();
  if (!saved?.[0]) throw new Error("La operación no devolvió el registro guardado.");
  return saved[0];
}
async function softHide(table: string, id: unknown, status: string, actor: string, entity: string) {
  if (!uuid(id)) throw new Error("Identificador no válido.");
  const response = await db(table + "?id=eq." + encodeURIComponent(id), {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ status, updated_at: new Date().toISOString(), ...(table === "racam_national_content_items" ? { deleted_at: new Date().toISOString(), updated_by: actor } : {}) })
  });
  if (!response.ok || !(await response.json()).length) throw new Error("No se pudo archivar el contenido.");
  await writeAudit(actor, "content_hidden", entity, id);
}
Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (!allowedOrigin(origin)) return reply({ error: "Origen no autorizado." }, 403, origin);
  try {
    if (request.method === "GET") {
      const actor = await requireAdmin(request);
      const [items, sections, cards, fields, media] = await Promise.all([
        rows("racam_national_content_items?select=*&order=updated_at.desc"),
        rows("racam_national_content_sections?select=*&order=position.asc"),
        rows("racam_national_content_cards?select=*&order=position.asc"),
        rows("racam_national_content_fields?select=*&order=position.asc"),
        rows("racam_national_media_assets?select=*&order=created_at.desc")
      ]);
      let admins: unknown[] = [];
      if (actor.role === "national_admin") {
        const adminRows = await rows("racam_national_admins?select=auth_user_id,role,active&active=eq.true&order=role.asc");
        const usersResponse = await fetch(URL + "/auth/v1/admin/users?page=1&per_page=1000", { headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE } });
        if (!usersResponse.ok) throw new Error("No se pudo consultar la lista de administradores.");
        const users = (await usersResponse.json()).users || [];
        admins = adminRows.map((a: any) => ({ id: a.auth_user_id, role: a.role, email: users.find((u: any) => u.id === a.auth_user_id)?.email || "Cuenta sin correo" }));
      }
      return reply({ actor: { email: actor.email, role: actor.role }, items, sections, cards, fields, media, admins }, 200, origin);
    }
    if (request.method !== "POST") return reply({ error: "Método no permitido." }, 405, origin);
    const actor = await requireAdmin(request);
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      if (form.get("action") !== "media.upload") return reply({ error: "Acción de archivo no válida." }, 400, origin);
      const file = form.get("file");
      const alt = str(form.get("alt_text"), 300);
      if (!(file instanceof File)) return reply({ error: "Seleccioná una imagen." }, 400, origin);
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size < 1 || file.size > 10485760) {
        return reply({ error: "La imagen debe ser JPEG, PNG o WebP y no superar 10 MB." }, 400, origin);
      }
      const extension = file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
      const path = actor.id + "/" + crypto.randomUUID() + "." + extension;
      const upload = await fetch(URL + "/storage/v1/object/racam-national-media/" + path, {
        method: "POST",
        headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE, "Content-Type": file.type, "x-upsert": "false" },
        body: await file.arrayBuffer()
      });
      if (!upload.ok) return reply({ error: "No se pudo subir la imagen al almacenamiento institucional." }, 502, origin);
      const saved = await db("racam_national_media_assets", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ storage_path: path, media_type: file.type, byte_size: file.size, alt_text: alt, uploaded_by: actor.id, is_cover: false })
      });
      if (!saved.ok) {
        await fetch(URL + "/storage/v1/object/racam-national-media/" + path, { method: "DELETE", headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE } });
        return reply({ error: "No se pudo registrar la imagen; se revirtió la carga." }, 502, origin);
      }
      const media = (await saved.json())[0];
      await writeAudit(actor.id, "media_uploaded", "media_asset", media.id);
      return reply({ media: { ...media, public_url: URL + "/storage/v1/object/public/racam-national-media/" + path } }, 201, origin);
    }
    const body = await request.json();
    const action = str(body.action, 40);
    if (action === "admin.assign" || action === "admin.revoke") {
      if (actor.role !== "national_admin") return reply({ error: "Sólo el administrador nacional puede designar o revocar supervisores." }, 403, origin);
      if (action === "admin.assign") {
        const email = str(body.email, 254).toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: "Ingresá un correo válido." }, 400, origin);
        const usersResponse = await fetch(URL + "/auth/v1/admin/users?page=1&per_page=1000", { headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE } });
        if (!usersResponse.ok) return reply({ error: "No se pudo verificar la cuenta." }, 503, origin);
        let target = (await usersResponse.json()).users?.find((u: any) => String(u.email || "").toLowerCase() === email);
        if (!target) {
          const invite = await fetch(URL + "/auth/v1/invite", { method: "POST", headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE, "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
          const invited = await invite.json();
          if (!invite.ok) return reply({ error: invited.msg || invited.message || "No se pudo invitar ese correo." }, 400, origin);
          target = invited.user || invited;
        }
        if (!target?.id) return reply({ error: "No se pudo identificar la cuenta invitada." }, 502, origin);
        const saved = await db("rpc/racam_national_assign_admin", { method: "POST", body: JSON.stringify({ p_auth_user_id: target.id, p_role: "national_supervisor", p_appointed_by: actor.id }) });
        if (!saved.ok) return reply({ error: "No se pudo guardar el supervisor nacional." }, 500, origin);
        await writeAudit(actor.id, "admin_assigned", "national_admin", target.id);
        return reply({ ok: true, email }, 200, origin);
      }
      const targetId = str(body.id, 64);
      if (!uuid(targetId) || targetId === actor.id) return reply({ error: "No podés revocar tu propio acceso ni usar un identificador inválido." }, 400, origin);
      const removed = await db("rpc/racam_national_revoke_admin", { method: "POST", body: JSON.stringify({ p_auth_user_id: targetId, p_actor: actor.id }) });
      if (!removed.ok || !(await removed.json())) return reply({ error: "No se pudo revocar el supervisor." }, 404, origin);
      await writeAudit(actor.id, "admin_revoked", "national_admin", targetId);
      return reply({ ok: true }, 200, origin);
    }
    if (action === "item.save") {
      const id = body.id;
      const title = str(body.title, 200), slug = cleanSlug(body.slug || title);
      if (!title || !slug) return reply({ error: "Completá título y dirección corta." }, 400, origin);
      const saved = await saveRow("racam_national_content_items", id, {
        title, slug, body: str(body.body, 50000), status: ["draft", "published", "archived"].includes(body.status) ? body.status : "draft",
        ...(uuid(id) ? { updated_by: actor.id, updated_at: new Date().toISOString() } : { created_by: actor.id })
      });
      await writeAudit(actor.id, uuid(id) ? "content_updated" : "content_created", "content_item", saved.id);
      return reply({ item: saved }, 200, origin);
    }
    if (action === "item.delete") {
      await softHide("racam_national_content_items", body.id, "deleted", actor.id, "content_item");
      return reply({ ok: true }, 200, origin);
    }
    if (action === "section.save") {
      const title = str(body.title, 160);
      if (!title) return reply({ error: "El título de la sección es obligatorio." }, 400, origin);
      const saved = await saveRow("racam_national_content_sections", body.id, {
        title, position: Number.isInteger(body.position) ? body.position : 0,
        status: ["draft", "published", "hidden"].includes(body.status) ? body.status : "published",
        updated_at: new Date().toISOString()
      });
      await writeAudit(actor.id, "section_saved", "content_section", saved.id);
      return reply({ section: saved }, 200, origin);
    }
    if (action === "section.delete") {
      await softHide("racam_national_content_sections", body.id, "hidden", actor.id, "content_section");
      return reply({ ok: true }, 200, origin);
    }
    if (action === "card.save") {
      const title = str(body.title, 160), description = str(body.description, 5000);
      if (!title) return reply({ error: "El título de la tarjeta es obligatorio." }, 400, origin);
      const saved = await saveRow("racam_national_content_cards", body.id, {
        title, description, section_id: uuid(body.section_id) ? body.section_id : null,
        target_url: /^https?:\/\//i.test(str(body.target_url, 2000)) ? str(body.target_url, 2000) : null,
        media_asset_id: uuid(body.media_asset_id) ? body.media_asset_id : null,
        position: Number.isInteger(body.position) ? body.position : 0,
        status: ["draft", "published", "hidden"].includes(body.status) ? body.status : "published",
        updated_at: new Date().toISOString()
      });
      await writeAudit(actor.id, "card_saved", "content_card", saved.id);
      return reply({ card: saved }, 200, origin);
    }
    if (action === "card.delete") {
      await softHide("racam_national_content_cards", body.id, "hidden", actor.id, "content_card");
      return reply({ ok: true }, 200, origin);
    }
    if (action === "field.save") {
      const key = str(body.field_key, 64), label = str(body.label, 160), type = str(body.field_type, 24);
      if (!/^[a-z][a-z0-9_]{0,63}$/.test(key) || !label || !allowedTypes.has(type) || (Boolean(body.content_item_id) === Boolean(body.content_card_id))) {
        return reply({ error: "El campo debe tener clave, etiqueta, tipo y pertenecer a una publicación o tarjeta." }, 400, origin);
      }
      const saved = await saveRow("racam_national_content_fields", body.id, {
        content_item_id: uuid(body.content_item_id) ? body.content_item_id : null,
        content_card_id: uuid(body.content_card_id) ? body.content_card_id : null,
        field_key: key, label, field_type: type, value: body.value ?? null,
        options: Array.isArray(body.options) ? body.options.slice(0, 100) : [],
        position: Number.isInteger(body.position) ? body.position : 0,
        updated_at: new Date().toISOString()
      });
      await writeAudit(actor.id, "field_saved", "content_field", saved.id);
      return reply({ field: saved }, 200, origin);
    }
    if (action === "field.delete") {
      if (!uuid(body.id)) return reply({ error: "Identificador de campo no válido." }, 400, origin);
      const removed = await db("racam_national_content_fields?id=eq." + encodeURIComponent(body.id), { method: "DELETE", headers: { Prefer: "return=minimal" } });
      if (!removed.ok) throw new Error("No se pudo eliminar el campo.");
      await writeAudit(actor.id, "field_deleted", "content_field", body.id);
      return reply({ ok: true }, 200, origin);
    }
    if (action === "media.set_cover") {
      if (!uuid(body.id)) return reply({ error: "Imagen no válida." }, 400, origin);
      const selected = await db("rpc/racam_national_set_cover", { method: "POST", body: JSON.stringify({ p_media_id: body.id, p_actor: actor.id }) });
      if (!selected.ok) throw new Error("No se pudo cambiar la portada. Verificá que la imagen exista y tu permiso siga activo.");
      return reply({ ok: true }, 200, origin);
    }
    return reply({ error: "Acción no reconocida." }, 400, origin);
  } catch (error) {
    if (error instanceof Response) {
      let payload: unknown = { error: "No autorizado." };
      try { payload = await error.json(); } catch { /* keep generic response */ }
      return reply(payload, error.status, origin);
    }
    return reply({ error: error instanceof Error ? error.message : "No se pudo completar la operación." }, 500, origin);
  }
});
