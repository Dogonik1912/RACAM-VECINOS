import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const html = readFileSync(new URL("../racam-argentina/index.html", import.meta.url), "utf8");
const portal = readFileSync(new URL("../racam-argentina/index.html", import.meta.url), "utf8");
const legacyRedirect = readFileSync(new URL("../directorio.html", import.meta.url), "utf8");
const nationalFlag = readFileSync(new URL("../racam-argentina/assets/bandera-argentina.svg", import.meta.url), "utf8");
const communityFlag = readFileSync(new URL("../assets/bandera-argentina.svg", import.meta.url), "utf8");
const communityHome = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const directoryFunction = readFileSync(new URL("../supabase/functions/directory/index.ts", import.meta.url), "utf8");
const accessFunction = readFileSync(new URL("../supabase/functions/access/index.ts", import.meta.url), "utf8");
const accessRateLimitMigration = readFileSync(new URL("../supabase/migrations/20261229160000_atomic_access_rate_limit.sql", import.meta.url), "utf8");
const communityAdmin = readFileSync(new URL("../admin.html", import.meta.url), "utf8");
const nationalAdmin = readFileSync(new URL("../racam-argentina/admin.html", import.meta.url), "utf8");
const communityManifest = readFileSync(new URL("../manifest.webmanifest", import.meta.url), "utf8");
const nationalManifest = readFileSync(new URL("../racam-argentina/manifest.webmanifest", import.meta.url), "utf8");
const communityIcon = readFileSync(new URL("../assets/racam-app-icon.svg", import.meta.url), "utf8");
const nationalIcon = readFileSync(new URL("../racam-argentina/assets/racam-app-icon.svg", import.meta.url), "utf8");
const legacyDirectoryAdmin = readFileSync(new URL("../directorio-admin.html", import.meta.url), "utf8");
const checks = [
  ["La función directory extrae correctamente el token Bearer", /replace\(\/\^Bearer\\s\+/i.test(directoryFunction) && !/replace\(\/\^Bearer\\\\s\+/i.test(directoryFunction)],
  ["La consulta lookup no devuelve datos de registro", /return reply\(\{\s*registered:\s*false\s*\},\s*200,\s*origin\)/.test(accessFunction) && !accessFunction.slice(accessFunction.indexOf('if (body.action === "lookup")'),accessFunction.indexOf('if (body.action === "request")')).includes("neighbor_registrations")],
  ["Las solicitudes de acceso tienen límite por IP y correo", /accessRateLimited\(ip,\s*email\)/.test(accessFunction) && accessFunction.includes("access:ip:") && accessFunction.includes("access:email:")],
  ["El límite de acceso usa una función SQL transaccional", accessFunction.includes("/rpc/racam_check_access_rate_limit") && accessRateLimitMigration.includes("pg_advisory_xact_lock")],
  ["La función SQL limita permisos y fija search_path", accessRateLimitMigration.includes("security definer") && accessRateLimitMigration.includes("set search_path = ''") && accessRateLimitMigration.includes("from anon, authenticated") && accessRateLimitMigration.includes("to service_role")],
  ["La respuesta de solicitud no distingue registros aprobados", (()=>{const request=accessFunction.slice(accessFunction.indexOf('if (body.action === "request")'),accessFunction.indexOf('if (body.action === "check")'));return /if\s*\(record\)\s*\{/.test(request) && /return reply\(\{\s*ok:\s*true\s*\},\s*200,\s*origin\)/.test(request) && !/if\s*\(!record\)/.test(request);})()],
  ["Los errores de enlace mágico no exponen el estado del registro", readFileSync(new URL("../index.html", import.meta.url), "utf8").includes("No se pudo procesar la solicitud. Si tu registro está aprobado")],
  ["Documento HTML en español", /<html lang="es">/i.test(html)],
  ["El acceso desde Tafí conduce al dominio nacional", /href="https:\/\/racam-argentina\.vercel\.app\/"[^>]*>DIRECTORIO NACIONAL RACAM<\/a>/.test(communityHome) && /location\.replace\("https:\/\/racam-argentina\.vercel\.app\/"\)/.test(legacyRedirect)],
  ["Buscador de código postal/localidad", /id="q"/.test(html)],
  ["Botón de búsqueda", /id="searchButton"/.test(html)],
  ["Selector de provincias", /id="province"/.test(html)],
  ["Selector de localidades", /id="locality"/.test(html)],
  ["Contenedor de resultados", /id="results"/.test(html)],
  ["Contador del directorio", /id="count"/.test(html)],
  ["El portal nacional carga desde la Edge Function national-directory", /functions\/v1\/national-directory/.test(portal) && /rmttldhnccirmvxgbmzw\.supabase\.co/.test(portal)],
  ["Validación de respuesta del directorio", /Array\.isArray\(payload\.localities\)/.test(html)],
  ["Filtro de localidades por provincia", /function updateLocalityOptions\(/.test(html)],
  ["Selector de localidades disponible sin elegir provincia", /\$\("locality"\)\.disabled=false/.test(html) && !/disabled=!province/.test(html)],
  ["Búsqueda insensible a acentos", /normalize\("NFD"\)/.test(html)],
  ["Búsqueda por todos los términos", /terms\.every\(/.test(html)],
  ["Entrada a comunidades mediante app_url", /public_fields\?\.app_url/.test(html)],
  ["Búsqueda activada por botón y Enter", /addEventListener\("click",runSearch\)/.test(html) && /event\.key==="Enter"/.test(html)],
  ["Actualización al cambiar provincia/localidad", /addEventListener\("change",\(\)=>\{updateLocalityOptions\(\);render\(true\);\}\)/.test(html) && /addEventListener\("change",render\)/.test(html)],
  ["La portada desplegable de RACAM Argentina es el portal nacional", /<h1>RACAM ARGENTINA<\/h1>/.test(portal) && /DIRECTORIO NACIONAL DE COMUNIDADES/.test(portal)],
  ["La portada nacional no contiene la portada ni identidad local de Tafí", !/RACAM VECINOS \| Argentina Reporta|Portada oficial RACAM Vecinos Tafí del Valle/.test(portal)],
  ["El portal nacional usa su proyecto Supabase independiente y su función nacional", /rmttldhnccirmvxgbmzw\.supabase\.co/.test(portal) && /functions\/v1\/national-directory/.test(portal) && !/xmkztxreosmcaffrikfd\.supabase\.co/.test(portal) && /public_fields\?\.app_url/.test(portal)],

  ["Los accesos activos se muestran con el botón Ingresar", /Ingresar ↗/.test(portal) && /community-entry-link/.test(portal)],
  ["Los enlaces solo se habilitan para comunidades activas con app_url", /community\.status===\"active\"&&communityUrl\(community\)/.test(portal)],
  ["La búsqueda de CP exacto prioriza la comunidad activa correspondiente", /const exactPostalCode=query\.replace\(\/\\s\/g,\"\"\)/.test(portal) && /exactCommunityRows/.test(portal)],

  ["El selector incluye localidades sin comunidad creada", /\.filter\(locality=>!province\|\|locality\.province_name===province\)/.test(portal)],
  ["Las localidades sin códigos ni comunidad no se descartan", !/if\(!codes\.length&&!communities\.length\)continue/.test(portal)],
  ["Las localidades sin comunidad muestran Próximamente", /Próximamente · Esta localidad todavía no tiene una comunidad RACAM creada/.test(portal)],
  ["Los registros sin código postal indican pendiente de registro", /Código postal pendiente de registro/.test(portal)],
  ["La bandera institucional se sirve como SVG local y queda fija a la izquierda", portal.includes('class="argentina-ribbon" aria-label="Bandera argentina institucional fija a la izquierda"') && portal.includes("position:fixed") && portal.includes('src="/assets/bandera-argentina.svg?v=20261230-vertical"') && !portal.includes("upload.wikimedia.org")],
  ["La bandera institucional usa tres franjas verticales y el Sol de Mayo vectorial", nationalFlag.includes('viewBox="0 0 76 1000"') && nationalFlag.includes("M25.333 0h25.334v1000H25.333z") && nationalFlag.includes('id="ar-h"') && nationalFlag.includes('id="ar-a"') && nationalFlag.split("<svg").length===3 && nationalFlag.split("</svg>").length===3 && !nationalFlag.includes("upload.wikimedia.org")],
  ["Tafí y RACAM Argentina usan exactamente el mismo archivo local de bandera", communityFlag === nationalFlag && communityHome.includes('src="/assets/bandera-argentina.svg?v=20261230-vertical"') && !communityHome.includes("upload.wikimedia.org")],
  ["El logo institucional nuevo existe dentro del root de despliegue nacional", /src="\/assets\/racam-logo\.jpg"/.test(portal)],
  ["Ambos manifiestos usan el nuevo icono SVG RACAM", /racam-app-icon\.svg/.test(communityManifest) && /racam-app-icon\.svg/.test(nationalManifest)],
  ["Los dos iconos contienen exactamente el mismo logotipo nuevo", communityIcon === nationalIcon && communityIcon.includes("data:image/jpeg;base64,")],
  ["El portal nacional ofrece acceso visible a Administradores", /href="\/admin\.html"/.test(portal) && /Administración/.test(portal)],
  ["El panel usa el encabezado institucional Administración Nacional", nationalAdmin.includes("<h1>Administración Nacional</h1>") && nationalAdmin.includes("<title>Administración Nacional | RACAM Argentina</title>")],
  ["El acceso nacional usa enlace seguro sin contraseña y no crea cuentas", /id="email" type="email"[^>]*required/.test(nationalAdmin) && /signInWithOtp/.test(nationalAdmin) && /shouldCreateUser:false/.test(nationalAdmin) && !/signInWithPassword/.test(nationalAdmin)],
  ["El formulario nacional permite enviar inicio de sesión con Enter", /id="loginForm"/.test(nationalAdmin) && /loginForm"\)\.addEventListener\("submit"/.test(nationalAdmin)],
  ["El panel comunitario conserva acceso por enlace mágico y correo obligatorio", /signInWithOtp/.test(communityAdmin) && /id="email" type="email"[^>]*required/.test(communityAdmin)],
  ["El panel comunitario no enlaza al administrador del directorio nacional", !/directorio-admin\.html/.test(communityAdmin) && /exclusivamente desde RACAM Argentina/.test(communityAdmin)],
  ["El administrador heredado no consulta Supabase comunitario", !/xmkztxreosmcaffrikfd\.supabase\.co|functions\/v1\/directory/.test(legacyDirectoryAdmin) && /fue deshabilitado/.test(legacyDirectoryAdmin)],
  ["El panel nacional sólo admite administradores designados y valida roles en backend", /administradora ya designada/.test(nationalAdmin) && !/signUp\(/.test(nationalAdmin) && /racam_national_admins/.test(readFileSync(new URL("../supabase/functions/national-cms/index.ts", import.meta.url), "utf8"))],
  ["Contrato explícito de separación entre portal y comunidades", /puerta nacional de entrada/.test(portal) && /nunca la portada de una comunidad local/.test(portal)],
  ["El enlace administrativo no crea cuentas nuevas", /shouldCreateUser:false/.test(communityAdmin)],
  ["El panel administrativo comprueba sesión antes de mostrar el acceso", /id="authLoading"/.test(communityAdmin) && /api\.auth\.getSession\(\)/.test(communityAdmin)],
  ["Los administradores activos entran al panel sin pasar por la portada", /location\.replace\("\/admin\.html"\)/.test(communityHome)],
  ["La restauración de sesión no se saltea con el parámetro portada", /authClient\.auth\.getSession\(\)/.test(communityHome) && /if\(data\.session\) await routeSession\(data\.session\)/.test(communityHome) && !/routeParams\.get\("portada"\)/.test(communityHome)],
  ["La vista vecinal conserva acceso de retorno al panel para administradores", /getElementById\("adminAccess"\)\.hidden=false/.test(communityHome)],
  ["El botón Completar formulario abre el registro real", /openRegistrationFlow/.test(communityHome) && /landingRegister.*openRegistrationFlow/.test(communityHome)],
  ["Las solicitudes pendientes y rechazadas se muestran sin habilitar formularios", /status:data\.status\|\|"pending"/.test(communityHome) && /hideMainPanels\("existingRegistrationPanel"\)/.test(communityHome)],
  ["El estado de registro sólo se consulta tras autenticar el correo", /if\(data\.registered\)/.test(communityHome) && /action:"check"/.test(communityHome)],
  ["La consulta pública lookup no revela existencia ni estado", /return reply\(\{\s*registered:\s*false\s*\},\s*200,\s*origin\)/.test(accessFunction) && !accessFunction.includes("status:rows[0].status")],
  ["El acceso por enlace contempla solicitudes pendientes y administradores invitados", /if\s*\(record\)/.test(accessFunction) && /isCommunityAdmin\(user\.id\)/.test(accessFunction) && /status: record\.status/.test(accessFunction)],
  ["El portal nacional no incorpora formularios de registro vecinal", !/Registro de colaborador|Registro de vecinos|id="partnerForm"|id="neighborForm"/.test(readFileSync(new URL("../racam-argentina/index.html", import.meta.url), "utf8"))],
  ["El panel nacional restaura sesiones y no ofrece alta libre", /authClient\.auth\.getSession\(\)/.test(nationalAdmin) && !/signUp\(|shouldCreateUser:true/.test(nationalAdmin)],
];

let failed = 0;
for (const [name, passed] of checks) {
  process.stdout.write(`${passed ? "PASS" : "FAIL"}  ${name}\n`);
  if (!passed) failed++;
}
assert.equal(failed, 0, `${failed} comprobación(es) fallaron`);
process.stdout.write(`\nOK: ${checks.length} comprobaciones estáticas superadas.\n`);
