# RACAM — Implementación técnica del backend nacional de ALERTA GPS

Fecha: 30 de diciembre de 2026  
Estado: diseño técnico preparado sobre infraestructura real; **no aplicado en Supabase ni desplegado**.  
Ámbito: proyecto nacional RACAM Argentina. No modifica RACAM VECINOS – Tafí del Valle.

## 1. Resultado de la verificación de infraestructura

Se verificó nuevamente el proyecto nacional de Supabase:

- Proyecto: `RACAM ARGENTINA`.
- Ref: `rmttldhnccirmvxgbmzw`.
- Estado: `ACTIVE_HEALTHY`; PostgreSQL 17.12, región `sa-east-1`.
- Esquema de aplicación existente: `racam_national`.
- Directorio existente: 22.784 localidades y 23.240 códigos postales en el momento de la consulta.
- Comunidades registradas: 2.
- Migraciones registradas: 7.
- Edge Functions activas: `national-directory` v4 y `national-cms` v5.
- No existen todavía tablas ni Edge Functions de ALERTA GPS en este proyecto.
- Las dos funciones existentes figuran con `verify_jwt=false`. Esto no demuestra por sí solo que sean accesibles sin control: `national-cms` realiza una validación manual de sesión y rol. Sí obliga a auditar cada ruta y cada método antes de reutilizar patrones.
- Las 12 tablas observadas en `racam_national` tienen RLS habilitado y ninguna policy explícita. Con RLS activo y sin policies, el acceso directo de roles ordinarios queda denegado por defecto; las llamadas privilegiadas con service-role pueden saltarse RLS y deben validar autorización en backend.
- El bucket existente `racam-national-media` es público y está destinado a medios institucionales. **No se utilizará para ALERTA GPS**, ni para originales ni para fotos privadas.
- La revisión de herramientas no permitió confirmar la existencia y restaurabilidad de backups de base de datos. La rama GitHub de respaldo protege código fuente, no es backup de Supabase.

Este inventario reemplaza la antigua suposición de que todavía no se había identificado un proyecto nacional. La ref anterior es la única base objetivo de este diseño. No se debe aplicar sobre el proyecto comunitario `xmkztxreosmcaffrikfd`.

## 2. Objetivo, alcance y límites

Implementar una recepción nacional segura que conserve un único incidente lógico, lo mantenga en revisión si la asignación territorial no es inequívoca y permita derivarlo a una comunidad sin replicar el padrón ni el expediente vecinal completo.

Principios obligatorios:

1. El proyecto comunitario de origen conserva el expediente privado original.
2. RACAM Argentina guarda solo coordinación nacional, trazabilidad, datos administrativos expresamente autorizados y la proyección pública aprobada.
3. Cada comunidad conserva sus propias claves privadas y su propio proyecto. No se comparten service-role keys ni JWT de usuarios entre proyectos.
4. Una alerta nunca se pierde por una falla de Georef, falta de correspondencia, destino inactivo o error temporal de red.
5. Un solo `incident_id` se conserva durante recepción, reintentos, derivaciones, reasignaciones y reaperturas.
6. La vista pública nunca expone correo, identidad, datos de contacto, domicilio, coordenadas exactas ni adjuntos privados.
7. La identidad institucional y el frontend de Tafí quedan fuera de este alcance.

## 3. Estructura de base de datos propuesta

Crear un esquema nuevo y dedicado, por ejemplo `alert_gps_private`, no expuesto por la Data API. No reutilizar ni alterar las tablas actuales de directorio/CMS en `racam_national`. Antes de migrar se debe consultar la configuración real de schemas expuestos y verificar grants.

### 3.1 Tablas operativas

