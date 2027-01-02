# Parche propuesto — privacidad de ALERTA GPS

Fecha: 2027-01-02  
Estado: propuesta revisada, **no aplicada**.  
Destino futuro: rama de corrección separada para los archivos web/Edge Function; nunca incorporar este parche al PR Android #4.

## Objetivo

Cerrar la exposición pública de descripciones y fotografías de reportes. Mantener el mapa nacional con sus campos minimizados y conservar la revisión de expedientes exclusivamente en el panel administrativo autenticado. Preparar además las imágenes en el dispositivo mediante decodificación y re-encodificación para eliminar metadatos EXIF antes de transmitirlas.

## 1. Retirar el endpoint público de medios

Fuente desplegada recuperada: `national-alert-public-media`, versión 8, activa, `verify_jwt=false`. Fuente Git: `supabase/functions/national-alert-public-media/index.ts`.

La implementación actual:
- consulta el ID en `alert_gps_map_incidents`;
- correlaciona fecha/categoría con el expediente privado;
- lee descripción y rutas de adjuntos;
- crea enlaces firmados de una hora;
- responde sin exigir sesión de usuario.

**Reemplazo propuesto completo** para `supabase/functions/national-alert-public-media/index.ts`:

```ts
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const ALLOWED_ORIGINS = new Set([
  "https://racam-argentina.vercel.app",
]);

const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin":
    origin && ALLOWED_ORIGINS.has(origin) ? origin : "null",
  "Access-Control-Allow-Headers": "apikey,content-type",
  "Access-Control-Allow-Methods": "GET,OPTIONS",
  "Vary": "Origin",
});

const reply = (status: number, body: unknown, origin: string | null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors(origin),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });

Deno.serve((req: Request) => {
  const origin = req.headers.get("origin");

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors(origin) });
  }
  if (req.method !== "GET") {
    return reply(405, { error: "method_not_allowed" }, origin);
  }
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return reply(403, { error: "origin_not_allowed" }, origin);
  }

  // Endpoint retirado: no consultar la base, no correlacionar expedientes,
  // no generar URLs firmadas y no devolver datos de reportes.
  return reply(410, { error: "public_media_retired" }, origin);
});
```

La lista de orígenes deberá alinearse con los dominios web definitivos aprobados antes de cualquier despliegue. No añadir wildcard ni previews arbitrarios. Responder 410 es una barrera de compatibilidad temporal; tras comprobar que no quedan consumidores, se podrá eliminar la función.

## 2. Quitar el consumo de medios del mapa público

Archivo fuente: `racam-argentina/alerta-gps.html`.

Cambios exactos:
1. Eliminar las reglas CSS `.popup-description`, `.popup-photos`, `.popup-photos a`, `.popup-photos img` y `.popup-photo-status`.
2. En `render()`, eliminar del HTML del popup el fragmento:
   `'<div class="popup-photo-status">Buscando fotografías adjuntas…</div>'`.
3. Eliminar la línea:
   `marker.on("popupopen",()=>loadIncidentPhotos(x,marker));`
4. Eliminar completa la función `loadIncidentPhotos(incident,marker)`.
5. Cambiar el texto de privacidad por:
   `Al tocar un punto se muestra únicamente información pública minimizada: categoría, comunidad, código postal y fecha de recepción. El mapa no publica descripciones libres, identidad del denunciante ni fotografías adjuntas.`

No cambiar la consulta de la tabla pública ni la representación de los marcadores. Así el mapa sigue mostrando solo los campos públicos existentes: ID técnico para el marcador, comunidad, CP, categoría, coordenadas generalizadas y fecha. El ID no se debe mostrar como texto.

## 3. Eliminar metadatos de imágenes antes del envío

Archivo fuente comunitario: `index.html`, formulario ALERTA GPS, actualmente valida los MIME y adjunta los archivos originales en el bloque próximo a las líneas 425–429.

Añadir esta función dentro del mismo IIFE del formulario, antes del listener `gpsSubmit`:

