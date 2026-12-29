import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const html = readFileSync(new URL("../directorio.html", import.meta.url), "utf8");
const checks = [
  ["Documento HTML en español", /<html lang="es">/i.test(html)],
  ["Buscador de código postal/localidad", /id="q"/.test(html)],
  ["Botón de búsqueda", /id="searchButton"/.test(html)],
  ["Selector de provincias", /id="province"/.test(html)],
  ["Selector de localidades", /id="locality"/.test(html)],
  ["Contenedor de resultados", /id="results"/.test(html)],
  ["Contador del directorio", /id="count"/.test(html)],
  ["Carga desde la Edge Function directory", /functions\/v1\/directory/.test(html)],
  ["Validación de respuesta del directorio", /Array\.isArray\(payload\.localities\)/.test(html)],
  ["Filtro de localidades por provincia", /function updateLocalityOptions\(/.test(html)],
  ["Selector de localidades disponible sin elegir provincia", /\$\("locality"\)\.disabled=false/.test(html) && !/disabled=!province/.test(html)],
  ["Búsqueda insensible a acentos", /normalize\("NFD"\)/.test(html)],
  ["Búsqueda por todos los términos", /terms\.every\(/.test(html)],
  ["Entrada a comunidades mediante app_url", /public_fields\?\.app_url/.test(html)],
  ["Búsqueda activada por botón y Enter", /addEventListener\("click",runSearch\)/.test(html) && /event\.key==="Enter"/.test(html)],
  ["Actualización al cambiar provincia/localidad", /addEventListener\("change",\(\)=>\{updateLocalityOptions\(\);render\(true\);\}\)/.test(html) && /addEventListener\("change",render\)/.test(html)],
];

let failed = 0;
for (const [name, passed] of checks) {
  process.stdout.write(`${passed ? "PASS" : "FAIL"}  ${name}\n`);
  if (!passed) failed++;
}
assert.equal(failed, 0, `${failed} comprobación(es) fallaron`);
process.stdout.write(`\\nOK: ${checks.length} comprobaciones estáticas superadas.\\n`);
