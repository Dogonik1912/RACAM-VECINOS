# Correcciones técnicas 1–3: mapa, datos públicos y acceso

Fecha: 2027-01-02  
Rama: `preparacion-android`  
Alcance: auditoría de código fuente para preparar RACAM ARGENTINA y RACAM 4137. Este documento no modifica servicios activos.

## Resultado ejecutivo

Se identificaron tres correcciones necesarias. No se aplicaron cambios en producción ni en Supabase: faltan definiciones SQL esenciales para comprobar el contrato real de datos y las políticas de acceso. No sería seguro inventar una vista/RPC o cambiar CORS/RLS sin conocer el SQL desplegado.

## 1. Proyección del directorio nacional

- `supabase/functions/national-directory/index.ts` llama a `rpc/racam_national_directory_payload` usando la clave service-role exclusivamente del lado servidor.
- La función valida que la respuesta tenga arrays `localities`, `communities` y `postal_codes`, pero no valida ni limita los campos internos que contiene.
- No se encontró en el repositorio la definición SQL de `racam_national_directory_payload`. Por lo tanto, no se puede certificar desde el código versionado que la RPC devuelva únicamente datos públicos.
- Corrección requerida antes de liberar: definir una proyección explícita de campos públicos (CP, localidad, provincia y estado público de comunidad); excluir personas, correos, teléfonos, identificadores internos, notas, claves y campos administrativos. La RPC debe tener permisos de ejecución mínimos y pruebas negativas para campos privados.
- No habilitar una consulta directa amplia con service-role desde el cliente.

## 2. Mapa público y fotografías/descripciones

- `racam-argentina/alerta-gps.html` consulta la vista `alert_gps_map_incidents` y dibuja puntos con ID, comunidad, CP, categoría, coordenadas generalizadas y fecha.
- Al abrir cada punto, el cliente llama a `national-alert-public-media` sin autenticación de usuario.
- `supabase/functions/national-alert-public-media/index.ts` busca el incidente público y después recupera `description` y `attachment_paths` desde `racam_alert_bridge.incidents`; genera enlaces firmados para fotografías privadas con vencimiento de una hora.
- El código intenta ocultar patrones de correo y teléfono de la descripción, pero esa sanitización no garantiza que se eliminen nombres, DNI, direcciones, patentes, referencias indirectas ni otros datos personales. Las fotografías pueden contener esos datos visualmente.
- Esto contradice el objetivo de que el mapa sea público sin exponer datos personales del denunciante y la indicación de mantener privadas las fotos de reportes.
- Corrección recomendada: retirar del endpoint público la descripción original y las fotografías privadas. La respuesta pública debe limitarse a campos moderados y minimizados: categoría, fecha aproximada, comunidad y ubicación suficientemente generalizada. Las fotos y la descripción íntegra deben quedar disponibles únicamente en el panel administrativo autenticado y autorizado.
- Antes de exponer cualquier imagen pública, debe existir un flujo separado de moderación/redacción y autorización explícita. No alcanza con ocultar correo/teléfono mediante expresiones regulares.

## 3. RLS, vista pública y CORS para Android

- La vista `alert_gps_map_incidents` es consultada directamente por el cliente con la clave publicable. No se encontró en el repositorio la definición SQL de esa vista ni sus grants/policies/RLS. No se puede certificar qué columnas ni qué filas permite leer en producción.
- El borrador SQL `docs/sql-drafts/0002_alert_gps_core_foundation_REVISED_DRAFT.sql` crea el esquema privado `alert_gps_private`, activa y fuerza RLS en sus tablas y limita grants. El propio archivo se identifica como borrador y excluye explícitamente la proyección pública del mapa y el almacenamiento de adjuntos. No es una migración aplicada ni prueba la seguridad del backend actual.
- CORS: `national-directory` admite varios dominios RACAM y un patrón de previews en OPTIONS, pero para GET vuelve a exigir pertenencia exacta a `ALLOWED_ORIGINS`. Por tanto, un preview que pasa preflight por el patrón puede fallar en el GET.
- `national-alert-public-media` solo declara `https://racam-argentina.vercel.app`. La función permite solicitudes sin encabezado Origin, pero la respuesta para un origen Android local no autoriza ese origen; un WebView Capacitor puede fallar por CORS aunque el servidor procese la solicitud.
- Corrección requerida: primero confirmar el origen real del WebView en cada APK y mantener una allowlist exacta para los dos orígenes Android autorizados y los dominios web vigentes. Aplicar la misma regla coherente a OPTIONS y al método real. No usar `*`, no aceptar cualquier Origin y no quitar autenticación.
- La vista pública debe exponer solo columnas expresamente permitidas y datos no identificables; grants mínimos a `anon`/usuarios públicos, sin acceso directo a tablas privadas. Revisar también políticas de Storage para que los objetos privados no sean descargables directamente.

## Pruebas de aceptación obligatorias

