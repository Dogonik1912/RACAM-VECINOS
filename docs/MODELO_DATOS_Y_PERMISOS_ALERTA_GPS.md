# RACAM — Diccionario de datos y matriz de permisos de ALERTA GPS

Fecha: 30 de diciembre de 2026  
Estado: diseño lógico y de autorización; no es SQL ejecutable.

## 1. Principios

- Una alerta tiene un único `incident_id` UUID, creado por el backend de origen.
- El proyecto comunitario de origen es custodio del expediente privado.
- RACAM Argentina mantiene una proyección nacional de coordinación, no una copia del padrón o expediente comunitario.
- Las operaciones de escritura y derivación pasan por Edge Functions/backend con autorización en servidor.
- RLS permanece deny-by-default para acceso directo de `anon` y `authenticated`; las políticas concretas se agregan solo después de pruebas.
- Los roles nacionales y comunitarios se verifican en tablas/claims protegidos, nunca en `user_metadata` ni en parámetros del navegador.

## 2. Modelo lógico por ámbito

### 2.1 Proyecto comunitario de origen

| Entidad lógica | Campos principales | Clasificación |
|---|---|---|
| `community_alert_incidents` | `incident_id`, `created_by_auth_user_id`, `category_code`, `description`, `exact_latitude`, `exact_longitude`, `accuracy_meters`, `location_method`, `created_at`, `local_status`, `privacy_notice_version`, `consented_at` | Expediente privado |
| `community_alert_attachments` | `attachment_id`, `incident_id`, `private_storage_path`, `media_type`, `byte_size`, `sha256`, `processing_status`, `created_at` | Archivo privado |
| `community_alert_delivery_outbox` | `id`, `incident_id`, `event_version`, `payload_hash`, `attempt_count`, `next_attempt_at`, `last_result`, `delivered_at` | Cola técnica privada |
| `community_alert_audit` | `id`, `incident_id`, `actor_auth_user_id`, `action`, `result`, `created_at` | Auditoría inmutable |

La identidad del vecino se mantiene exclusivamente en Auth y en el expediente del proyecto comunitario de origen. El contrato nacional 1.1.0 no transmite correo ni identidad. No crear campos ni tablas nacionales para identidad del denunciante en esta etapa; cualquier excepción requiere contrato versionado separado y aprobación expresa.

### 2.2 Proyecto nacional RACAM Argentina

| Entidad lógica | Campos principales | Clasificación |
|---|---|---|
| `alert_community_keys` | `community_id`, `key_id`, `public_key`, `algorithm`, `valid_from`, `valid_to`, `revoked_at` | Secreto público técnico; solo backend administra |
| `community_territory_mappings` | `id`, `community_id`, `georef_entity_type`, `georef_id`, `province_georef_id`, `department_georef_id`, `coverage_mode`, `status`, `valid_from`, `valid_to`, `verified_by`, `verified_at`, `evidence_source` | Administración territorial |
| `alert_incidents` | `incident_id`, `issuer_community_id`, `destination_community_id`, `category_code`, `public_description_candidate`, `public_area_label`, `status`, `created_at`, `updated_at` | Coordinación nacional mínima; sin identidad ni coordenadas exactas |
| `alert_deliveries` | `id`, `issuer_community_id`, `jti`, `incident_id`, `payload_hash`, `received_at`, `validation_result` | Seguridad/idempotencia |
| `alert_routing_events` | `id`, `incident_id`, `from_community_id`, `to_community_id`, `actor_auth_user_id`, `reason`, `created_at`, `destination_acknowledged_at` | Auditoría de derivación |
| `alert_public_media` | `id`, `incident_id`, `public_derivative_id`, `sanitization_status`, `moderation_status`, `created_at` | Solo referencia interna a derivado aprobado; nunca ruta privada expuesta |
| `alert_audit_log` | `id`, `incident_id`, `actor_auth_user_id`, `action`, `scope`, `reason`, `created_at` | Auditoría append-only |

El esquema físico debe separar columnas/tablas sensibles para evitar que una consulta del mapa pueda seleccionar accidentalmente correo o coordenadas precisas. La vista/API pública debe ser una proyección allowlist, nunca `SELECT *`.

### 2.3 Proyecto comunitario destino

Una vez que acepta una derivación, el proyecto destino mantiene una proyección operativa local con clave única `incident_id`, categoría, descripción necesaria, ubicación de trabajo, adjuntos autorizados y estado local. No crea una segunda identidad del incidente ni recibe el expediente de registro del vecino.

## 3. Matriz de permisos propuesta

| Actor | Crear alerta | Ver expediente completo | Ver ubicación exacta | Derivar/reasignar | Ver correo denunciante | Ver mapa público |
|---|---:|---:|---:|---:|---:|---:|
| Anónimo | No | No | No | No | No | Sí, solo proyección pública |
| Vecino autenticado | Sí, solo mediante backend | Solo su propio reporte según UX aprobada | Solo su reporte, si la UX lo requiere | No | No | Sí |
| Admin comunitario de origen | No por cuenta de terceros | Sí, solo en su comunidad y según función | Solo si lo requiere su función | Solicita revisión nacional | No por defecto | Sí |
| Admin comunitario destino | No | Solo proyección recibida | Solo precisión necesaria para actuar | No | No | Sí |
| Admin nacional de revisión | No | No accede al formulario/expediente comunitario completo | No; la ubicación operativa se transfiere directamente desde origen al destino autorizado | Sí | No | Sí |
| Backend comunitario | Sí, tras validar sesión y reglas | Solo su proyecto | Sí | Emite eventos autenticados | Mantiene identidad solo en el proyecto de origen; no la incluye en el evento nacional | No aplica |
| Backend nacional | Recibe proyección firmada | No accede al proyecto privado comunitario | Procesamiento transitorio para routing; no persistencia nacional exacta en Etapa A | Sí | No recibe ni persiste identidad/correo | Publica solo allowlist |

