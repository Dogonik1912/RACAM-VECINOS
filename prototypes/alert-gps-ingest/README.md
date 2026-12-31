# ALERTA GPS — recepción y autorización (laboratorio aislado)

<badge>Solo laboratorio</badge>

Este trabajo está limitado a la rama `work/alert-gps-deno-compatibility`. No se desplegó a Supabase alojado, Vercel ni producción; no se modificaron `main`, Tafí del Valle ni proyectos remotos.

El repositorio contiene prototipos Node/Deno, borradores SQL y pruebas. El workflow de Supabase Edge levanta un proyecto **local y descartable** con Docker para comprobar el flujo completo; no enlaza ni despliega un proyecto RACAM alojado.

## Componentes

- `receiver.deno.ts`: verifica JWS ES256, emisor, audiencia, propósito, vigencia, hash exacto del cuerpo y esquema del evento. Devuelve solo emisor, incidente, JTI, categoría y hash; no devuelve descripción, coordenadas, territorio, identidad ni adjuntos.
- `edge-handler.ts`: frontera HTTP, límite de cuerpo, validación del contenido y traducción de resultados a códigos HTTP. Si no hay persistencia durable disponible, conserva **503 temporary_failure**.
- `issuer-key-registry-rpc.deno.ts`: carga el registro público de claves de un único emisor mediante `public.get_alert_gps_issuer_keys_v1`; valida estrictamente la forma de la respuesta.
- `receive-alert-rpc.deno.ts`: llama a `public.receive_alert_v1` con solo cinco campos: emisor, incidente, JTI, hash SHA-256 y categoría.
- `edge-runtime.deno.ts` y `alert-gps-runtime.deno.ts`: componen la búsqueda de claves, la verificación criptográfica y la recepción transaccional. El claim `iss` no autenticado se usa solo como pista para seleccionar qué clave consultar; nunca autoriza una escritura.
- `transfer-grant.deno.ts`, `destination-proof.deno.ts` y `transfer-authorization.deno.ts`: verifican grants ES256, prueba firmada del destino y secuencia fail-closed de autorización de transferencia.
- `supabase-edge-smoke/index.ts`: entrypoint exclusivo del proyecto local de prueba. No es un entrypoint productivo.

## Persistencia SQL en borrador

`docs/sql-drafts/0002_alert_gps_core_foundation_REVISED_DRAFT.sql` define el esquema privado, registro de emisores/claves públicas, incidentes, claims de JTI, recibos y eventos. Incluye:

- `alert_gps_private.receive_alert_v1`: transacción atómica que reclama el JTI, crea o bloquea el incidente, compara el hash y registra recibo/evento.
- `public.receive_alert_v1`: shim `SECURITY INVOKER`, ejecutable solo por `service_role`, que delega en la RPC privada.
- `public.get_alert_gps_issuer_keys_v1`: lectura acotada del JWK público y vigencia de un solo emisor, también ejecutable solo por `service_role`.
- RLS habilitado y forzado, tablas privadas sin escritura directa para `service_role`, y función transaccional con owner dedicado.

`docs/sql-drafts/0003_alert_gps_transfer_authorization_REVISED_DRAFT.sql` contiene la persistencia transaccional de grants y JTIs de transferencia. Ambos archivos permanecen fuera de `supabase/migrations`: son borradores, no migraciones aprobadas.

## Pruebas

- Node.js: verificación criptográfica e interoperabilidad ES256.
- Deno 2: verificador, frontera HTTP, carga de claves, adaptadores RPC, composición runtime y autorización de transferencia.
- PostgreSQL 17 efímero: transacción de recepción, replay, duplicados, conflictos de idempotencia, rollback, privilegios, RLS y carreras de concurrencia.
- Supabase CLI + Docker local: el workflow aplica el borrador M001 únicamente a una base descartable, registra un emisor/JWK sintéticos, invoca la función en Edge Runtime, comprueba HTTP **202 accepted** y verifica en PostgreSQL que el incidente y el JTI quedaron persistidos. Después repite el mismo JWS y exige **409 replay_detected**.

El endpoint responde 503 si no puede consultar las claves o confirmar la transacción. Un 202 en el smoke local demuestra únicamente que el flujo sintético funciona en ese entorno descartable; no significa que el servicio alojado esté desplegado ni listo para uso real.

## Datos y límites de privacidad

La solicitud original llega al verificador con descripción, ubicación y referencias privadas de adjuntos para poder validar su estructura y hash. El prototipo nacional solo pasa a persistencia el identificador del incidente, emisor, JTI, categoría y hash. No persiste descripción, coordenadas exactas, datos del denunciante ni binarios/fotografías. No se escriben esos datos en logs.

El esquema actual no implementa todavía almacenamiento ni transferencia efectiva de fotografías. Se validan tickets y se registra su consumo único, pero aún no se descargan ni inspeccionan binarios ni se verifican MIME real, dimensiones, EXIF o escaneo. Tampoco está implementado el mapa público de incidencias, la proyección territorial, el despacho de servicios de emergencia ni un outbox de notificaciones.

## Bloqueos antes de producción

1. Revisión independiente de seguridad y legal del contrato y de ambos borradores SQL.
2. Diseñar y aprobar el onboarding, rotación y revocación de claves de comunidades.
3. Crear el entrypoint real `supabase/functions/alert-gps-event`, configurar `verify_jwt = false` solo para esta ruta firmada por comunidad, CORS permitido y secretos del servidor; esto aún no se hizo.
4. Validar la instalación SQL en un staging aislado autorizado, con backup/restore probado y permisos/RLS revisados.
5. Completar los tickets de adjuntos de un solo uso, transferencia origen-destino, verificación de MIME/tamaño/hash y acuse firmado del destino.
6. Implementar routing territorial, proyección del mapa nacional sin PII, estados operativos, auditoría y políticas de retención.
7. Ejecutar pruebas integrales de carga, concurrencia, fallos de red, revocación y recuperación.

**Estado operativo:** ALERTA GPS no está habilitado para uso real. No se aplicaron cambios a Supabase remoto ni se desplegó la función. El 503 sigue siendo el comportamiento seguro cuando no hay una transacción durable conectada al entorno que atiende la solicitud.
