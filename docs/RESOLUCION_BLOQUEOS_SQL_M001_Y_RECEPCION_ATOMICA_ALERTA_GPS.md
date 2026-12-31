# ALERTA GPS — resolución de bloqueos SQL M001 y recepción atómica

Fecha: 30 de diciembre de 2026
Rama: main
Estado: borrador V2.4 con preflight compatible con creación no-superusuario, actor restringido a `postgres` y membresía bootstrap residual controlada; NO es aprobación de producción.

## Decisión de identidad
La clave de negocio es `(issuer_community_id, incident_id)`. El UUID del incidente no se considera global. Recibos, eventos y cualquier relación posterior deben conservar ambas columnas y usar claves foráneas compuestas. Esto impide que una comunidad atribuya un recibo a un incidente perteneciente a otra.

## JTI y concurrencia
`alert_jti_claims` reserva `(issuer_community_id, jti)` con una restricción primaria única. La reserva se inserta al inicio de la única transacción. Si ya existe, el receptor devuelve `replay_detected` y no crea ni modifica incidentes. La tabla de claims no tiene FK al incidente intencionalmente: permite detectar un JTI repetido antes de producir efectos de negocio. Cada recibo, sin embargo, queda vinculado por FK compuesta al claim exacto (emisor, JTI, incidente y hash), además de la FK compuesta al incidente.

Un reintento legítimo debe llevar JTI nueva, pero conservar emisor, incident_id y bytes/hash del cuerpo. La función inserta la nueva claim, bloquea el incidente por su clave compuesta y compara el hash:
- incidente inexistente: crea incidente, evento inicial y recibo `accepted`;
- incidente existente con hash idéntico: registra recibo `duplicate`, sin reabrir estado ni crear otro evento inicial;
- incidente existente con hash distinto: registra recibo `idempotency_conflict`, sin sobrescribir el incidente original.

La restricción única de JTI resuelve carreras entre solicitudes con la misma aserción. La clave primaria compuesta y el bloqueo `FOR UPDATE` resuelven carreras de JTI distintas para el mismo incidente. Toda la operación es una sola llamada RPC/transacción PostgreSQL. Un error no capturado revierte claims, incidente, recibo y evento juntos.

## Límites de confianza
La Edge Function debe validar JWS ES256, issuer, kid, vigencia/revocación de clave, audiencia, propósito, versión, ventana temporal, hash exacto y contrato JSON antes de invocar la RPC. La RPC vuelve a comprobar estado activo del emisor, formato básico de JTI y hash de 32 bytes; no pretende reemplazar la verificación criptográfica. Solo la Edge Function nacional puede poseer la credencial `service_role`; nunca se incluye en frontend, app móvil, repositorio ni logs.

La RPC es `SECURITY DEFINER`, con `search_path` fijo, objetos cualificados, ejecución revocada a PUBLIC/anon/authenticated y concedida solo a `service_role`. Debe verificarse después de instalarla que su propietario sea el rol de migración esperado y que no haya EXECUTE heredado por otros roles. La función no recibe SQL dinámico ni devuelve PII.

## Historial y permisos
- `alert_jti_claims`, `alert_event_receipts` y `alert_incident_events` son registros append-only.
- Ningún cliente tiene grants directos.
- `service_role` no recibe INSERT/UPDATE/DELETE directo sobre tablas operativas.
- El backend solo obtiene SELECT de los registros de comunidad y claves públicas; las escrituras de recepción pasan por la RPC.
- El borrado por retención no se incorpora a M001. Requiere política legal, mecanismo separado, doble control y auditoría.
- RLS ENABLE + FORCE es defensa adicional, no sustituto de GRANT/REVOKE; `service_role` y el propietario de la función son privilegiados.

## Transferencia de propiedad del rol SECURITY DEFINER