La tabla expresa el mínimo privilegio propuesto. Cada acción administrativa debe validarse en servidor; ocultar controles en interfaz no es autorización.

## 4. Separación pública/privada

### Mapa público

Puede exponer solo:
- identificador público no sensible o referencia opaca;
- fecha/hora según política;
- categoría;
- descripción previamente moderada;
- estado publicable;
- localidad o área generalizada;
- fotografías derivadas, sanitizadas y aprobadas.

Nunca exponer:
- correo, nombre, DNI, teléfono o domicilio;
- coordenadas exactas;
- IDs internos de Auth;
- rutas de Storage privadas, URLs firmadas o tokens;
- texto original no moderado;
- EXIF/GPS o metadatos ocultos.

### Historial administrativo nacional

El contrato 1.1.0 excluye identidad y correo. El historial nacional no almacena esos datos. Una excepción requiere contrato separado, finalidad y base jurídica documentadas, aviso, retención, responsables y permisos auditados.

## 5. Restricciones e invariantes de base de datos

1. `incident_id` es PK/unique en la nación; `(issuer_community_id, incident_id)` es único en entregas.
2. `(issuer_community_id, jti)` es único y se consume atómicamente.
3. El registro territorial verificado no puede tener solapamientos automáticos ambiguos en una misma vigencia.
4. Un incidente solo tiene un destino actual; cada cambio genera evento histórico inmutable.
5. Un archivo pertenece a un incidente y no puede cambiar de propietario mediante manipulación de ruta.
6. Una proyección pública se genera desde campos allowlist y nunca lee datos sensibles.
7. La eliminación de incidente no elimina la auditoría; debe aplicar política de retención aprobada.
8. Toda transferencia debe tener emisor, receptor, propósito, incidente, vencimiento y uso único.
9. Un fallo de Georef o de transferencia nunca debe descartar el incidente original; queda en cola/revisión.
10. No se permite una clave service-role compartida entre proyectos.

## 6. Pruebas obligatorias antes de escribir migraciones

- Matriz completa de roles, incluyendo usuario de comunidad A intentando leer/actualizar datos de comunidad B.
- Usuario autenticado intentando insertar directamente y saltarse la Edge Function.
- Admin local intentando consultar correo nacional o coordenadas no necesarias.
- Admin nacional intentando acceder a formularios o registros comunitarios.
- Consulta pública intentando seleccionar columnas sensibles.
- Dos eventos concurrentes con mismo `jti` y con mismo `incident_id`.
- Reasignación repetida, respuesta HTTP perdida y reintento del emisor.
- Transferencia de adjunto vencida, repetida, revocada o dirigida a comunidad incorrecta.
- Pruebas de borrado, retención y auditoría inmutable.
- Pruebas de mapas, cachés, logs, exportaciones y respuestas de error para detectar filtraciones.

## 7. Dependencias aún abiertas

- Aprobación legal de aviso, base jurídica, transferencia y retención.
- Plazos de conservación por comunidad.
- Política de acceso del vecino a su propio reporte.
- Confirmación del proyecto Supabase nacional independiente y capacidad disponible.
- Definición de escaneo/re-codificación de imágenes y límites de archivos.
- Revisión física del esquema, índices, grants, RLS y Storage policies contra el proyecto nacional real.
- Pruebas del grant, tickets de adjuntos y acuse firmados definidos en `docs/CONTRATO_TRANSFERENCIA_COMUNIDADES_ALERTA_GPS_V1.md`.

## 8. Estado

Este diccionario y matriz no son migraciones SQL ni políticas aplicables. No crean tablas, funciones, vistas, buckets, claves o pantallas. No cambian Supabase, Auth, Storage, Vercel ni las aplicaciones desplegadas.


## Aclaración de privacidad — decisión previa a persistencia

La arquitectura no debe interpretar las menciones anteriores al correo verificado como autorización automática para transferirlo o almacenarlo en RACAM Argentina. El valor por defecto es no compartir ni replicar identidad del denunciante entre proyectos. Cualquier excepción requiere aprobación expresa documentada de finalidad, aviso al usuario, base jurídica, retención, responsables y permisos de acceso auditados. El mapa y las bandejas operativas ordinarias nunca muestran correo ni otros datos personales. Esta aclaración no modifica el prototipo, el contrato firmado ni la base de datos: es una condición de diseño pendiente.


## Armonización con contrato operativo 1.1.0

La identidad del denunciante no se transfiere ni se persiste en RACAM Argentina. Las coordenadas exactas y la descripción sí llegan transitoriamente al receptor según el contrato 1.1.0 para su procesamiento; no se autoriza su persistencia nacional en Etapa A. Los originales fotográficos permanecen en Storage privado de origen. Cualquier transferencia operativa al destino requiere contrato S2S separado, autorización de un solo uso y aprobación explícita. Esta regla prevalece sobre menciones históricas incompatibles.


## Referencia de custodia

Consultar `docs/CUSTODIA_COORDENADAS_Y_FOTOGRAFIAS_ALERTA_GPS.md` para el flujo de procesamiento transitorio de coordenadas/descripción, custodia de originales, autorización de transferencia al destino, derivados públicos y pruebas de retención. Este diseño no habilita persistencia ni despliegue.
