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


## 7. Inspección del emisor comunitario y del receptor real — 2027-01-02

Se recuperó el código desplegado directamente desde Supabase, en modo lectura:
- `tafi-alert-gps-send`, versión 4, activa, proyecto RACAM VECINOS.
- `national-alert-bridge`, versión 5, activa, proyecto RACAM ARGENTINA.
- `national-alert-admin`, versión 5, activa, proyecto RACAM ARGENTINA.
También se volvió a leer el fragmento actual de `index.html` desde `main`.

### Emisor comunitario — hallazgos

1. Comprueba que exista una sesión Supabase Auth y que `access` confirme membresía aprobada de tipo `neighbor` o `admin`. La clave privada de firma ES256 permanece en variable de entorno del servidor; no se expone al navegador.
2. Recibe hasta tres archivos y valida MIME declarado JPEG/PNG/WebP y tamaño máximo de 2 MiB.
3. Lee los bytes originales, calcula SHA-256 y construye el payload firmado con esos mismos bytes.
4. No decodifica, inspecciona ni re-encodifica las imágenes. Por tanto, hoy no elimina EXIF ni verifica el formato real por contenido.
5. Envía al receptor los mismos bytes que recibió. El hash demuestra integridad entre emisor y receptor, no que la imagen sea segura ni que esté libre de metadatos.
6. El frontend de `main/index.html` también transmite los archivos originales sin saneamiento. La función `sanitizeGpsImage` documentada en esta propuesta aún no está aplicada.

### Receptor nacional — hallazgos

1. Verifica JWT ES256, issuer, audience, propósito, vigencia, ID de clave, estado/revocación de la clave comunitaria y hash del payload.
2. Comprueba que cada adjunto coincida con el MIME declarado, tamaño y SHA-256 del payload, y limita cantidad a tres y tamaño a 2 MiB.
3. Después de validar la integridad, guarda los bytes recibidos directamente en el bucket privado `alert-gps-private`; no hay decodificación real, validación de magic bytes, límite de dimensiones/píxeles ni re-encodificación.
4. No se encontró eliminación de EXIF, GPS, IPTC o XMP en el receptor.
5. La validación actual impide alteraciones en tránsito, pero no protege contra una imagen malformada ni metadatos sensibles.

### Consecuencia y decisión técnica

El saneamiento en navegador es útil como primera barrera, pero no puede ser la única: un cliente modificado puede omitirlo y construir una aserción válida si controla una cuenta legítima y el emisor acepta bytes sin inspección. La frontera de confianza debe estar en el receptor nacional.

No se debe elegir una librería ni escribir un parche de producción a ciegas. El runtime Edge de Deno necesita una biblioteca de decodificación/reescritura compatible, con soporte comprobado para JPEG, PNG y WebP, límites de memoria y sin descargas ni cargos imprevistos. Antes de adoptarla se debe probar en entorno aislado con fixtures sintéticos:
- JPEG con EXIF GPS, orientación y campos IPTC/XMP;
- PNG con chunks de texto/metadatos;
- WebP con EXIF/XMP;
- archivos truncados, MIME falsificado y magic bytes incompatibles;
- imágenes enormes o con dimensiones maliciosas;
- archivo que exceda 2 MiB antes y después de codificar.

El receptor debe decodificar y re-encodificar a un formato raster normalizado, verificar el resultado, recalcular SHA-256 y tamaño sobre el archivo saneado, y guardar solamente ese resultado. El registro SQL debe recibir las rutas saneadas. Si el saneamiento falla, rechazar el reporte completo y no persistir ningún adjunto. La limpieza de archivos parciales subidos antes de un fallo debe formar parte del manejo transaccional/compensatorio; Storage y PostgreSQL no comparten una transacción atómica.

### Panel administrativo — hallazgo adicional

El endpoint `national-alert-admin` v5 exige bearer token válido y rol activo en `racam_national_admins`, lo que es una barrera de autenticación/autorización positiva. Sin embargo, el GET devuelve enlaces firmados de una hora para las rutas actualmente almacenadas, que son los originales recibidos. Cuando se incorpore saneamiento, el panel deberá firmar exclusivamente rutas saneadas. Además, el código actual fija `COMMUNITY_SLUG = "tafi-del-valle"`: no es todavía un panel nacional multicomunidad. No ampliar su alcance hasta definir permisos por comunidad y probar que cada rol solo vea los expedientes autorizados.

### Plan de implementación seguro, en orden

