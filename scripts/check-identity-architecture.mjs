import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const national = readFileSync(new URL("../supabase/templates/national/001_schema.sql", import.meta.url), "utf8");
const community = readFileSync(new URL("../supabase/templates/community/001_schema.sql", import.meta.url), "utf8");
const nationalCms = readFileSync(new URL("../supabase/templates/national/002_content_management.sql", import.meta.url), "utf8");
const communityCms = readFileSync(new URL("../supabase/templates/community/002_content_management.sql", import.meta.url), "utf8");
const nationalApi = readFileSync(new URL("../supabase/templates/national/003_cms_api_views.sql", import.meta.url), "utf8");
const communityApi = readFileSync(new URL("../supabase/templates/community/003_cms_api_views.sql", import.meta.url), "utf8");
const nationalCover = readFileSync(new URL("../supabase/templates/national/004_atomic_cover_selection.sql", import.meta.url), "utf8");
const communityCover = readFileSync(new URL("../supabase/templates/community/004_atomic_cover_selection.sql", import.meta.url), "utf8");
const contract = JSON.parse(readFileSync(new URL("../supabase/contracts/identity-assertion.v1.json", import.meta.url), "utf8"));

const checks = [
  ["Plantilla nacional separada del directorio de migraciones activas", !national.includes("public.") && !national.includes("neighbor_registrations")],
  ["Identidad nacional vinculada a Auth y correo verificado", /auth\.users/.test(national) && /email_verified_at timestamptz not null/.test(national)],
  ["Código nacional almacenado como hash SHA-256 hexadecimal", /code_hash text not null unique check \(code_hash ~ '\^\[a-f0-9\]\{64\}\$'\)/.test(national)],
  ["Un solo código activo por identidad", /where revoked_at is null/.test(national)],
  ["Directorio nacional solo guarda metadatos técnicos comunitarios", /project_ref text unique/.test(national) && !/answers|dni|phone|address|full_name/.test(national)],
  ["RLS habilitado en todas las tablas nacionales", (national.match(/enable row level security/g) || []).length === 4],
  ["Acceso directo de anon y authenticated revocado en el esquema nacional", /revoke all on all tables in schema racam_national from public, anon, authenticated/.test(national)],
  ["La plantilla comunitaria usa un esquema y proyecto local", /create schema if not exists racam_community/.test(community) && !/national_identities|racam_national/.test(community)],
  ["La solicitud comunitaria guarda respuestas y consentimientos localmente", /answers jsonb not null/.test(community) && /terms_version text not null/.test(community) && /privacy_version text not null/.test(community)],
  ["Los estados de solicitud cubren pendiente, aprobado, rechazado y suspendido", /pending','approved','rejected','suspended','withdrawn/.test(community)],
  ["Los roles locales no incluyen rol nacional", /member','editor','community_admin/.test(community) && !/national_admin/.test(community)],
  ["CMS comunitario incluye contenidos, secciones, tarjetas y medios", ["content_items","content_sections","content_cards","media_assets"].every(name => community.includes(name))],
  ["Portada comunitaria tiene un único medio marcado como portada", /media_assets_one_cover/.test(community)],
  ["RLS y denegación directa aplicados a las diez tablas comunitarias", /foreach t in array/.test(community) && ["identity_links","form_definitions","form_fields","membership_requests","membership_roles","content_items","content_sections","content_cards","media_assets","audit_log"].every(name => community.includes("'" + name + "'")) && /enable row level security/.test(community) && /revoke all on racam_community\.%I from public, anon, authenticated/.test(community)],
  ["Los registros de auditoría nacional y comunitaria son de solo inserción", /revoke update, delete on racam_national\.audit_log from service_role/.test(national) && /revoke update, delete on racam_community\.audit_log from service_role/.test(community)],
  ["CMS nacional incluye administración, publicaciones, secciones, tarjetas, campos y medios", ["admins","content_items","content_sections","content_cards","content_fields","media_assets"].every(name => nationalCms.includes("racam_national." + name))],
  ["CMS nacional restringe roles a administración y edición nacionales", /national_admin','national_editor/.test(nationalCms)],
  ["CMS nacional protege las tablas con RLS y acceso exclusivo de servicio", (nationalCms.match(/enable row level security/g) || []).length === 6 && /revoke all on all tables in schema racam_national from public, anon, authenticated/.test(nationalCms) && /to service_role/.test(nationalCms)],
  ["CMS nacional limita medios a imágenes admitidas de hasta 10 MB", /10485760/.test(nationalCms) && /image\/jpeg/.test(nationalCms) && /image\/png/.test(nationalCms) && /image\/webp/.test(nationalCms)],
  ["CMS comunitario agrega campos dinámicos vinculados a un único contenido o tarjeta", /create table racam_community\.content_fields/.test(communityCms) && /content_item_id is not null/.test(communityCms) && /content_card_id is not null/.test(communityCms)],
  ["CMS comunitario mantiene campos y medios dentro del proyecto local", /racam_community\.content_fields/.test(communityCms) && /racam-community-media/.test(communityCms) && !/racam_national/.test(communityCms)],
  ["CMS nacional expone vistas API de solo servicio y con security_invoker", ["racam_national_admins","racam_national_content_items","racam_national_content_sections","racam_national_content_cards","racam_national_content_fields","racam_national_media_assets"].every(name => nationalApi.includes(name)) && /security_invoker = true/.test(nationalApi) && /from public, anon, authenticated/.test(nationalApi)],
  ["CMS comunitario expone vistas API aisladas y de solo servicio", ["racam_community_admin_roles","racam_community_content_items","racam_community_content_sections","racam_community_content_cards","racam_community_content_fields","racam_community_media_assets"].every(name => communityApi.includes(name)) && /security_invoker = true/.test(communityApi) && /from public, anon, authenticated/.test(communityApi) && !/racam_national/.test(communityApi)],
  ["La identidad institucional protegida no forma parte de los campos editables del CMS", !/institutional_logo|institutional_flag|institutional_title|site_identity/.test(nationalCms + communityCms)],
  ["Selección de portada nacional es atómica y exige rol nacional activo", /pg_advisory_xact_lock/.test(nationalCover) && /national_admin.*national_editor/.test(nationalCover) && /racam_national\.audit_log/.test(nationalCover)],
  ["Selección de portada comunitaria es atómica y exige rol local activo", /pg_advisory_xact_lock/.test(communityCover) && /community_admin.*editor/.test(communityCover) && /racam_community\.audit_log/.test(communityCover)],
  ["Aserción firmada ES256, audienciada, breve y de un solo uso", contract.assertion.algorithm === "ES256" && contract.assertion.singleUse && contract.assertion.maximumLifetimeSeconds <= 120 && contract.assertion.requiredClaims.includes("aud") && contract.assertion.requiredClaims.includes("jti")],
  ["Aserción excluye datos personales y respuestas comunitarias", contract.prohibitedClaims.includes("dni") && contract.prohibitedClaims.includes("community_form_answers") && contract.prohibitedClaims.includes("email")],
  ["Aserción no concede membresía ni rol", contract.rules.some(rule => rule.includes("approval grants permissions only in that community project"))],
];
for (const [name, ok] of checks) {
  process.stdout.write(`${ok ? "PASS" : "FAIL"}  ${name}\n`);
  assert.ok(ok, name);
}
process.stdout.write(`\nOK: ${checks.length} controles de arquitectura superados.\n`);
