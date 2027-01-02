import { cp, mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(appRoot, '..', '..');
const sourceRoot = repoRoot;
const outputRoot = path.join(appRoot, 'www');

const files = [
  "index.html",
  "admin.html",
  "alerta-gps-mapa.html",
  "guia-servicios.html",
  "legal.html",
  "manifest.webmanifest",
  "assets/bandera-argentina.svg",
  "assets/racam-app-icon.svg",
  "assets/racam-cover-original.png",
  "assets/racam-logo.jpg",
  "assets/racam-logo.png"
];

await rm(outputRoot, { recursive: true, force: true });
await mkdir(outputRoot, { recursive: true });

for (const relativePath of files) {
  const source = path.join(sourceRoot, relativePath);
  const destination = path.join(outputRoot, relativePath);
  const info = await stat(source).catch(() => null);
  if (!info?.isFile()) {
    throw new Error(`Falta un archivo requerido para RACAM 4137: ${relativePath}`);
  }
  await mkdir(path.dirname(destination), { recursive: true });
  await cp(source, destination);
}

const htmlFiles = files.filter(file => file.endsWith('.html'));
const missing = new Set();
for (const htmlFile of htmlFiles) {
  const html = await (await import('node:fs/promises')).readFile(path.join(outputRoot, htmlFile), 'utf8');
  const refs = [...html.matchAll(/(?:src|href|action)\s*=\s*["']([^"']+)["']/gi)].map(match => match[1]);
  for (const raw of refs) {
    if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(raw)) {
      if (!raw.startsWith('/')) continue;
    }
    const clean = raw.split(/[?#]/, 1)[0] || '/';
    const relative = clean.replace(/^\/+/, '') || 'index.html';
    const target = path.resolve(outputRoot, relative);
    if (!target.startsWith(outputRoot + path.sep) && target !== path.join(outputRoot, 'index.html')) {
      missing.add(`${htmlFile}: referencia fuera del paquete ${raw}`);
      continue;
    }
    const exists = await stat(target).then(() => true).catch(() => false);
    if (!exists) missing.add(`${htmlFile}: falta ${raw}`);
  }
}
if (missing.size) {
  console.error([...missing].join('\n'));
  throw new Error('La verificación de rutas locales falló; no se considera listo el paquete web.');
}

console.log(`Paquete web preparado: RACAM 4137 · ${files.length} archivos · rutas locales verificadas.`);