```js
async function sanitizeGpsImage(source) {
  const allowed = ["image/jpeg", "image/png", "image/webp"];
  if (!allowed.includes(source.type)) {
    throw new Error("La fotografía debe ser JPEG, PNG o WebP.");
  }
  if (source.size < 1 || source.size > 2 * 1024 * 1024) {
    throw new Error("Cada foto debe pesar como máximo 2 MB.");
  }
  if (typeof createImageBitmap !== "function") {
    throw new Error("Este dispositivo no permite preparar la foto de forma segura. Actualizá el navegador e intentá nuevamente.");
  }

  // Decodificar el contenido real; no confiar solamente en la extensión/MIME.
  const bitmap = await createImageBitmap(source, { imageOrientation: "from-image" });
  try {
    const maxSide = 2048;
    const pixels = bitmap.width * bitmap.height;
    if (!bitmap.width || !bitmap.height || pixels > 12_000_000) {
      throw new Error("La fotografía tiene dimensiones no admitidas.");
    }

    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));

    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("No se pudo preparar la fotografía.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    // La exportación desde canvas crea un archivo nuevo sin EXIF/IPTC/XMP.
    // WebP está admitido por el emisor y por el receptor nacional.
    let blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.86)
    );
    if (!blob) throw new Error("No se pudo codificar la fotografía.");

    if (blob.size > 2 * 1024 * 1024) {
      blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/webp", 0.70)
      );
    }
    if (!blob || blob.size > 2 * 1024 * 1024) {
      throw new Error("La foto preparada supera 2 MB. Elegí una imagen más pequeña.");
    }

    const name = (source.name || "reporte").replace(/\.[^.]+$/, "");
    return new File([blob], name + ".webp", {
      type: "image/webp",
      lastModified: Date.now(),
    });
  } finally {
    bitmap.close();
  }
}
```

Sustituir el bloque de validación y adjunto original por:

```js
const selectedFiles = [
  ...($gps("gpsCamera").files || []),
  ...($gps("gpsPhotos").files || []),
];
if (selectedFiles.length > 3) {
  throw new Error("Podés adjuntar hasta 3 fotografías.");
}
const files = [];
for (const source of selectedFiles) {
  files.push(await sanitizeGpsImage(source));
}
```

Conservar el posterior `files.forEach((f,i)=>form.append("photo"+i,f,f.name))`. El emisor calculará sus hashes sobre los bytes ya saneados; hay que comprobarlo con su código de versión desplegada antes de aceptar el parche.

**Limitaciones:** la orientación se aplica durante la decodificación cuando el navegador soporta `imageOrientation: "from-image"`; canvas descarta los metadatos del archivo exportado. Si el dispositivo no soporta la decodificación, el envío falla cerrado y no transmite el original. Esto no reemplaza la validación del contenido en el servidor.

## 4. Validación de imágenes también en el receptor

El receptor nacional actual valida el MIME declarado, el tamaño y el SHA-256, pero sube los bytes originales sin decodificarlos ni re-encodificarlos. El emisor comunitario también debe revisarse porque calcula la aserción y los hashes.

Antes de producción, implementar en un entorno de prueba sin datos reales:
- decodificación real del formato en el servidor;
- límites de dimensiones y píxeles para evitar imágenes de descompresión excesiva;
- re-encodificación a formato raster permitido, descartando EXIF, GPS, IPTC, XMP y perfiles/metadatos no necesarios;
- hash y tamaño recalculados sobre el archivo saneado;
- almacenamiento solo del archivo saneado; no conservar ni publicar el original;
- rechazar SVG, archivos malformados, MIME/contenido discordantes y formatos no admitidos.

No se eligió ni agregó una dependencia de decodificación al runtime de producción: primero hay que verificar compatibilidad con Deno Edge Runtime y límites de memoria/CPU gratuitos. No afirmar eliminación EXIF del lado servidor hasta implementar y probar esta etapa.

## 5. Comprobaciones obligatorias antes de aprobar

- Endpoint público: devuelve 410 y nunca consulta SQL ni Storage; respuestas no contienen descripción, ruta ni URL firmada.
- Mapa anónimo: funciona sin solicitar el endpoint retirado y solo muestra metadatos minimizados.
- Panel admin: solo sesión Auth válida + rol nacional activo puede consultar expedientes; comprobar rol revocado, usuario vecinal y usuario de otra comunidad.
- Imágenes: probar JPEG con EXIF GPS, JPEG con orientación, PNG, WebP, MIME falso, archivo corrupto, imagen de dimensiones enormes y archivo de más de 2 MiB. Confirmar orientación correcta y ausencia de metadatos en el archivo resultante.
- No mandar reportes de prueba al sistema productivo ni utilizar datos personales reales.

## 6. Riesgo administrativo pendiente

El código actual de `national-alert-admin` verifica sesión y un rol nacional activo, pero su GET lista expedientes de Tafí (`tafi-del-valle`) y firma URLs de los adjuntos originales. Antes de considerarlo conforme, comprobar si la política institucional exige acceso nacional a todas las comunidades habilitadas o separación por comunidad. Las fotos servidas al panel también deberían ser las versiones saneadas, no los originales con metadatos.

## Estado de aplicación

Este documento es una propuesta de parche, no código ejecutable ni cambio de producción. No se modificaron `index.html`, `racam-argentina/alerta-gps.html`, Edge Functions, SQL, Storage, RLS, Auth, Vercel ni Supabase. No se generaron despliegues, APK/AAB ni costos. El PR Android #4 permanece limitado a `android-preparacion/`.
