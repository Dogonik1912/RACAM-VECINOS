# ALERTA GPS — revisión independiente estática de M001 V2 y receptor v1

Fecha: 30 de diciembre de 2026  
Rama revisada: `main`  
Commit revisado: `363aa64750fa88ee6dba086900d30b01697091b3`  
Alcance: lectura estática de SQL M001 V2, pruebas SQL, receptor criptográfico local y adaptador HTTP de laboratorio.  
Estado: **revisión documental; no es auditoría externa certificada ni autorización de despliegue**.

## Resultado ejecutivo

El diseño tiene controles valiosos: identidad compuesta emisor/incidente, claim único de JTI, recibos vinculados por FK compuesta, transacción atómica, RLS forzado, revocación explícita de EXECUTE y separación del receptor local respecto de producción.

La revisión encontró un bloqueo concreto en la transferencia de propiedad del borrador SQL y una brecha entre lo que demuestra CI y lo que se necesita demostrar en Supabase. Por eso M001 V2 **no debe ejecutarse ni declararse listo** hasta resolver y volver a probar estos puntos.

## Hallazgos

### REV-01 — Bloqueo en la transferencia de propiedad del esquema
**Severidad: bloqueante para ejecutar el borrador tal como está.**

El borrador concede a `alert_gps_rpc_owner` solamente `USAGE` sobre `alert_gps_private`, pero luego transfiere a ese rol la propiedad de seis tablas y de la función. PostgreSQL 17 exige que el nuevo propietario tenga `CREATE` sobre el esquema y que el rol ejecutor pueda hacer `SET ROLE` al nuevo propietario (salvo ejecución como superusuario). El SQL no prepara explícitamente esas condiciones.

La cuenta `postgres` de Supabase tiene privilegios administrativos, pero no es superusuario. Por tanto, no se puede inferir que una migración que pasa en CI bajo un rol privilegiado equivalente a superusuario vaya a pasar en el proyecto Supabase.

**Corrección requerida antes de cualquier ejecución:** diseñar una secuencia controlada de privilegios temporales para la transferencia de propiedad, comprobar la capacidad real de `SET ROLE` del ejecutor en un proyecto aislado Supabase y retirar `CREATE` al rol propietario inmediatamente después. No añadir membresías permanentes ni dejar al propietario capacidad de crear objetos. La prueba debe ejecutarse con el mismo tipo de rol y restricciones del entorno destino, no solo con un superusuario PostgreSQL genérico.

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

1. Corregir REV-01 en un nuevo borrador SQL, sin ejecutar migraciones.
2. Repetir tests PostgreSQL y concurrencia con pruebas específicas de transferencia de propietario.
3. Preparar una prueba aislada que reproduzca el rol real de migración Supabase; verificar roles, membresías, grants, RLS y Data API.
4. Completar vectores criptográficos de integración y revisar la futura Edge Function.
5. Demostrar backup y restauración, definir rollback y cerrar aprobación legal/privacidad.
6. Solicitar autorización específica antes de cualquier cambio en Supabase o despliegue.

## Fuentes técnicas consultadas

- PostgreSQL 17, privilegios y transferencia de propiedad: https://www.postgresql.org/docs/17/ddl-priv.html
- PostgreSQL 17, ALTER TABLE y requisitos del nuevo propietario: https://www.postgresql.org/docs/17/sql-altertable.html
- Supabase, roles PostgreSQL y privilegios del rol `postgres`: https://supabase.com/docs/guides/database/postgres/roles
- Supabase, SECURITY DEFINER y BYPASSRLS: https://supabase.com/docs/guides/database/postgres/row-level-security

## Decisión

**M001 V2 continúa como borrador no ejecutable.** No se ejecutó SQL, no se modificó Supabase ni Vercel, no se desplegó el receptor y no se modificó RACAM VECINOS — Tafí del Valle.