1. Directorio: la respuesta pública solo contiene CP, localidad, provincia y estado público; las pruebas intentan solicitar campos administrativos y deben fallar.
2. Mapa: el endpoint público no devuelve descripción libre, reporter_id, attachment_paths ni enlaces a fotos privadas.
3. Panel administrativo: usuarios no autenticados, usuarios de otra comunidad y roles revocados no pueden recuperar fotos ni descripciones completas.
4. Android: comprobar desde cada WebView el Origin efectivo y probar OPTIONS + GET/POST de cada función requerida, sin ampliar la allowlist a orígenes arbitrarios.
5. RLS/Storage: probar lectura anónima, lectura autenticada sin rol, lectura de otra comunidad y acceso a objetos privados; todas deben denegarse salvo el mapa público minimizado.
6. Revisar límites de frecuencia y tamaño de respuesta para endpoints públicos, sin registrar coordenadas precisas ni datos personales en logs.

## Bloqueo y límites

Para completar la corrección real hacen falta las definiciones desplegadas de:
- `racam_national_directory_payload`;
- `alert_gps_map_incidents` y sus grants/policies;
- tablas/policies de `racam_alert_bridge.incidents`;
- políticas del bucket `alert-gps-private`.

No se modificaron HTML web, Edge Functions, SQL, tablas, RLS, Storage, claves, datos, Vercel ni Supabase. No se ejecutaron despliegues, instalaciones ni operaciones con costo. Este informe permanece aislado en `android-preparacion/`.


## Verificación incremental del repositorio — 2027-01-02

Se inspeccionó el árbol Git completo de `main` y se contrastó con el código fuente de las funciones nacionales:

- `supabase/migrations/` contiene cinco migraciones versionadas: registro inicial, avisos, gestiones, rate limit atómico y unicidad de identificadores. Ninguna define `racam_national_directory_payload`, `alert_gps_map_incidents`, el esquema `racam_alert_bridge` ni políticas del bucket `alert-gps-private`.
- `supabase/functions/` contiene `national-directory`, `national-alert-admin`, `national-alert-ingest` y `national-alert-public-media`; no contiene una carpeta/función `tafi-alert-gps-send`. El HTML de Tafí sí llama a ese endpoint, por lo que su implementación no está recuperable en el árbol Git inspeccionado.
- Los archivos `docs/sql-drafts/0001...` y `0002...` son borradores de diseño, no migraciones aplicadas. El segundo crea un esquema privado de recepción nacional distinto; no define la RPC del directorio ni la vista pública de mapa y no demuestra el estado desplegado.
- La función `national-directory` admite un patrón de previews en el preflight OPTIONS, pero el GET exige pertenencia exacta a `ALLOWED_ORIGINS`. Es una inconsistencia reproducible en el código: ciertos previews pasan OPTIONS y luego reciben 403 en GET.
- `national-alert-public-media` recupera la descripción original y rutas de adjuntos, firma URLs de objetos del bucket privado y devuelve hasta cinco fotos sin autenticación de usuario. La sanitización de texto por patrones no garantiza anonimización; además, las imágenes pueden revelar información por sí mismas.
- La página pública del mapa solicita esas fotos/descripción al abrir un punto. Por tanto, el flujo no se limita a los metadatos minimizados que el texto de privacidad de la página promete.

## Correcciones preparadas y límites de aplicación

1. **Directorio:** no se creó una RPC sustituta ni se modificó la llamada. Sin la definición SQL real y su resultado de producción no es seguro inferir tipos, tablas, permisos o contrato de respuesta. La corrección debe ser una proyección allowlist versionada y probada contra el esquema real; primero recuperar la definición desde el proyecto Supabase o su respaldo autorizado.
2. **Mapa:** la corrección de código prioritaria es retirar del endpoint público la lectura de `description` y `attachment_paths`, y responder únicamente con metadatos públicos moderados. El panel `national-alert-admin` conserva su ruta autenticada para expedientes y fotos. No se aplicó esta modificación al endpoint fuente ni al despliegue: el repositorio de trabajo de Android mantiene los cambios aislados y no se autorizó una modificación productiva.
3. **RLS/Storage/CORS:** no se agregaron políticas genéricas ni wildcard. La inconsistencia de previews queda identificada; antes de ampliar CORS hay que definir los orígenes exactos de las dos WebViews y confirmar el esquema real de Capacitor. Las políticas de la vista y del bucket deben recuperarse desde Supabase, ya que no están en Git.

## Próxima operación técnica segura

Recuperar en modo solo lectura, sin consultar filas de residentes ni descargar adjuntos, el DDL de la RPC, la vista, sus grants/policies, el catálogo de políticas Storage y el inventario de Edge Functions desplegadas. Comparar esos objetos con Git antes de redactar migraciones. La función comunitaria de recepción GPS también debe localizarse en el proyecto Supabase comunitario; no se debe reconstruir a partir de su llamada HTML.

**No aplicado:** no se modificaron Edge Functions, HTML público, SQL desplegado, tablas, RLS, Storage, Auth, claves, registros ni configuración de Vercel/Supabase. No se ejecutaron despliegues, compilaciones ni operaciones facturables.
