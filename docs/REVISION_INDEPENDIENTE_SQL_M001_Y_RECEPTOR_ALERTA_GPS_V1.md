# ALERTA GPS — revisión independiente estática de M001 V2 y receptor v1

Fecha: 30 de diciembre de 2026  
Rama revisada: `main`  
Commit base revisado: `427ef0d3e1c165cccde9d28a2f4342303670d82d`  
Correcciones posteriores: borrador M001 V2.4; prueba de handoff no-superusuario y control de membresía bootstrap; CI SQL run `52821634251` SUCCESS (commit `dbf37fc`)  
Alcance: lectura estática de SQL M001 V2, pruebas SQL, receptor criptográfico local y adaptador HTTP de laboratorio.  
Estado: **revisión documental; no es auditoría externa certificada ni autorización de despliegue**.

## Resultado ejecutivo

El diseño tiene controles valiosos: identidad compuesta emisor/incidente, claim único de JTI, recibos vinculados por FK compuesta, transacción atómica, RLS forzado, revocación explícita de EXECUTE y separación del receptor local respecto de producción.

La revisión encontró un bloqueo en la transferencia de propiedad y una brecha entre lo que demuestra CI y lo que se necesita demostrar en Supabase. El bloqueo de diseño REV-01 se corrigió en el borrador V2.4 y se añadió una prueba de la secuencia temporal de permisos. La compatibilidad con el rol real de migración de Supabase sigue sin demostrarse; M001 **continúa no ejecutable** hasta completar esa aceptación.

## Hallazgos

### REV-01 — Transferencia de propiedad del esquema
**Estado: corrección aplicada en borrador V2.4; aceptación Supabase pendiente.**

La versión inicial concedía solo `USAGE` al propietario dedicado y no preparaba los requisitos de `ALTER ... OWNER TO`. PostgreSQL 17 exige que el nuevo propietario tenga `CREATE` en el esquema y que el ejecutor pueda hacer `SET ROLE` al nuevo propietario. Además, Supabase documenta que `postgres` no es superusuario; PostgreSQL concede automáticamente al creador no-superusuario una membresía ADMIN del rol recién creado con SET e INHERIT desactivados. El preflight anterior rechazaba esa membresía legítima, por lo que el borrador podía abortar en Supabase aunque pasara CI.

**Corrección incorporada:** el borrador ahora distingue el rol creado en esa misma transacción del rol preexistente. Para un rol nuevo permite únicamente la membresía automática exacta (creador como miembro, ADMIN=true, SET=false, INHERIT=false); para uno preexistente exige cero membresías. El rol se crea con `NOLOGIN NOINHERIT BYPASSRLS`; los demás atributos privilegiados quedan en sus valores predeterminados restrictivos y se comprueban, sin ejecutar `ALTER ROLE`, que exigiría superusuario para cambiar ciertos atributos. Después se concede temporalmente una segunda membresía propia con `SET=true`, se transfiere la propiedad y se revoca esa membresía temporal junto con `CREATE`. PostgreSQL conserva la membresía ADMIN creada por el bootstrap superuser: no puede ser eliminada ni modificada por el creador CREATEROLE, pero mantiene `SET=false` e `INHERIT=false`. Por eso el borrador exige que el creador sea exactamente el rol administrativo confiable `postgres`. También rechaza objetos preexistentes ajenos al borrador.

Se añadió una prueba CI con actor NOLOGIN, no-superusuario, CREATEROLE y BYPASSRLS. La prueba crea el rol dedicado desde ese actor, comprueba la membresía ADMIN automática de PostgreSQL, la convierte temporalmente en SET=true, transfiere una tabla y una función y verifica que esa membresía temporal y el permiso `CREATE` se revocan. También verifica que solo persiste la membresía ADMIN automática del bootstrap superuser con `SET=false` e `INHERIT=false`, y que no se requiere `ALTER ROLE`. Esta prueba valida la secuencia de privilegios de PostgreSQL, pero **no demuestra** que el rol de migración de un proyecto Supabase pueda crear el rol BYPASSRLS, otorgarse SET ROLE ni ejecutar toda la migración. Esa aceptación sigue pendiente en un proyecto desechable aislado.

La cuenta `postgres` de Supabase no es superusuario; no se debe inferir compatibilidad con Supabase a partir de una suite ejecutada como superusuario PostgreSQL.

### REV-02 — La prueba CI no demuestra compatibilidad de privilegios con Supabase
**Severidad: alta; bloqueo de aceptación.**

