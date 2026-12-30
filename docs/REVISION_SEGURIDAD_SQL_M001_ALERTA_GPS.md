# Revisión de seguridad del borrador M001 — ALERTA GPS

Fecha: 30 de diciembre de 2026  
Rama: `main`  
Archivo revisado: `docs/sql-drafts/0001_alert_gps_core_foundation_DRAFT.sql`  
Resultado: **NO APROBADO PARA EJECUCIÓN**.

Esta revisión es estática. No se ejecutó SQL, no se consultó ni modificó la base de datos y no se crearon recursos. El archivo continúa siendo un borrador no ejecutable.

## Hallazgos que bloquean la aprobación

### SQL-01 — Idempotencia no alineada con el contrato

El contrato define la identidad de negocio mediante `issuer + incident_id`, pero `alert_incidents.incident_id` es actualmente clave primaria global. La restricción adicional `unique (issuer_community_id, incident_id)` resulta redundante y la clave primaria impone una regla más estricta que el contrato.

**Corrección requerida:** definir explícitamente si `incident_id` es global o pertenece al emisor. Para respetar el contrato vigente, usar clave primaria compuesta `(issuer_community_id, incident_id)` y propagar ambas columnas a recibos, eventos y outbox con claves foráneas compuestas.

### SQL-02 — Recibos no vinculan emisor e incidente

`alert_event_receipts` referencia solamente `incident_id`. La base no impide que un recibo atribuido al emisor A apunte a un incidente perteneciente al emisor B si una función privilegiada comete un error.

**Corrección requerida:** después de resolver SQL-01, usar una FK compuesta `(issuer_community_id, incident_id)` hacia el incidente correspondiente.

### SQL-03 — JWK pública insuficientemente restringida

La columna `public_jwk` acepta cualquier JSON. El borrador no impide almacenar accidentalmente material privado ni restringe explícitamente el tipo de clave a EC/P-256 con coordenadas públicas válidas.

**Corrección requerida:** validar estructura JWK EC/P-256, exigir `kty`, `crv`, `x` e `y`, y rechazar propiedades privadas como `d`, `p`, `q`, `dp`, `dq`, `qi`, `oth` y `k`. La importación criptográfica debe validar además el punto de curva.

### SQL-04 — Historial sin garantía de solo anexado

El borrador concede `UPDATE` y `DELETE` sobre recibos y eventos a `service_role`. Esto permite que un defecto en código privilegiado altere o elimine la evidencia histórica.

**Corrección requerida:** separar permisos por tabla. Recibos y eventos deben ser de solo lectura/inserción para el rol de aplicación; cualquier purga por retención debe usar un procedimiento controlado, auditado y aprobado. No confiar únicamente en RLS frente a `service_role`, que tiene privilegios de bypass.

### SQL-05 — Falta la operación atómica de recepción

Las tablas por sí solas no implementan la garantía de que consumo de JTI, recibo, incidente, evento y outbox se confirmen o reviertan juntos. Tampoco se define la respuesta a concurrencia ni el reintento posterior a un commit cuya respuesta se perdió.

**Corrección requerida:** diseñar una única operación transaccional con constraints de unicidad, comparación del hash original, detección de conflicto y resultado idempotente. No implementar esta operación como una secuencia de llamadas separadas desde Edge Function.

### SQL-06 — Controles de dominio incompletos

Faltan restricciones explícitas para formato/longitud de `key_id`, `community_slug`, `jti`, `event_type`, `result_code` y referencias de actor; también falta decidir política de actualización de `updated_at`.

**Corrección requerida:** cerrar primero el contrato de campos y límites. No inventar límites distintos de los definidos en el contrato. Añadir validaciones y pruebas para cada restricción.

## Controles de despliegue que no resuelve este SQL

- Confirmar que `alert_gps_private` no esté incluido en los esquemas expuestos por Data API, antes y después de cualquier migración.
- Verificar grants efectivos, privilegios heredados y exposición de funciones; no basta con comprobar RLS.
- Las funciones futuras deben tener `search_path` fijo y permisos `EXECUTE` mínimos. Cualquier función privilegiada necesita revisión específica.
- No crear políticas genéricas para `anon` o `authenticated`.
- No guardar PII del denunciante ni coordenadas exactas en esta primera etapa.
- No usar el bucket público institucional para fotografías o evidencia.
- Confirmar backup restaurable, rollback, revisión legal y autorización expresa antes de cualquier escritura persistente.

## Decisión

M001 permanece en `docs/sql-drafts`, fuera de `supabase/migrations`. No ejecutar, no desplegar y no copiar a producción.

Orden recomendado para la siguiente revisión:
1. Resolver identidad compuesta e integridad emisor-incidente.
2. Definir permisos append-only y modelo de claves públicas.
3. Diseñar la transacción de recepción y sus resultados idempotentes.
4. Reescribir el borrador completo y someterlo a una segunda revisión estática.
5. Solo después, preparar pruebas en un entorno aislado gratuito, si existe y está autorizado.