PostgreSQL requiere que el nuevo propietario tenga `CREATE` sobre el esquema y que el ejecutor pueda hacer `SET ROLE` al nuevo propietario al transferir la propiedad de tablas/funciones. El borrador V2.4 distingue el rol creado en la transacción del rol preexistente. PostgreSQL concede automáticamente al creador no-superusuario una membresía ADMIN del rol recién creado con `SET FALSE` e `INHERIT FALSE`; el preflight permite únicamente esa membresía exacta. Para un rol preexistente exige cero membresías y rechaza objetos ajenos. El rol se crea como `NOLOGIN NOINHERIT BYPASSRLS`; los atributos privilegiados restantes quedan en valores predeterminados restrictivos y se comprueban sin `ALTER ROLE`, que exigiría superusuario para cambiar ciertos atributos. El creador se limita explícitamente al rol Supabase `postgres`. PostgreSQL conserva una membresía ADMIN automática del bootstrap superuser (ADMIN=true, SET=false, INHERIT=false), que el creador no puede revocar ni modificar; la prueba confirma que la membresía temporal adicional con SET=true sí desaparece y que la membresía residual no permite asumir el rol. CI simula esta secuencia, pero no sustituye la aceptación en un proyecto Supabase aislado.

## Conexión de Edge Function con mínimo privilegio

Se adopta un principal PostgreSQL dedicado, separado del propietario SECURITY DEFINER:

- `alert_gps_rpc_owner`: NOLOGIN, BYPASSRLS; propietario exclusivo de las seis tablas y de `receive_alert_v1`.
- `alert_gps_ingest`: LOGIN, NOINHERIT, sin SUPERUSER, CREATEDB, CREATEROLE ni BYPASSRLS. Tiene USAGE del esquema privado, SELECT únicamente sobre el registro de comunidades y claves públicas (con políticas RLS específicas) y EXECUTE únicamente sobre `receive_alert_v1`. No tiene DML ni acceso directo a tablas operativas.
- `anon`, `authenticated` y `service_role`: sin USAGE del esquema privado, grants de tablas ni EXECUTE de la RPC.

La Edge Function debe conectarse mediante un cliente PostgreSQL usando un DSN propio guardado exclusivamente como secreto `ALERT_GPS_DATABASE_URL`. No debe usar `SUPABASE_DB_URL` como identidad de ejecución porque corresponde a una conexión privilegiada amplia. El borrador no contiene contraseña: después de una autorización de instalación, se generará una contraseña aleatoria fuera del repositorio, se asignará al rol por un canal administrativo seguro y se guardará el DSN completo como secreto de la Edge Function. No incluir credenciales en SQL versionado, GitHub, clientes ni logs.

La conexión directa desde Edge Functions dispone de TLS automático según la documentación actual de Supabase; la conectividad efectiva del rol dedicado, el pool/driver elegido y el secreto deben probarse antes de habilitar el endpoint. El rol SECURITY DEFINER y el rol de conexión no se fusionan.

**Verificación CI (commit `b5595ae`):** PostgreSQL 17.12 efímero aprobó la suite SQL y la concurrencia ejecutada como `alert_gps_ingest`: un resultado `accepted`, uno `duplicate`, un incidente, un evento, dos claims y dos recibos. Los controles de navegador, directorio, identidad y aislamiento también finalizaron SUCCESS. Esto valida el borrador en CI, no en el proyecto Supabase remoto.

## JWK
El esquema admite únicamente JWK pública EC/P-256 con `kty`, `crv`, `x`, `y`; rechaza propiedades adicionales, lo que excluye `d` y demás material privado. El parser criptográfico de la Edge Function debe importar la clave y validar el punto de curva. El registro no confía en JWK enviada por el emisor.

## Alcance intencionalmente excluido
M001 no crea bucket, no transfiere fotos, no publica mapa, no enruta por CP/centroides, no crea outbox sin consumidor definido, no almacena descripción, correo, DNI, teléfono ni coordenadas exactas. El incidente nuevo queda en `received` y `needs_review`. La derivación territorial y los adjuntos requieren fases y permisos separados.