La suite crea roles y comprueba atributos, membresías y RLS en PostgreSQL efímero. Eso valida el comportamiento del SQL en ese laboratorio, pero no demuestra:
- qué rol ejecutará la migración en Supabase;
- si ese rol puede crear el rol dedicado y asignarle BYPASSRLS;
- si puede transferir la propiedad bajo las reglas de membresía y `SET ROLE`;
- qué privilegios heredados y ACL preexistentes existen realmente en el proyecto;
- si el esquema queda fuera de los schemas expuestos por Data API.

**Corrección requerida:** agregar una prueba de aceptación de privilegios que reproduzca el actor y las restricciones de Supabase en un proyecto desechable/aislado. Luego revisar catálogo de roles, membresías, ACL y exposición Data API en ese mismo entorno. No hacer esta prueba en producción ni en Tafí.

### REV-03 — El receptor HTTP sigue siendo deliberadamente no operativo
**Severidad: informativo, pero bloquea producción.**

El adaptador HTTP valida método, Content-Type, tamaño, Authorization y estructura/firma; tras una verificación criptográfica correcta devuelve `503 temporary_failure`. No persiste incidentes, no consume JTI de forma durable y no emite recibos. El `Set` en memoria del prototipo no ofrece protección durable ni concurrente.

Esto es correcto para un laboratorio que evita aceptar falsamente reportes, pero no es una recepción nacional implementada. No cambiar el 503 por 2xx hasta conectar una transacción durable y probarla.

### REV-04 — La RPC no es un verificador criptográfico
**Severidad: alta; requisito de integración.**

`receive_alert_v1` recibe slug, UUID, JTI, hash y categoría. No recibe ni verifica JWS, `kid`, firma ES256, audiencia, expiración o hash de bytes HTTP. Su seguridad depende de que solo la Edge Function nacional, después de completar toda la verificación, pueda invocarla con la credencial privilegiada.

**Corrección requerida:** implementar una única ruta de backend autenticada que valide emisor y clave por `iss + kid`, vigencia/revocación, firma JOSE ES256, claims, hash de bytes exactos y contrato JSON antes de invocar la RPC. No exponer el schema privado ni la RPC al navegador o a usuarios finales.

### REV-05 — Validación de claves JWK repartida entre SQL y receptor
**Severidad: media; requiere prueba de integración.**

Los CHECK SQL restringen forma, curva declarada y campos de la JWK, pero no prueban matemáticamente que el punto pertenezca a P-256. El receptor importa la JWK con el runtime criptográfico, que es el lugar adecuado para completar esa validación. Los tests SQL usan coordenadas sintéticas y solo prueban restricciones de forma.

**Corrección requerida:** añadir vectores de integración con claves P-256 reales: clave válida, punto inválido/no importable, coordenadas no canónicas, clave privada con `d`, rotación con solapamiento, revocación inmediata e invalidación de caché. Mantener separada la afirmación “JWK con forma válida en SQL” de “clave criptográficamente válida”.

## Controles que sí aparecen en el código revisado

- Clave de negocio compuesta `issuer_community_id + incident_id`.
- JTI única por emisor y reclamo de JTI antes de crear efectos del incidente.
- FK compuesta entre claim, recibo e incidente.
- Conflicto de idempotencia sin sobrescribir el hash original.
- Un solo evento inicial en creación; reintentos idénticos no reabren ni duplican el evento.
- RLS ENABLE + FORCE en las seis tablas.
- Sin acceso directo de escritura para `anon`, `authenticated` o `service_role`; escritura operativa por RPC.
- RPC con `SECURITY DEFINER`, `search_path` fijado y EXECUTE restringido.
- El receptor local rechaza algoritmos/headers no admitidos, JWK privada, clave fuera de vigencia/revocada, firma incorrecta y hash de cuerpo distinto.
- El adaptador HTTP no confirma una recepción que no persiste.

Estos controles no sustituyen la prueba de privilegios real en Supabase ni la revisión de un especialista independiente.

## Plan de cierre ordenado

1. CI PostgreSQL 17, verificador ES256 y prueba de transferencia no-superusuario: SUCCESS en run `52821634251` (commit `dbf37fc`). Repetir al modificar SQL/pruebas.
2. Preparar una prueba aislada que reproduzca el rol real de migración Supabase; verificar creación de rol BYPASSRLS, membresías SET, grants, RLS y Data API.
3. Completar vectores criptográficos de integración y revisar la futura Edge Function.
4. Demostrar backup y restauración, definir rollback y cerrar aprobación legal/privacidad.
5. Solicitar autorización específica antes de cualquier cambio en Supabase o despliegue.

## Fuentes técnicas consultadas