1. Preparar un entorno de prueba aislado sin residentes, reportes reales ni credenciales productivas. Confirmar que no se creen recursos pagos.
2. Elegir y fijar versión de una biblioteca de imagen compatible con Deno Edge Runtime; revisar licencia, procedencia, vulnerabilidades y memoria.
3. Implementar saneamiento obligatorio en el receptor, primero con tests unitarios de fixtures sintéticos y límites estrictos.
4. Hacer que el receptor almacene solo el resultado saneado y calcule el hash/tamaño definitivo después de la re-encodificación.
5. Actualizar el emisor para validar el resultado del frontend y mantener consistencia de firma/hash; el frontend puede sanear antes para ahorrar ancho de banda, pero el receptor sigue siendo autoridad.
6. Cambiar el panel administrativo para servir solo adjuntos saneados y definir el alcance nacional/local por rol.
7. Retirar medios del endpoint público y del mapa, como se especifica en las secciones 1 y 2.
8. Ejecutar pruebas negativas/positivas en staging; solo después preparar una solicitud separada de autorización para producción, con backup, rollback y confirmación de que no hay costo.

## 8. Estado de producción y separación de cambios

La inspección confirma que los despliegues activos siguen en versión emisor v4, receptor v5, admin v5 y public-media v8. Ninguno fue modificado por esta tarea. Los únicos cambios nuevos son documentación bajo `android-preparacion/` en la rama `preparacion-android`. No se alteró `main`, los proyectos Supabase, el Storage, la base, Auth, las Edge Functions, Vercel ni el PR Android.


## 9. Revisión SQL del registro y consistencia Storage/PostgreSQL — 2027-01-02

Se inspeccionaron las definiciones de `racam_alert_bridge.receive_v1` y `lookup_key`, además de las columnas/relaciones de las tablas del esquema. No se consultaron filas de incidentes ni datos de residentes.

### Confirmaciones

- Hay dos sobrecargas de `receive_v1`. La función activa del bridge llama a la variante de 12 argumentos, que incluye reporter UUID, descripción y rutas de adjuntos. Esa variante inserta el expediente privado y el punto minimizado del mapa dentro de la misma transacción PostgreSQL.
- La función SQL valida emisor/clave activa, JTI, hash de 32 bytes, coordenadas, CP 4137, reporter UUID, descripción y patrón de las rutas de adjuntos. No comprueba que los objetos existan en Storage ni inspecciona sus bytes.
- La clave de idempotencia del expediente es (community_id, incident_id); el replay se controla por (community_id, jti).
- El bridge sube objetos antes de llamar a SQL. Si SQL devuelve `replay_detected`, `idempotency_conflict` o `duplicate`, o si la operación falla después de la subida, los objetos pueden quedar huérfanos. La ruta incluye un incident UUID aleatorio, por lo que no se sobrescribe un archivo anterior.
- La función SQL no hace una transacción distribuida con Storage. Un rollback de PostgreSQL no borra objetos ya subidos.

### Corrección requerida para el flujo de adjuntos

No borrar objetos a ciegas cuando hay un timeout ambiguo: PostgreSQL podría haber confirmado el expediente aunque la respuesta se haya perdido. La implementación debe distinguir resultados concluyentes de resultados inciertos.

1. Generar y validar todos los adjuntos saneados en memoria temporal, antes de subir cualquiera.
2. Subirlos a rutas de staging únicas, privadas y no predecibles, bajo un prefijo separado del árbol definitivo.
3. Ejecutar la operación SQL idempotente con estado explícito de recepción (por ejemplo, `pending_media`), hash del payload y referencia a las rutas staging. La transición a `accepted` debe ocurrir solo cuando todos los adjuntos estén confirmados.
4. Finalizar el movimiento/copia a rutas definitivas y verificar cada objeto; luego marcar el expediente como `media_ready`. Si el proveedor no ofrece rename atómico, tratarlo como copy + verify + delete.
5. En respuestas SQL concluyentes de rechazo/replay/conflicto, borrar los staging creados por esa petición y verificar el borrado. En timeout o desconexión, no borrar de inmediato: consultar por la clave idempotente desde un proceso confiable y reconciliar.
6. Incorporar una tarea de limpieza idempotente para staging vencido y objetos sin referencia, con ventana de gracia, registro de auditoría y límites estrictos al prefijo de la comunidad. No eliminar objetos definitivos referenciados por expedientes aceptados.
7. El mapa público solo debe recibir/presentar el punto minimizado una vez que el expediente haya alcanzado el estado aceptado definido por el flujo nuevo.

Este protocolo requiere un cambio coordinado de esquema, Edge Function y Storage. No es un parche seguro de una sola línea ni debe aplicarse directamente sobre producción sin migración revisada, pruebas de recuperación y rollback.

### Alcance del panel administrativo

El código desplegado de `national-alert-admin` consulta únicamente `community_slug='tafi-del-valle'`. La base ya modela comunidades y claves por comunidad, pero el endpoint no implementa selección nacional ni autorización por ámbito. No basta con quitar el filtro SQL: debe existir una matriz de permisos que determine qué rol puede leer/revisar qué comunidad, y toda consulta y acción debe aplicar ese ámbito en servidor. El panel debe devolver únicamente adjuntos saneados y nunca usar IDs o slugs enviados por el navegador como autorización.

### Estado

Esta sección documenta el diseño de reparación a partir de definiciones reales. No se ejecutaron migraciones, no se cambiaron funciones, no se subieron ni borraron objetos, y no se leyeron reportes.