| Tabla lógica | Propósito y campos esenciales |
|---|---|
| `community_keys` | Emisor/comunidad, `kid`, JWK pública ES256, vigencia, estado, fechas de rotación y revocación. Nunca clave privada. |
| `service_keys` | Servicios nacionales RACAM, `kid`, JWK pública ES256, audiencia(s) permitidas, vigencia, rotación y revocación. Permite que las comunidades verifiquen recibos firmados por la nación. Nunca clave privada. |
| `territory_mappings` | Comunidad, tipo e ID Georef, cobertura, estado de verificación, vigencia, evidencia, verificador y fecha. No asignar por nombre/CP aproximado. |
| `incidents` | PK `incident_id`, emisor, destino vigente, estado, resultado territorial, categoría, descripción candidata, timestamps, versión de asignación y hash de origen. |
| `incident_location_private` | **No crear en Etapa A.** El contrato 1.1.0 transmite coordenadas al receptor para procesamiento transitorio; no autoriza su persistencia nacional. Resolver territorio y conservar solo mapping verificado/área generalizada. Cualquier retención exacta exige aprobación separada. |
| `reporter_admin_identity` | **Fuera de Etapa A y no implementable con contrato 1.1.0.** No crear tabla/campo ni transferir correo o identidad. Una excepción requiere contrato independiente versionado y aprobación expresa. |
| `event_receipts` | Emisor, `incident_id`, `jti`, hash del cuerpo, resultado, fecha; unique por emisor+`jti` y por emisor+`incident_id` según semántica de entrega inicial. |
| `incident_events` | Historial append-only de transiciones, actor, rol, origen/destino, motivo codificado, correlación y fecha. Sin PII ni payload completo. |
| `assignments` | Destino, `assignment_version`, estado, timestamps y confirmación; una sola asignación vigente por incidente. |
| `outbox` | Mensajes pendientes, tipo, versión, destino, intentos, próximo intento y último resultado técnico no sensible. |
| `deliveries` | Cada intento de entrega, idempotencia, resultado y respuesta/acuse autenticado. |
| `attachment_transfers` | Referencia opaca, incidente, emisor/receptor, propósito, hash, expiración y consumo de un solo uso. |
| `public_projection` | Solo campos autorizados y moderados para el mapa: ID público opaco, categoría, descripción publicable, estado, fecha/hora según política, área generalizada e IDs de derivados sanitizados. |

Las claves foráneas a `racam_national.communities` pueden usarse si el tipo de ID y las reglas de ciclo de vida se confirman en la migración. No añadir FK especulativas ni modificar esas tablas para acomodar ALERTA GPS.

### 3.2 Restricciones e índices mínimos

- PK estable en `incident_id`; índice único de incidente lógico por emisor.
- Unique `(issuer_community_id, jti)` para prevenir replay.
- Unique de `(incident_id, assignment_version)` y una sola asignación activa.
- Índices por estado/fecha, destino/estado, outbox pendiente/próximo intento y claves vigentes por emisor.
- Checks para latitud [-90,90], longitud [-180,180], precisión no negativa, categorías registradas y longitudes máximas.
- FK y restricciones para impedir que una entrega o acuse se asocie a un destino distinto del vigente.
- Operaciones de transición y consumo de JTI atómicas; bloqueo de fila o control de versión para evitar dos reasignaciones concurrentes.
- Prohibir UPDATE/DELETE a eventos de auditoría para roles de aplicación. Las correcciones se agregan como nuevos eventos.

## 4. Separación de acceso, grants y RLS

### 4.1 Regla de exposición

- `alert_gps_private` no se agrega a los schemas expuestos de Data API.
- No conceder acceso directo a `anon` ni `authenticated` a tablas privadas.
- El navegador no recibe service-role ni credenciales de máquina.
- La API pública se implementa mediante `national-alert-public-feed`, que lee únicamente la proyección allowlist y serializa únicamente sus campos.
- Si se decide crear una vista SQL para el feed, debe ser explícita, sin `SELECT *`, y evaluada con `security_invoker = true` cuando aplique. La vista no reemplaza grants/RLS.
- RLS se habilita en todas las tablas nuevas como defensa adicional; la política por defecto es denegar. No crear policies amplias de `authenticated` sin comprobar rol y alcance.

### 4.2 Matriz mínima

| Actor | Permiso |
|---|---|
| Anónimo | Solo leer el feed público moderado mediante endpoint público. |
| Vecino autenticado | Enviar alerta desde backend comunitario; consultar su propio estado en el proyecto de origen. No consulta tablas nacionales. |
| Admin local | Gestionar solo la comunidad propia. No accede al correo nacional ni a otras comunidades. |
| Admin nacional de revisión | Revisar bandeja nacional, resolver territorio y derivar/reasignar. No accede a identidad ni coordenadas exactas; el origen entrega ubicación directamente al destino con grant vigente. |
| Admin nacional | No consulta identidad del denunciante; el contrato 1.1.0 no la transmite ni la almacena. |
| Worker nacional | Ejecutar ingestión, routing, entregas y publicación con permisos separados por función. |
| Worker comunitario | Acceso limitado al proyecto comunitario correspondiente. |

