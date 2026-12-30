# RACAM — Propuesta de esquema SQL y plan de migraciones para ALERTA GPS

Fecha: 30 de diciembre de 2026  
Estado: propuesta de arquitectura de base de datos; no es SQL ejecutable ni autorización de cambio.

## 1. Alcance y separación de proyectos

ALERTA GPS necesita un backend nacional propio y cada comunidad conserva su backend aislado. Esta propuesta describe el **esquema nacional**. No se debe aplicar sobre el proyecto Supabase comunitario existente ni sobre el proyecto que contiene los datos de Tafí del Valle.

El proyecto nacional independiente fue identificado y verificado: `RACAM ARGENTINA`, ref `rmttldhnccirmvxgbmzw`, organización `UNO`, región `sa-east-1`, estado `ACTIVE_HEALTHY`. El proyecto comunitario `RACAM VECINOS` (`xmkztxreosmcaffrikfd`) permanece separado. La existencia del proyecto nacional no constituye autorización para ejecutar SQL ni para modificar Auth, Storage, RLS, claves o Edge Functions. No copiar ni migrar registros de vecinos y no compartir `service_role` entre proyectos.

El backend nacional recibe únicamente el evento autenticado y los datos mínimos de coordinación definidos en el contrato. El expediente privado permanece en el proyecto comunitario de origen.

## 2. Organización de esquemas

Propuesta inicial:
- `public`: exclusivamente la vista/proyección pública mínima del mapa y, si se decide, catálogos públicos no sensibles.
- `private`: tablas operativas nacionales, datos de auditoría, datos restringidos del denunciante, registro de comunidades/llaves, outbox y entregas.
- `auth` y `storage`: servicios administrados de Supabase; no modificar su configuración hasta contar con proyecto nacional confirmado.

El esquema `private` no debe estar expuesto por Data API. Además, revocar grants innecesarios y aplicar RLS como defensa en profundidad. La separación de esquema no reemplaza permisos SQL ni RLS.

Las vistas públicas deben construirse con allowlist explícita de columnas y usar `security_invoker = true` cuando corresponda; nunca seleccionar `*` ni depender de que la interfaz oculte campos sensibles.

## 3. Entidades lógicas propuestas

### 3.1 `private.alert_incidents` — registro nacional canónico

Campos propuestos:
- `incident_id uuid primary key`: ID lógico estable generado por el backend de origen.
- `issuer_community_id uuid`: referencia al emisor nacional registrado.
- `current_destination_community_id uuid null`: único destino vigente.
- `status text`: estado validado por catálogo/constraint.
- `routing_outcome text`: usar valores canónicos `verified_unique_match`, `needs_review`, `no_active_community` o `destination_unavailable`; los motivos específicos (baja precisión, ambigüedad, Georef no disponible) se registran como códigos separados de motivo, no como estados.
- `category_code text`, `description_public_candidate text`: candidato sujeto a moderación; no publicar directamente.
- No incluir columnas `latitude_exact`/`longitude_exact` en Etapa A. El contrato 1.1.0 transmite coordenadas al receptor para procesamiento transitorio de routing; la nación persiste solo mapping verificado y área generalizada. Cualquier retención exacta requiere aprobación independiente.
- `territory_resolution jsonb`: IDs Georef verificados y versión de mapping, sin confiar en datos enviados por cliente.
- `created_at timestamptz`, `received_at timestamptz`, `updated_at timestamptz`.
- `source_payload_hash bytea`: integridad de la entrega, nunca credenciales.

Decisión de Etapa A: no persistir coordenadas exactas en RACAM Argentina. El contrato 1.1.0 las entrega al receptor para procesamiento transitorio; la base nacional conserva únicamente mapping verificado y área generalizada. Cualquier excepción exige decisión técnica, legal y de retención independiente.

### 3.2 `private.alert_incident_events` — historial append-only

- `event_id uuid primary key`, `incident_id uuid`, `event_type text`, `from_status text null`, `to_status text`, `actor_type text`, `actor_id uuid null`, `community_id uuid null`, `reason_code text null`, `reason_note text null`, `created_at timestamptz`, `correlation_id uuid null`.
- Inserción solo desde backend autorizado.
- No permitir UPDATE/DELETE a roles de aplicación.
- Los eventos no deben copiar el correo, DNI, teléfono, domicilio, tokens, coordenadas exactas ni texto privado del formulario.
- El borrado de un incidente no borra los eventos; retención y borrado legal requieren política aprobada y procedimiento separado.

### 3.3 `private.alert_community_registry` — registro de emisores y destinos

- ID interno, slug, nombre público, estado operativo, referencia de comunidad, endpoint lógico permitido, fecha de alta/baja.
- La clave pública ES256 activa y sus metadatos `kid`, vigencia, estado y fechas de rotación/revocación se gestionan como material público.
- La clave privada nunca se guarda en esta tabla ni en el repositorio.
- El registro de comunidad no debe contener secretos ni claves service-role.