- PostgreSQL 17, privilegios y transferencia de propiedad: https://www.postgresql.org/docs/17/ddl-priv.html
- PostgreSQL 17, ALTER TABLE y requisitos del nuevo propietario: https://www.postgresql.org/docs/17/sql-altertable.html
- PostgreSQL 17, GRANT y opciones SET/INHERIT de membresía: https://www.postgresql.org/docs/17/sql-grant.html
- Supabase, roles PostgreSQL y privilegios del rol `postgres`: https://supabase.com/docs/guides/database/postgres/roles
- Supabase, SECURITY DEFINER y BYPASSRLS: https://supabase.com/docs/guides/database/postgres/row-level-security

## Decisión

**M001 V2 continúa como borrador no ejecutable.** No se ejecutó SQL, no se modificó Supabase ni Vercel, no se desplegó el receptor y no se modificó RACAM VECINOS — Tafí del Valle.


## Actualización de cobertura criptográfica verificada en el repositorio

Al revisar el estado actual de `main` el 30 de diciembre de 2026, se confirmó que `prototypes/alert-gps-ingest/receiver.test.mjs` ya incluye vectores locales con pares ES256 P-256 generados efímeramente por Node.js:

- rotación controlada con solapamiento entre dos `kid`;
- rechazo de la clave anterior tras revocación, manteniendo válida la nueva;
- aislamiento del mismo `kid` entre emisores distintos;
- rechazo de JWK con material privado `d`, curva distinta, propiedades adicionales, coordenadas mal codificadas o longitud no canónica;
- rechazo de un punto P-256 correctamente codificado pero fuera de la curva.

Estas pruebas cubren los casos criptográficos locales indicados en REV-05 para el verificador Node.js. **No** prueban la importación de claves en el runtime Deno de Supabase, la propagación/invalidez de caché de una Edge Function, el almacenamiento real del registro de claves ni la integración con la RPC. Tampoco sustituyen la prueba de aceptación de privilegios del rol real de migración Supabase.

Por tanto, REV-05 queda cubierto a nivel de pruebas unitarias locales para el verificador actual; la integración productiva y la aceptación Supabase siguen bloqueadas. El siguiente trabajo técnico útil requiere un entorno Supabase desechable/aislado y una implementación Edge Function revisable, sin desplegarla en producción.


## Addendum — receptor Edge nacional implementado en fuente (30-12-2026)

Esta actualización complementa y sustituye únicamente la parte de REV-03 que describía el antiguo adaptador HTTP de laboratorio como el único receptor disponible. Desde entonces se incorporó en `main` la función fuente `supabase/functions/national-alert-ingest/`:

- `index.ts`: endpoint POST JSON, límite de cuerpo, consulta de emisor/clave en el registro privado, verificación criptográfica antes de invocar la RPC y emisión de recibo firmado.
- `protocol.mjs`: verificación ES256, claims exactos, vigencia/revocación de clave, hash SHA-256 de los bytes originales y firma ES256 del recibo.
- `protocol.test.mjs`: pruebas locales del protocolo y firma de recibo.
- `supabase/config.toml`: `verify_jwt = false` solo para este endpoint máquina-a-máquina; la autenticación obligatoria es el JWS ES256 validado por la función.

El workflow de calidad del commit `5a287da7b44161ffbc237ee5009216fe4f897ab8` terminó SUCCESS (run `52876030672`): pruebas del receptor local, pruebas del protocolo Edge, controles de arquitectura/aislamiento y navegador/accesibilidad. Esto confirma fuente y pruebas Node.js, **no** compatibilidad de ejecución Deno/Supabase ni conectividad real con PostgreSQL/Supavisor.

### Estado actualizado de REV-03

La implementación Edge ya no es solo el adaptador de laboratorio que devuelve 503: la fuente intenta completar el flujo durable mediante `receive_alert_v1`. Sin embargo, permanece cerrada de forma segura mientras falte `ALERT_GPS_DATABASE_URL`, `ALERT_GPS_RECEIPT_KID` y `ALERT_GPS_RECEIPT_PRIVATE_JWK`; no se han configurado secretos ni desplegado la función. No debe considerarse receptor operativo ni aceptar tráfico real todavía.

### Bloqueos que permanecen

1. Ejecutar `deno check`/validación equivalente del entrypoint con el runtime objetivo y una prueba de integración controlada en un entorno aislado.
2. Completar la aceptación del SQL M001 bajo el rol real de migración de Supabase; la suite PostgreSQL efímera no la sustituye.
3. Revisar la conectividad TLS y el pooler con el rol dedicado `alert_gps_ingest`, sin usar `service_role` ni `SUPABASE_DB_URL`.
4. Configurar claves y secretos, aplicar SQL y desplegar solo después de autorización explícita; no hacerlo en producción ni en Tafí por defecto.

No se realizaron cambios en Supabase, Vercel ni Tafí. No se crearon credenciales, secretos ni recursos pagos.