Los roles se verifican en tablas protegidas o claims de servidor. Nunca confiar en `user_metadata`, campos enviados por el cliente, ocultamiento de botones ni CORS. Cada función privilegiada debe tener allowlist de acciones, actor, alcance y columnas.

### 4.3 Pruebas obligatorias de permisos

Para cada tabla y función: probar anon, usuario autenticado no admin, admin local de otra comunidad, admin nacional sin permiso específico y rol autorizado. Probar SELECT/INSERT/UPDATE/DELETE y acceso por REST, RPC y Storage. Verificar grants además de RLS. Incluir intentos de cambiar emisor, propietario, destino, actor, versión o correo.

## 5. Protocolo servidor-a-servidor

Se mantienen separados los contratos ya versionados:

- `supabase/contracts/alert-gps-event.v1.json`: reporte inicial de comunidad a nación, contrato 1.1.0 sin identidad del denunciante.
- `supabase/contracts/alert-gps-receipt.v1.json`: acuses y confirmaciones. Su revisión 1.1.0 fija emisores y audiencias exactos por dirección y tipo de recibo; no aceptar la antigua audiencia genérica.

No reutilizar `identity-assertion.v1.json` ni el propósito `community-membership-request`.

### 5.1 Validación de ingreso

El endpoint nacional debe:

1. Aceptar HTTPS POST con límite estricto de tamaño y content-type.
2. Resolver `iss` y `kid` contra el registro nacional; nunca confiar en clave pública aportada por el emisor.
3. Fijar ES256; rechazar `alg=none`, algoritmo alternativo, emisor no registrado, clave vencida/revocada, audience/purpose/schema incorrectos.
4. Verificar JWS, `iat`, `exp` (vida máxima 120 segundos), JTI y SHA-256 de los bytes UTF-8 exactos del body.
5. Validar cada campo: UUID, fechas RFC3339, categoría, límites de texto, rango GPS, precisión, cantidad máxima de dos fotos, MIME y tamaño.
6. Rechazar cualquier campo de identidad/correo; el contrato 1.1.0 no permite transferirlos.
7. Consumir JTI y guardar receipt/incidente/outbox de manera atómica.
8. Responder con ID y código no sensible. No devolver coordenadas exactas, descripción privada ni referencias de Storage.

Mismo emisor+incidente y mismo hash: devolver resultado idempotente. Mismo incidente con hash distinto: conflicto y alerta de seguridad; nunca sobrescribir el expediente. Cada reintento utiliza el mismo `incident_id` y un JTI nuevo.

### 5.2 Claves

- Una clave ES256 privada distinta por proyecto comunitario y por proyecto nacional.
- Guardar privadas solo en secrets del proyecto correspondiente; no en GitHub, DB, frontend o logs.
- Registrar públicamente solo JWK pública, `kid`, vigencia y estado.
- Rotación con solapamiento corto y revocación inmediata auditada.
- Separar audiencias y propósitos por dirección de tráfico.
- No usar CORS, API key publicable, slug ni `community_id` enviado por cliente como autenticación.

## 6. Funciones Edge previstas

Nombres lógicos; ninguna está creada todavía.