### 3.4 `private.alert_community_keys` — ciclo de vida de claves públicas

- Comunidad/emisor, `kid`, algoritmo fijo ES256, clave pública/JWK validada, `not_before`, `not_after`, `revoked_at`, estado.
- Permitir rotación con solapamiento controlado; rechazar clave revocada o fuera de vigencia.
- Las operaciones de alta/rotación/revocación quedan auditadas.
- La confianza en el emisor se obtiene del registro nacional, nunca de una clave suministrada en el evento entrante.

### 3.5 `private.alert_event_receipts` — recepción e idempotencia

- `receipt_id uuid primary key`, `issuer_community_id uuid`, `incident_id uuid`, `jti text`, `payload_sha256 bytea`, `received_at timestamptz`, `result_code text`.
- Unique `(issuer_community_id, jti)`.
- Unique `(issuer_community_id, incident_id)` para la entrega lógica inicial.
- La inserción de receipt, consumo de JTI y alta/actualización de incidente deben ser atómicas.
- Mismo incidente y mismo hash: devolver resultado idempotente.
- Mismo incidente con hash distinto: conflicto y revisión; nunca sobrescribir el reporte original.

### 3.6 `private.alert_deliveries` y `private.alert_outbox`

- Una entrega por intento/destino, con incidente, emisor, destino, número de intento, estado, timestamps, código de respuesta no sensible y próximo reintento.
- Outbox transaccional para evitar que un cambio de estado se guarde sin que quede registrada la tarea de entrega.
- Reintentos limitados con backoff y jitter; máximo y ventana se configuran y monitorizan.
- Confirmación del destino vinculada al mismo incidente, destino vigente, versión de evento y JTI único.
- Una confirmación tardía de un destino revocado no modifica el destino actual.

### 3.7 `private.alert_reporter_admin` — propuesta retirada

Esta entidad queda **fuera de Etapa A y no debe crearse**. El contrato 1.1.0 excluye identidad y correo del denunciante. Cualquier futura excepción requiere contrato independiente versionado y aprobación expresa de finalidad, aviso, base jurídica, retención, responsables y permisos auditados.

### 3.8 `private.alert_attachment_transfers` — autorización temporal de adjuntos

- Incidente, archivo opaco, emisor, receptor, propósito, expiración, estado de consumo, fecha de uso y hash del archivo.
- Un solo uso, destino exacto, incidente exacto y vencimiento corto.
- Nunca almacenar URL pública ni token reutilizable.
- Originales en origen; los derivados públicos son copias re-codificadas y sanitizadas.
- No activar transferencia automática hasta aprobación legal/aviso al vecino y revisión de seguridad de Storage.

### 3.9 `private.alert_public_projection` — datos aprobados para mapa

- Identificador público opaco, fecha/hora según política, categoría, texto moderado, estado publicable, localidad/área generalizada, referencias a imágenes sanitizadas y bandera de publicación.
- Sin correo, IDs Auth, domicilio, coordenadas exactas, URL privada, EXIF ni descripción original sin moderar.
- Publicación solo mediante backend/moderación; no hay INSERT/UPDATE público.

## 4. Roles y permisos propuestos

| Actor | Acceso |
|---|---|
| `anon` | Solo SELECT de la proyección pública permitida |
| `authenticated` | Sin acceso directo a tablas operativas; el envío se realiza por backend autenticado |
| Admin de comunidad | No obtiene acceso al proyecto nacional ni a tablas nacionales; administra su propio proyecto |
| Admin nacional de revisión | Acceso por funciones/panel nacional a los datos mínimos autorizados; sin identidad del denunciante ni coordenadas exactas persistidas |
| Worker/Edge Function nacional | Acceso servidor a servidor mínimo para recepción, derivación y moderación |
| Worker comunitario | Solo al proyecto comunitario emisor/destino; nunca a secretos de otro proyecto |

No conceder `service_role` al navegador, aplicación móvil, usuario final ni a otra comunidad. Las funciones privilegiadas deben ser pequeñas, validar actor/ámbito y tener `search_path` fijo. Evitar `SECURITY DEFINER`; si una operación exige ese privilegio, aislarla en esquema no expuesto, limitar EXECUTE y documentar revisión específica.

## 5. Orden de migraciones — solo cuando exista proyecto nacional autorizado

1. **M001 — Foundation**: crear esquema privado, revocar grants por defecto innecesarios, roles técnicos mínimos y extensiones estrictamente requeridas.
2. **M002 — Registry and keys**: registro de comunidades, emisores y claves públicas; sin secretos privados.
3. **M003 — Incident core**: incidentes, catálogo de estados/categorías y restricciones de integridad.
4. **M004 — Receipts and events**: JTI, idempotencia, eventos append-only y transacciones atómicas.
5. **M005 — Routing and outbox**: destinos, entregas, reintentos, confirmación y reasignación serializada.
6. **M006 — Reserved / not in scope**: no crear persistencia nacional de identidad del denunciante bajo contrato 1.1.0. Requiere contrato independiente y aprobación expresa si se reconsidera.
7. **M007 — Attachments**: autorizaciones temporales, metadatos de transferencia y Storage policies; solo tras diseño y aprobación legal.
8. **M008 — Public projection**: vista/proyección pública allowlist y permisos de lectura mínimos.
9. **M009 — RLS and grants audit**: revisión final por tabla, función, vista y operación, más pruebas automatizadas.
10. **M010 — Observability and retention**: métricas sin PII, alertas de cola, límites de retención aprobados y procedimientos de borrado.

