# ALERTA GPS — implementación fuente de national-alert-ingest

Estado: código fuente en `main`; **no desplegado** y no conectado al proyecto Supabase productivo.

## Archivos

- `supabase/functions/national-alert-ingest/index.ts`: frontera HTTP, lectura limitada del cuerpo, consulta del emisor/clave, llamada a la RPC transaccional y emisión del recibo nacional firmado.
- `supabase/functions/national-alert-ingest/protocol.mjs`: verificación WebCrypto ES256, hash del cuerpo exacto, ventana temporal, JWK P-256 y firma del recibo de respuesta.
- `supabase/functions/national-alert-ingest/protocol.test.mjs`: pruebas sin red ni Supabase.
- `supabase/config.toml`: desactiva la verificación de JWT de Supabase solo para esta función; cada petición debe presentar un JWS ES256 válido y una clave pública activa del registro privado.

## Secretos requeridos antes de desplegar

- `ALERT_GPS_DATABASE_URL`: DSN de PostgreSQL para el rol dedicado `alert_gps_ingest`. No usar `SUPABASE_DB_URL`, `service_role`, ni credenciales de usuario administrador. Debe usar TLS. El cliente usa `prepare: false` y pool máximo 1 para ser compatible con un pooler transaccional.
- `ALERT_GPS_RECEIPT_KID`: identificador de la clave pública nacional que cada comunidad receptora haya registrado previamente.
- `ALERT_GPS_RECEIPT_PRIVATE_JWK`: JWK privado ES256 nacional, almacenado únicamente como secreto de la Edge Function. Nunca versionarlo ni imprimirlo.

El borrador M001 crea el rol de conexión sin contraseña. La contraseña debe generarse y asignarse por un canal administrativo seguro y el DSN se debe guardar como secreto; ninguno de esos pasos se ejecutó.

## Comportamiento de seguridad

- Solo POST JSON; límite de cuerpo 256 KiB y Authorization 8192 caracteres.
- JWS compacto ES256 con `alg`, `kid`, `typ` exactos; emisor y clave se resuelven desde el registro privado, nunca desde una clave enviada por el llamante.
- Audiencia, propósito, versión, `iat`, `exp`, JTI, ventana de clave y SHA-256 de los bytes HTTP exactos se verifican antes de la persistencia.
- La RPC `receive_alert_v1` hace claim del JTI, idempotencia y evento/recibo dentro de una transacción.
- Solo se persisten identificadores técnicos, categoría y hash conforme a M001. El cuerpo del reporte, correo, descripción, coordenadas y referencias privadas de adjuntos no se guardan en las tablas nacionales de M001 ni se devuelven en la respuesta.
- El recibo nacional ES256 se devuelve en `X-RACAM-Receipt-JWS`; su hash cubre exactamente el cuerpo JSON de respuesta.
- Si falta DSN, clave de firma o falla la base, la función devuelve 503 y no simula aceptación. Una caída posterior a la transacción puede hacer que el primer intento responda 503; el reintento con incidente idéntico y JTI nuevo obtiene resultado duplicate y un nuevo recibo firmado.

## Validación y límites actuales

Las pruebas automatizadas del protocolo se ejecutan en el workflow de calidad. Son pruebas locales de criptografía/estructura, no una prueba de integración en Edge Runtime ni de conectividad con PostgreSQL/Supavisor.

Antes de habilitar producción todavía hacen falta: revisión independiente del SQL M001, autorización explícita para aplicar la migración, crear la contraseña del rol y los secretos, registrar la clave pública nacional en las comunidades, desplegar la función y realizar pruebas de integración controladas. No se debe activar el endpoint antes de completar esos pasos.

No se han creado secretos, contraseñas, registros de emisores ni claves; no se aplicó SQL remoto, no se desplegó Edge Function y no se generaron recursos ni cargos.