| Función | Proyecto | Seguridad/alcance |
|---|---|---|
| `community-alert-submit` | Comunidad origen | JWT de vecino autenticado; valida sesión, categoría, ubicación y adjuntos; genera ID y guarda expediente/outbox local. |
| `community-alert-dispatch` | Comunidad origen | Worker autenticado internamente; firma evento y reintenta con backoff. |
| `national-alert-ingest` | RACAM Argentina | Firma ES256 de emisor registrado; valida contrato, JTI/hash e inserta receipt/incidente. |
| `national-alert-route` | RACAM Argentina | Worker; resuelve mapping verificado y consulta Georef cuando haga falta. |
| `national-alert-deliver` | RACAM Argentina | Worker; entrega proyección mínima a comunidad destino y gestiona reintentos. |
| `community-alert-receive` | Comunidad destino | Verifica grant nacional, prueba del destino y versión; solicita proyección/adjuntos al origen y registra copia operativa privada. |
| `national-alert-ack` | RACAM Argentina | Verifica el acuse firmado de transferencia, JTI, hashes, destino y assignment_version. |
| `national-alert-transition` | RACAM Argentina | JWT Auth + rol nacional + autorización por acción; revisión, rechazo, asignación y reasignación. |
| `community-alert-status` | Comunidad origen | JWT del vecino; solo su propio estado y datos autorizados. |
| `national-alert-public-feed` | RACAM Argentina | Público; solo proyección publicada, sin campos privados. |

No confiar en la bandera `verify_jwt` como única barrera para S2S. Las rutas de máquina verifican firma y emisor; las rutas humanas verifican JWT mediante Auth y autorización de rol/acción. Si una función se configura con `verify_jwt=false`, cada ruta debe autenticar explícitamente su tipo de llamante antes de cualquier operación privilegiada.

Las funciones existentes `national-directory` y `national-cms` no se deben reemplazar ni mezclar con estas. Su comportamiento y autorización deben someterse a pruebas de regresión separadas.

## 7. Resolución territorial y derivación

1. Consultar primero mappings comunitarios verificados, vigentes y con cobertura explícita.
2. Si no hay correspondencia suficiente, consultar Georef en tiempo real desde backend con latitud/longitud; respetar cuotas y timeout.
3. Georef puede resolver provincia/departamento/municipio y no garantiza una localidad RACAM única. No asignar por cercanía, centroide, nombre parecido ni CP aislado.
4. Asignar automáticamente solo con una única coincidencia verificada y comunidad activa.
5. Ambigüedad, baja precisión, ubicación manual sin validación, API caída/cuota excedida, localidad ausente o comunidad inexistente: conservar el reporte en `national_review`.
6. La bandeja nacional permite que el administrador autorizado identifique la comunidad correcta y derive manualmente.
7. El destino confirma mediante acuse firmado con el mismo `incident_id` y `assignment_version` vigente.
8. Reasignar incrementa `assignment_version`, revoca la anterior y registra actor, fecha, destino anterior/nuevo y motivo. Un acuse tardío del destino anterior no cambia el estado.

Georef nunca bloquea la recepción. La consulta y el cache de mappings no sustituyen validación territorial actual ni convierten aproximaciones en prueba.

## 8. Máquina de estados y outbox

Estados canónicos: `received`, `national_review`, `assigned`, `community_received`, `in_progress`, `resolved`, `rejected`, `reassigned`.

- Cada transición se valida en servidor y se guarda con su evento en la misma transacción.
- El cliente solicita una acción; no impone el estado final.
- El outbox se inserta junto con la transición; el worker envía fuera de la transacción.
- Reintentos at-least-once, backoff exponencial limitado, jitter, respeto de Retry-After y circuit breaker.
- 4xx de validación no se reintenta; 429/5xx/timeout sí, con límite y revisión al agotarse.
- Una falla de destino deja la alerta en revisión nacional, no la elimina.
- Las confirmaciones tardías de asignaciones anteriores no cambian el destino actual.
- Reapertura y cierre generan nuevos eventos; nunca sobrescriben el historial.

## 9. Fotografías y Storage

- Máximo dos imágenes por alerta.
- Crear un bucket **privado y separado** para ALERTA GPS; no reutilizar `racam-national-media`, que es público e institucional.
- Originales permanecen en proyecto custodio; no se replica el expediente completo.
- Cuarentena, inspección del contenido real, allowlist JPEG/PNG/WebP, límites de tamaño/dimensiones, rechazo de SVG activo y archivos desconocidos, re-codificación para eliminar EXIF/GPS y miniaturas.
- Transferencia servidor-a-servidor con referencia opaca de un solo uso, ligada a incidente, archivo, receptor y vencimiento.
- Receptor vuelve a validar y guarda en su bucket privado.
- Solo derivado sanitizado y moderado puede aparecer en mapa; nunca URL privada ni URL firmada persistente.
- Definir límites de almacenamiento, retención, análisis de malware disponible y costes/cupo del plan antes de activar transferencias.