## Matriz mínima para aprobar el borrador en entorno aislado
1. Emisor suspendido/desconocido: cero claims y cero incidentes.
2. JTI repetida, mismo incidente: `replay_detected`, sin segunda recepción.
3. JTI repetida, incidente distinto: `replay_detected`, sin incidente fantasma.
4. JTI nueva, mismo incidente y mismo hash: `duplicate`, un solo incidente y un evento inicial.
5. JTI nueva, mismo incidente y hash distinto: `idempotency_conflict`, hash original intacto.
6. Dos JTI distintas concurrentes, mismo incidente/hash: un incidente, un evento inicial, dos claims y dos recibos.
7. Dos emisores con igual UUID de incidente: dos incidentes aislados.\n8. Alterar en una escritura interna la combinación emisor/JTI/incidente/hash del recibo: la FK compuesta lo impide.
9. Dos solicitudes concurrentes con la misma JTI: una sola claim; la otra es replay.
10. Fallo forzado entre cada paso: rollback total, sin claim o incidente parcial.
11. anon/authenticated: sin USAGE/SELECT/INSERT/UPDATE/DELETE ni EXECUTE.
12. service_role: SELECT permitido solo para registro/llaves; escritura directa denegada; RPC permitida.
13. JWK con `d`, curva distinta, coordenadas inválidas o propiedades extra: rechazo.
14. Data API: `alert_gps_private` no expuesto antes y después; verificar configuración y grants efectivos.
15. Logs y respuestas: sin token, JWS, cuerpo, PII, coordenadas ni referencias privadas.
16. Transferencia de propiedad: un actor NOLOGIN no superusuario puede transferir un objeto al rol dedicado con concesiones temporales; después no queda membresía SET ni permiso CREATE para el propietario. En el modelo Supabase solo permanece la membresía ADMIN inmutable del bootstrap superuser, sin SET ni INHERIT.

## Hallazgos cerrados en el diseño
- SQL-01: identidad compuesta emisor/incidente.
- SQL-02: FK compuestas en recibos y eventos.
- SQL-03: JWK limitada a clave pública EC P-256.
- SQL-04: historial append-only y sin grants directos de escritura al backend.
- SQL-05: claim JTI + incidente + recibo + evento en una única RPC transaccional.
- SQL-06: validaciones básicas y límites heredados del contrato; límites de dominio aún no definidos no se inventan.

## Condiciones aún necesarias antes de ejecución
1. CI PostgreSQL 17 + verificador ES256 del borrador V2.4: SUCCESS en commit `dbf37fc`; repetir si cambia SQL o pruebas.
2. Probar en un proyecto Supabase desechable/aislado que el rol real de migración puede crear el rol dedicado BYPASSRLS y ejecutar la concesión/revocación temporal; no basta la prueba PostgreSQL genérica.
3. Confirmar que el esquema privado no está expuesto por Data API.
4. Verificar propietario efectivo de la función, grants efectivos, privilegios heredados y políticas.
5. Ejecutar matriz de concurrencia/rollback en proyecto aislado gratuito, nunca en producción ni Tafí.
6. Confirmar backup restaurable, plan de rollback, aprobación legal y autorización explícita.
7. Implementar y probar la Edge Function real; este SQL no despliega ni crea el endpoint.

**Conclusión:** la transferencia de propiedad y el preflight de membresía bootstrap están corregidos en el borrador V2.4. La prueba aislada PostgreSQL 17 y el verificador ES256 finalizaron SUCCESS en GitHub Actions (run `52821634251`, commit `dbf37fc`). La compatibilidad con el rol de migración Supabase sigue pendiente; no se declara SQL ejecutable ni ALERTA GPS listo para producción. No se ejecutó SQL ni se modificó Supabase/Vercel.
