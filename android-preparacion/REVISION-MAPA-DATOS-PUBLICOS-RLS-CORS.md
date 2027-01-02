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


## Verificación directa de Supabase — 2027-01-02 (solo metadatos y definiciones)

Se consultaron ambos proyectos existentes en modo de lectura. No se leyeron filas de incidentes, residentes, identidades ni objetos Storage.

### Proyecto RACAM ARGENTINA — `rmttldhnccirmvxgbmzw`

- Estado `ACTIVE_HEALTHY`, PostgreSQL 17.12.
- Se recuperó la definición real de `public.racam_national_directory_payload()`. La función construye explícitamente tres listas: localidades (id, localidad, departamento, provincia); comunidades activas (id, localidad, nombre, slug, estado, descripción pública, portada, configuración de marca y campos públicos); códigos postales activos (id, localidad, código, tipo, etiqueta y estado). No hace `SELECT *` ni incluye tablas de identidades, usuarios, correo o registros de vecinos.
- Los privilegios comprobados indican EXECUTE denegado a `anon` y `authenticated`, concedido a `service_role`. El Edge Function usa service role en servidor y serializa el payload. La RPC es `SECURITY DEFINER` con `search_path` vacío. Por su proyección explícita, la definición recuperada no expone directamente datos de residentes.
- La lista de funciones desplegadas confirma que `national-directory` está activa en versión 5. El código desplegado permite OPTIONS para una expresión amplia de previews RACAM, pero el GET requiere que el Origin esté en el conjunto exacto `ALLOWED_ORIGINS`. Es una discrepancia concreta a corregir; no debe resolverse con `*`.
- El mapa público real es la tabla `public.alert_gps_map_incidents`, no una vista SQL. Su esquema solo contiene id, comunidad, CP, categoría, latitud/longitud, estado, fecha de recepción y expiración. La política SELECT para `anon` y `authenticated` limita filas a `expires_at > now()`. La RPC de recepción redondea latitud y longitud a dos decimales al insertar. No se hallaron descripción, reporter_id ni adjuntos en esa tabla pública.
- El bucket `alert-gps-private` existe y está configurado como privado (`public=false)); acepta JPEG/PNG/WebP y límite de 10 MiB. Esto confirma que los originales están en un bucket privado, pero no neutraliza la fuga mediante URLs firmadas que emite el endpoint público.
- `national-alert-public-media` está activa en versión 8, `verify_jwt=false`. El GET no exige sesión ni bearer token; valida el ID contra el mapa público y luego consulta el expediente privado por coincidencia aproximada de timestamp + categoría + comunidad. Devuelve descripción (con solo dos sustituciones regex) y hasta cinco URLs firmadas con vigencia de una hora. Esta es la exposición confirmada y prioritaria: un registro público puede desbloquear una descripción original y fotos privadas. La sanitización por regex no es anonimización fiable y las fotos pueden revelar rostros, patentes, domicilios u otros datos.
- `national-alert-admin` está activa en versión 5 y sí valida bearer token contra Auth y rol nacional activo antes de devolver descripción y fotos del expediente. Esa ruta autenticada es el lugar correcto para la vista administrativa.
- La función nacional `national-alert-bridge` está activa en versión 5. La función comunitaria `tafi-alert-gps-send` también está activa en el proyecto comunitario (ver abajo). Se corrige así la conclusión anterior: el código de estas funciones no está versionado en el árbol Git consultado, pero sí existe y fue recuperado directamente del entorno desplegado.

### Proyecto RACAM VECINOS — `xmkztxreosmcaffrikfd`

- Estado `ACTIVE_HEALTHY`, PostgreSQL 17.12.
- `tafi-alert-gps-send` está activa en versión 4, `verify_jwt=false`, y valida el bearer token consultando Auth, además de comprobar membresía aprobada mediante `access`. El emisor prepara una aserción ES256 para la comunidad `tafi-del-valle` y envía el reporte al endpoint nacional `national-alert-bridge`. La URL del puente coincide con una Edge Function activa en el proyecto nacional.
- El flujo de envío admite hasta tres imágenes JPEG/PNG/WebP de 2 MiB cada una. El receptor nacional comprueba hash/tamaño/MIME declarado y guarda los originales en `alert-gps-private`. No se ha verificado decodificación/re-codificación ni eliminación de EXIF; el MIME declarado no prueba el contenido binario real.
- El código desplegado de `tafi-alert-gps-send` permite requests sin Origin (con CORS `*` en ese caso), pero exige bearer token y valida la sesión. Esto no equivale a acceso anónimo; aun así, el origen no debe usarse como control de autorización.

### Correcciones exactas que quedan preparadas (sin aplicar)

1. **Directorio:** mantener la RPC actual; su allowlist de campos es adecuada para el propósito público. Corregir la condición GET para usar la misma función `allowedOrigin()` que OPTIONS, y añadir pruebas para origen de producción, preview autorizado, origen ajeno, Origin ausente y clave pública inválida. No ampliar la lista a cualquier dominio ni cambiar grants de la RPC.
2. **Mapa:** retirar o desactivar la respuesta pública de descripción y fotos en `national-alert-public-media`. El mapa público debe usar solo la fila minimizada de `alert_gps_map_incidents`; descripción y fotos se entregan exclusivamente desde `national-alert-admin` después de validar Auth y rol. Evitar correlación temporal/categoría para localizar expedientes privados. No devolver URLs firmadas a usuarios anónimos.
3. **RLS/Storage/CORS:** conservar bucket privado y política pública del mapa limitada por expiración. Recuperar y auditar todas las políticas de `storage.objects` aplicables al bucket, porque la consulta de metadatos no encontró una policy con nombre que contenga “alert” y no se debe inferir que el bucket carece de otras políticas generales. Ajustar CORS con orígenes exactos de las apps y previews aprobados; nunca usar CORS como autenticación ni añadir wildcard general. Antes de Android, comprobar el Origin real del WebView y probar sesión, GPS, directorio y panel admin.

### Estado de cambios

Esta ampliación es una auditoría de metadatos y definiciones desplegadas. No se cambiaron Edge Functions, SQL, políticas, buckets, claves, Auth, datos, Storage ni despliegues. No se crearon ramas Supabase ni recursos nuevos. La preparación Android sigue aislada en GitHub.


## Verificación adicional de Storage, permisos y consumo del mapa — 2027-01-02

Se completó una consulta de metadatos en el proyecto nacional; no se listaron objetos ni se descargaron archivos.

### Resultado de políticas y permisos

- La consulta de `pg_policies` para `storage.objects` devolvió **cero políticas RLS**.
- `storage.objects` tiene RLS activado (`relrowsecurity=true`) y no forzado (`relforcerowsecurity=false`).
- Los roles `anon`, `authenticated` y `service_role` tienen grants SQL de SELECT/INSERT/UPDATE/DELETE sobre `storage.objects`. Estos grants por sí solos no permiten saltar RLS.
- Al no existir políticas RLS en `storage.objects`, los roles ordinarios `anon` y `authenticated` no tienen una regla que autorice el acceso a objetos por SQL/Storage API; el bucket `alert-gps-private` además está marcado `public=false`. La ruta administrativa usa enlaces firmados generados del lado servidor después de autenticación.
- En los esquemas privados, `anon` y `authenticated` no tienen USAGE. `service_role` tiene USAGE en `racam_alert_bridge`, pero no en `alert_gps_private`; las tablas inspeccionadas tienen RLS habilitado y forzado. La recepción y lectura privada usa funciones/roles de backend, no acceso directo de los clientes.
- La ausencia de políticas en Storage es un resultado actual de catálogo, no una recomendación para añadir políticas amplias. No crear políticas genéricas ni hacer público el bucket.

### Confirmación del flujo público del mapa

Se recuperó `racam-argentina/alerta-gps.html` desde `main` (solo lectura):

- Al abrir cada marcador, el navegador llama a `/functions/v1/national-alert-public-media?id=...` con la clave pública, sin bearer token de sesión.
- Si la respuesta incluye `description`, el cliente la muestra; si incluye `photos`, crea enlaces e imágenes desde las URLs recibidas.
- Por lo tanto, el endpoint público de versión 8 sí es el camino directo de exposición confirmado, no una ruta administrativa que requiera iniciar sesión.
- La sección de privacidad del mapa actualmente promete que al abrir un punto se muestran fotografías, lo que contradice el objetivo de mantener los adjuntos privados.

### Corrección propuesta, todavía no aplicada

1. En `national-alert-public-media`, dejar de consultar `racam_alert_bridge.incidents`, dejar de correlacionar por timestamp/categoría y dejar de firmar URLs. El endpoint público no debe devolver descripción ni fotos. Como protección inmediata compatible con clientes antiguos, responder un estado de retirada (por ejemplo 410) sin datos del expediente; alternativa preferible es eliminar la llamada del cliente y retirar la función tras verificar que ningún otro cliente depende de ella.
2. En `racam-argentina/alerta-gps.html`, quitar el evento `popupopen` que llama a `loadIncidentPhotos`, la función de carga de descripción/fotos y el mensaje que anuncia fotografías públicas. El popup queda limitado a categoría, comunidad, CP y fecha que ya provienen de la tabla minimizada. Ajustar el texto de privacidad para aclarar que el mapa público no muestra descripción libre ni adjuntos.
3. Mantener el acceso a fotos y descripción completa únicamente en `national-alert-admin`, que exige bearer token validado contra Auth y rol nacional activo. Revisar que el control de rol no acepte cuentas revocadas ni roles de otras comunidades.
4. Antes de publicar una futura versión, definir procesamiento seguro de imágenes: decodificar y re-encodificar JPEG/PNG/WebP, eliminar EXIF y metadatos, limitar dimensiones y validar el formato real por contenido; no confiar solo en `File.type` ni en el MIME declarado. Los originales deben seguir privados y el panel administrativo debe entregar imágenes saneadas o servirlas con controles de acceso adecuados.
5. Probar mapa sin sesión, sesión vecinal, rol administrativo válido, rol revocado y usuario de otra comunidad; verificar que solo el panel autorizado obtiene expedientes y fotos. No enviar reportes de prueba a producción.

### Límites de esta verificación

No se modificaron HTML, Edge Functions, SQL, políticas RLS, Storage, Auth, claves, datos ni configuración de producción. No se desplegó nada ni se ejecutaron operaciones facturables. La propuesta se documenta dentro de `android-preparacion/` en la rama aislada; no se cambia `main` ni las webs publicadas.
