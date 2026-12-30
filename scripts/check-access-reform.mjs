import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const tafi = read("../index.html");
const tafiAdmin = read("../admin.html");
const nationalAdmin = read("../racam-argentina/admin.html");
const uniqueness = read("../supabase/migrations/20261230045835_enforce_unique_registration_identifiers.sql");
const communityFunctions = ["admin", "notices", "gestiones"].map(name => read("../supabase/functions/" + name + "/index.ts"));
const nationalFunctions = ["national-cms", "national-directory"].map(name => read("../supabase/functions/" + name + "/index.ts"));

const checks = [
  ["La portada de Tafí no contiene el rótulo superpuesto APP INSTALADA", !/APP INSTALADA|installInstalledBadge|racam-installed/.test(tafi)],
  ["La PWA oculta el acceso de instalación solo cuando está instalada", /display-mode:\s*standalone/.test(tafi) && /appinstalled/.test(tafi)],
  ["Tafí conserva sesiones de Supabase", /persistSession:\s*true/.test(tafi) && /auth\.getSession\(\)/.test(tafi) && /auth\.onAuthStateChange/.test(tafi)],
  ["El acceso administrativo local es por enlace seguro y no crea cuentas", /signInWithOtp/.test(tafiAdmin) && /shouldCreateUser:\s*false/.test(tafiAdmin) && !/signInWithPassword/.test(tafiAdmin)],
  ["El panel local restaura la sesión y permite reintentar sin volver a registrarse", /async function showSession/.test(tafiAdmin) && /retrySession/.test(tafiAdmin)],
  ["El acceso nacional es passwordless para cuentas ya designadas", /signInWithOtp/.test(nationalAdmin) && /shouldCreateUser:\s*false/.test(nationalAdmin) && !/signInWithPassword/.test(nationalAdmin)],
  ["El panel nacional restaura la sesión y no muestra el login antes de comprobarla", /async function restoreSession/.test(nationalAdmin) && /sessionLoading/.test(nationalAdmin)],
  ["La base de datos impide duplicados por email, DNI y CUIT incluso con formatos distintos", ["neighbor_registrations_email_ci_uidx","neighbor_registrations_dni_normalized_uidx","partner_registrations_email_ci_uidx","partner_registrations_cuit_normalized_uidx"].every(name => uniqueness.includes(name))],
  ["Administración, avisos y gestiones aceptan dominios Vercel del proyecto RACAM y rechazan otros orígenes", communityFunctions.every(source => /allowedOrigin/.test(source) && /racam-vecinos-\[a-z0-9-\]\+-elgallegodogonik5-4647\\\.vercel\\\.app/.test(source) && /if\s*\(!allowedOrigin\(/.test(source))],
  ["Directorio y CMS nacionales aceptan dominios Vercel del proyecto RACAM Argentina", nationalFunctions.every(source => /allowedOrigin/.test(source) && /racam-argentina-\[a-z0-9-\]\+-elgallegodogonik5-4647\\\.vercel\\\.app/.test(source) && /if\s*\(!allowedOrigin\(/.test(source))]
];
for (const [name, ok] of checks) {
  process.stdout.write(`${ok ? "PASS" : "FAIL"}  ${name}\n`);
  assert.ok(ok, name);
}
process.stdout.write(`\nOK: ${checks.length} controles de reforma de acceso superados.\n`);