## 10. Privacidad y retención

El mapa nacional muestra solo categoría, descripción moderada, estado publicable, fecha/hora según política, área generalizada/localidad e imágenes sanitizadas aprobadas. Nunca correo, nombre, DNI, teléfono, domicilio, ID Auth, coordenadas exactas, EXIF, notas internas, URL privada o token.

El contrato 1.1.0 excluye identidad y correo: no se transmiten ni persisten nacionalmente. El cuerpo sí contiene coordenadas, descripción y referencias privadas de adjuntos; el receptor las procesa transitoriamente y no debe registrarlas ni persistirlas hasta aprobar un diseño de custodia. La descripción libre puede contener PII incidental y no se publica sin minimización/moderación.

La retención de coordenadas exactas, descripción y adjuntos no debe inventarse en código. Las coordenadas se reciben transitoriamente por contrato 1.1.0 para resolver territorio; no crear persistencia nacional de precisión exacta en Etapa A. Antes de derivar ubicación/archivos al destino se requiere contrato S2S separado, autorización de un solo uso y aprobación legal/operativa. Si no está habilitado, la alerta permanece en revisión nacional.

## 11. Pruebas de aceptación

### Funcionales
- Envío autenticado; anónimo rechazado.
- GPS preciso con mapping único; asignación correcta.
- GPS manual/impreciso, Georef no disponible, localidad ambigua o sin comunidad: `national_review`.
- Confirmación válida del destino; estado `community_received`.
- Reintento y doble toque; un solo incidente.
- Reasignación conserva ID y aumenta versión.
- Acuse tardío de destino anterior no altera asignación.
- Administrador local no puede derivar a otra comunidad.
- Auditoría no puede modificarse/borrarse desde roles de aplicación.

### Seguridad y privacidad
- Firma/hash/issuer/audience/purpose/expiración inválidos rechazados.
- Replay de JTI rechazado; concurrencia produce una sola alerta.
- Mismo ID con hash distinto produce conflicto.
- Admin local no puede leer correo ni datos de otra comunidad.
- Feed público no contiene coordenadas exactas, email, IDs Auth, rutas privadas o texto no moderado.
- Adjuntos con EXIF se sanitizan; token expirado/reutilizado/destino incorrecto se rechaza.
- No se filtran PII, JWS, tokens ni URLs firmadas en logs o errores.
- Pruebas de grants, RLS, RPC, Storage y acceso REST.
- Pruebas de recuperación de outbox, fallos de red, cuotas Georef y rollback.

No se habilita producción hasta que todas las pruebas funcionales y de seguridad estén automatizadas y pasen en un entorno aislado.

## 12. Secuencia de migraciones futura

1. `M001_alert_gps_private_foundation`: esquema privado, grants mínimos y RLS.
2. `M002_alert_gps_community_keys`: emisores y claves públicas.
3. `M003_alert_gps_territory_mappings`: mappings territoriales verificados.
4. `M004_alert_gps_incident_core`: incidentes, categorías, estados y restricciones.
5. `M005_alert_gps_receipts_events`: JTI, receipts e historial append-only.
6. `M006_alert_gps_routing_outbox`: asignaciones, entregas y outbox.
7. `M007_alert_gps_reporter_identity`: **retirada de la secuencia de Etapa A**; contrato 1.1.0 excluye identidad. Cualquier futura excepción requiere contrato independiente y aprobación expresa.
8. `M008_alert_gps_attachments`: metadatos y políticas de bucket privado, tras aprobación.
9. `M009_alert_gps_public_projection`: proyección pública allowlist y moderación.
10. `M010_alert_gps_security_hardening`: auditoría grants/RLS, pruebas, retención y observabilidad.

La nomenclatura final de migraciones debe generarse con la herramienta/CLI Supabase correspondiente al entorno de trabajo; no crear archivos de migración con timestamps inventados. Cada paso debe ensayarse en staging aislado y tener rollback. Hoy no hay staging Supabase separado disponible confirmado; el plan Free ya ocupa los dos proyectos de la organización, por lo que no se debe improvisar un entorno de prueba sobre Tafí ni sobre producción.