Cada migración deberá tener prueba de rollback, revisión de grants y RLS, y ejecutarse primero en staging aislado. No ejecutar todas juntas ni sobre el proyecto comunitario.

## 6. Pruebas SQL y controles de revisión

- Una prueba por tabla y operación: SELECT, INSERT, UPDATE y DELETE, para anon y authenticated.
- Comprobar grants además de políticas RLS; una política no revoca privilegios concedidos.
- Verificar que ninguna tabla privada está expuesta por Data API.
- Verificar que toda vista pública utiliza proyección explícita y no omite RLS por defecto.
- Probar aislamiento entre usuarios y comunidades.
- Probar JTI/idempotencia bajo concurrencia con transacciones reales.
- Probar que UPDATE no permite cambiar emisor, destino, actor o propietario fuera de las funciones autorizadas.
- Probar que la auditoría rechaza UPDATE/DELETE para roles de aplicación.
- Probar que consultas, logs, errores y exportaciones no filtran correo, coordenadas exactas ni referencias privadas.
- Ejecutar `supabase test db`, asesores de seguridad/rendimiento y revisión manual antes de promover.
- Verificar Data API settings del proyecto nacional antes de exponer cualquier tabla/vista.

## 7. Decisiones que bloquean SQL ejecutable

1. Confirmar capacidad/cupo y staging aislado para el proyecto nacional ya identificado (`rmttldhnccirmvxgbmzw`); no usar Tafí como staging.
2. Aprobar base jurídica, aviso al vecino, transferencias intercomunitarias y retención.
3. Mantener la regla Etapa A de no persistir coordenadas exactas; cualquier excepción futura requiere aprobación técnica/legal independiente y contrato versionado cuando cambie el flujo de datos.
4. Confirmar que no se requiere persistencia nacional de identidad; cualquier excepción debe tramitarse como alcance contractual separado.
5. Verificar correspondencias Georef y comunidades activas.
6. Aprobar límites de tamaño/tipo/cantidad de fotos y mecanismo de escaneo/re-codificación.
7. Revisar contrato de confirmación firmado del destino y su rotación de claves.

## 8. Referencias técnicas oficiales

- Supabase RLS: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase Database Views y `security_invoker`: https://supabase.com/docs/guides/database/views
- El diseño aplica el principio de mínimo privilegio: grants y RLS deben revisarse conjuntamente; las vistas no deben asumirse seguras por herencia.

## 9. Estado y límite de esta propuesta

Este archivo sigue siendo una propuesta de esquema y secuencia de migraciones, no una migración ejecutable. El proyecto nacional ya está identificado (`rmttldhnccirmvxgbmzw`), pero no se ejecutó SQL, no se creó otro proyecto, no se modificaron Auth/Storage/RLS, no se generaron secretos y no se desplegaron funciones. Para el inventario vigente y el diseño técnico detallado, consultar `docs/IMPLEMENTACION_TECNICA_BACKEND_NACIONAL_ALERTA_GPS.md`.


## 10. Armonización con decisiones canónicas v1 — 30 de diciembre de 2026

La fuente de verdad funcional es `docs/DECISIONES_CANONICAS_ALERTA_GPS_V1.md`. El estado operativo no debe contener `national_only`: ausencia de comunidad activa se representa como `status = national_review` y `routing_outcome = no_active_community`. Los outcomes de enrutamiento no sustituyen los estados. El contrato de evento limita `attachments` a un máximo de dos elementos y el backend receptor debe rechazar el evento completo si supera el máximo.


## Condición de privacidad vigente — contrato de evento 1.1.0

La tabla/propuesta `private.alert_reporter_admin` queda fuera de la Etapa A y no debe implementarse ni poblarse. El contrato operativo 1.1.0 excluye correo e identidad del denunciante del cuerpo transferido. Cualquier incorporación futura requiere contrato versionado independiente y aprobación documentada de finalidad, aviso, base jurídica, retención, responsables y permisos auditados. No se debe interpretar la propuesta histórica de esta sección como autorización vigente.


## Referencia de custodia

Consultar `docs/CUSTODIA_COORDENADAS_Y_FOTOGRAFIAS_ALERTA_GPS.md` para el flujo de procesamiento transitorio de coordenadas/descripción, custodia de originales, autorización de transferencia al destino, derivados públicos y pruebas de retención. Este diseño no habilita persistencia ni despliegue.
