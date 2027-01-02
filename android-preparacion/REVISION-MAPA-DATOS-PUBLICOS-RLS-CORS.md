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