## 13. Bloqueos antes de ejecutar

- Backups de base de datos y restauración probados: no verificados aún. El backup de GitHub no sustituye este requisito.
- Staging aislado y capacidad/cupo de Supabase: no disponible/confirmado todavía.
- Aviso, base jurídica, retención y transferencias intercomunitarias aprobados.
- Política de almacenamiento, sanitización y límites de fotos aprobada.
- Admins nacionales y permisos específicos confirmados.
- Mappings Georef/comunidades iniciales verificados.
- Contratos v1 revisados con pruebas de interoperabilidad real.
- Auditoría de las dos Edge Functions actuales y de sus grants/service-role.
- Autorización específica para aplicar migraciones, crear bucket/secrets/functions y desplegar.

## 14. Estado de ejecución

A la fecha de este documento:

- Se inspeccionó el proyecto nacional y su infraestructura existente.
- Se verificaron los contratos JSON v1 y los diseños previos.
- Se preparó este diseño técnico detallado.
- **No** se ejecutó DDL ni migración.
- **No** se creó bucket, tabla, policy, secret, clave ni Edge Function.
- **No** se modificó Auth, RLS, Storage, directorio, CMS, Vercel ni Tafí.
- **No** se realizó despliegue.
- La rama GitHub `backup/racam-2026-12-30-pre-alertas` permanece intacta; este documento se registra en `main`.

## 15. Referencias del proyecto

- Especificación: `docs/ESPECIFICACION_ALERTA_GPS_Y_DERIVACION_NACIONAL.md`
- Diseño territorial: `docs/DISENO_TERRITORIAL_Y_RECEPCION_ALERTA_GPS.md`
- Modelo de datos/permisos: `docs/MODELO_DATOS_Y_PERMISOS_ALERTA_GPS.md`
- SQL propuesto: `docs/PROPUESTA_ESQUEMA_SQL_Y_MIGRACIONES_ALERTA_GPS.md`
- Edge y protocolo: `docs/ARQUITECTURA_EDGE_Y_PROTOCOLO_ALERTA_GPS.md`
- Estados y pruebas: `docs/MAQUINA_ESTADOS_Y_PRUEBAS_ALERTA_GPS.md`
- Retención y adjuntos: `docs/DECISIONES_RETENCION_Y_ADJUNTOS_ALERTA_GPS.md`
- Contratos: `supabase/contracts/alert-gps-event.v1.json` y `supabase/contracts/alert-gps-receipt.v1.json`


## Aclaración de privacidad — decisión previa a persistencia

La arquitectura no debe interpretar las menciones anteriores al correo verificado como autorización automática para transferirlo o almacenarlo en RACAM Argentina. El valor por defecto es no compartir ni replicar identidad del denunciante entre proyectos. Cualquier excepción requiere aprobación expresa documentada de finalidad, aviso al usuario, base jurídica, retención, responsables y permisos de acceso auditados. El mapa y las bandejas operativas ordinarias nunca muestran correo ni otros datos personales. Esta aclaración no modifica el prototipo, el contrato firmado ni la base de datos: es una condición de diseño pendiente.


## Armonización con contrato operativo 1.1.0

La identidad del denunciante no se transfiere ni se persiste en RACAM Argentina. El contrato de ingreso 1.1.0 entrega coordenadas y descripción al receptor solo de forma transitoria; no se guardan coordenadas exactas nacionalmente en Etapa A. El origen conserva el expediente y originales. La transferencia autorizada de ubicación operativa y archivos ocurre directamente del origen al destino, según `docs/CONTRATO_TRANSFERENCIA_COMUNIDADES_ALERTA_GPS_V1.md`, sin acceso rutinario del administrador nacional al expediente. Esta regla prevalece sobre menciones históricas incompatibles de este documento.


## Referencia de custodia

Consultar `docs/CUSTODIA_COORDENADAS_Y_FOTOGRAFIAS_ALERTA_GPS.md` para el flujo de procesamiento transitorio de coordenadas/descripción, custodia de originales, autorización de transferencia al destino, derivados públicos y pruebas de retención. Este diseño no habilita persistencia ni despliegue.
