# RACAM — Contrato de transferencia entre comunidades para ALERTA GPS (v1)

Fecha: 30 de diciembre de 2026  
Estado: especificación de diseño; **no implementada ni autorizada para producción**.  
Ingreso nacional: contrato `alert-gps-event` 1.1.0.  
Autorización de transferencia: `supabase/contracts/alert-gps-transfer-grant.v1.json` 1.0.0.\nTicket de fotografía: `supabase/contracts/alert-gps-attachment-ticket.v1.json` 1.0.0.\nAcuse del destino: `supabase/contracts/alert-gps-transfer-receipt.v1.json` 1.0.0.

## 1. Objetivo y límites

Permitir que la comunidad de origen entregue a una única comunidad destino la proyección operativa necesaria para atender un incidente asignado de forma verificada, sin convertir RACAM Argentina en repositorio nacional del expediente privado.

La transferencia comprende únicamente:
- `incident_id` y metadatos operativos mínimos;
- categoría y descripción necesaria para actuar;
- ubicación operativa exacta necesaria para llegar al incidente;
- cero, una o dos fotografías originales, solo si fueron autorizadas para esa derivación.

No comprende identidad del denunciante, correo, DNI, teléfono, domicilio del vecino, ID de Auth, roles, respuestas de formularios, historial comunitario, contraseñas, tokens de sesión ni otros datos de membresía. La descripción libre se considera contenido privado y puede incluir accidentalmente datos personales de terceros; no se replica al mapa público.

RACAM Argentina conserva coordinación, asignación, versión, resultado y recibos técnicos; no obtiene una copia del expediente completo ni una URL pública/firmada a los originales.

## 2. Actores y claves

- **Nación:** mantiene el registro de comunidades, estado activo, claves públicas, asignación vigente y versión de asignación. Firma el grant con una clave privada nacional ES256 custodiada en secreto del backend nacional.
- **Origen:** conserva el expediente fuente y los originales en Storage privado. Verifica grants nacionales y pruebas firmadas de la comunidad destino.
- **Destino:** recibe y conserva su copia operativa local únicamente después de verificar la asignación y el grant. Firma su solicitud y el acuse durable.
- Cada proyecto mantiene sus propias claves privadas ES256. Nunca compartir `service_role`, claves privadas, JWT de usuarios ni credenciales entre proyectos.

JOSE debe exigir `alg=ES256`, `typ=JWT`, `kid` registrado y firma de 64 bytes JOSE R||S (IEEE P1363). Rechazar `none`, algoritmos alternativos, `jku`, `x5u`, claves embebidas, descubrimiento remoto y encabezados críticos desconocidos. La clave pública se obtiene del registro confiable, no del token.

## 3. Flujo de autorización

### 3.1 Asignación

1. Nación asigna solo tras `verified_unique_match` o decisión manual auditada, con comunidad destino activa.
2. Nación incrementa `assignment_version` monotónicamente por incidente y registra destino, actor/servicio, motivo y timestamp.
3. No se emite grant para `national_review`, `needs_review`, `no_active_community` o destino inactivo.
4. Un grant queda ligado a `incident_id`, emisor, destino exacto y versión de asignación. No puede reutilizarse para otra comunidad, otro incidente ni una versión posterior.

### 3.2 Emisión del grant

Nación registra una autorización durable y emite un JWS compacto con los claims definidos en `supabase/contracts/alert-gps-transfer-grant.v1.json`. El JSON Schema exige `incident:read` y `location:read`; `description:read` es opcional y no existen scopes comodín.

Reglas:
- `iss=racam-argentina`, `aud` igual al slug exacto del destino y `purpose=alert-gps-transfer`.
- `grant_id` identifica la fila durable de autorización; `jti` es aleatorio, único y de un solo uso.
- `iat` y `exp` son enteros Unix; duración máxima 120 segundos; tolerancia de reloj 30 segundos.
- `scope` solo permite `incident:read`, `location:read` y opcionalmente `description:read`. La política de negocio exige al menos incidente y ubicación. No existen scopes comodín.
- `attachment_ids` contiene únicamente los IDs autorizados, cero a dos, sin rutas ni URLs. El grant no autoriza otros archivos.
- La nación no emite el grant si la comunidad, clave o asignación están revocadas, vencidas o en estado inconsistente.

### 3.3 Solicitud del destino al origen

El destino realiza HTTPS al endpoint privado del origen y presenta:
1. el grant nacional compacto;
2. una prueba JWS ES256 firmada con la clave privada registrada del destino, con `iss=destination_community_id`, `aud=issuer_community_id`, `purpose=alert-gps-transfer-request`, `grant_id`, `incident_id`, `assignment_version`, hash SHA-256 del grant exacto, `iat`, `exp` de máximo 120 segundos y `jti` único.

El origen verifica firma y claims de ambos tokens, compara emisor/destino/incidente/versión/scope, comprueba vigencia de claves y consume de forma atómica el `jti` de la prueba. Nunca acepta `destination_community_id` desde JSON sin cotejarlo con el grant y el registro.

Antes de revelar cualquier dato, el origen consulta en línea al endpoint de introspección nacional por `grant_id`. Nación confirma que el grant sigue activo, no fue revocado ni consumido indebidamente, y que destino y `assignment_version` continúan vigentes. Si nación no está disponible, la validación falla o hay discrepancia, el origen falla cerrado y no entrega datos.

### 3.4 Entrega de la proyección operativa

Tras validar todo, el origen entrega por HTTPS una respuesta autenticada que contiene solo:
- `incident_id`, categoría, timestamps operativos necesarios;
- descripción privada de trabajo, solo si está dentro del scope;
- latitud/longitud operativas, precisión, método y hora de captura;
- lista de metadatos de adjuntos permitidos: ID, MIME validado, bytes y SHA-256.

No incluir identidad del vecino ni referencias internas de Storage. No generar URLs públicas ni URLs firmadas de larga duración. El endpoint no acepta redirecciones hacia hosts arbitrarios ni permite convertir parámetros del cliente en rutas de Storage.

La proyección se valida en el destino y se guarda en su base privada local con clave única `incident_id` y `assignment_version`. Una entrega repetida de la misma versión y el mismo hash es idempotente. Misma versión con hash diferente es conflicto y requiere revisión; no sobrescribe silenciosamente el expediente recibido.

## 4. Fotografías: tickets individuales

Las fotografías no se incluyen en el JSON ni se exponen como URLs. Para cada `attachment_id` autorizado:

1. El destino solicita al origen un ticket para ese ID, presentando grant y una nueva prueba firmada.
2. El origen vuelve a consultar la vigencia del grant y verifica que el archivo pertenece al incidente, está en cuarentena/procesamiento aprobado y figura en `attachment_ids`.
3. El origen emite un ticket ES256 de vida máxima 120 segundos, validado con `supabase/contracts/alert-gps-attachment-ticket.v1.json` 1.0.0, con claims exactos: `iss=issuer_community_id`, `aud=destination_community_id`, `purpose=alert-gps-attachment`, `grant_id`, `incident_id`, `assignment_version`, `attachment_id`, `media_type`, `byte_size`, `sha256`, `iat`, `exp`, `jti`.
4. El destino solicita el binario al origen con el ticket y una prueba firmada propia que vincula el hash del ticket, destino, incidente y un `request_jti` nuevo.
5. El origen vuelve a introspectar el grant y consume atómicamente el `jti` del ticket y el `request_jti` antes de transmitir bytes.
6. El destino verifica MIME real, tamaño, SHA-256 y límites, y guarda el archivo en su Storage privado. Si la transferencia se interrumpe después de consumir el ticket, se solicita un ticket nuevo; el anterior no se reutiliza.
7. El destino nunca obtiene la ruta privada original ni credenciales de Storage del origen.

Límites: máximo dos archivos por incidente; solo JPEG/PNG/WebP validados por contenido real; límites de bytes/dimensiones configurados por política antes de implementación. No se debe inventar el máximo en esta especificación. Los archivos originales no se publican. Un derivado para el mapa requiere pipeline separado de recodificación, eliminación de EXIF/GPS/miniaturas, moderación y aprobación.

## 5. Confirmación durable del destino

Una vez que la proyección y todos los adjuntos autorizados solicitados están guardados correctamente, el destino envía a Nación un acuse firmado ES256 validado con `supabase/contracts/alert-gps-transfer-receipt.v1.json` 1.0.0. Campos mínimos:
- `contract_version`, `iss=destination_community_id`, `aud=racam-argentina-alert-gps`, `purpose=alert-gps-transfer-receipt`;
- `receipt_id`, `incident_id`, `issuer_community_id`, `destination_community_id`, `assignment_version`;
- hash de la proyección recibida y lista de `attachment_id` + SHA-256 efectivamente almacenados;
- `received_at`, `iat`, `exp`, `jti`.

El acuse no incluye descripción, coordenadas, identidad, binarios, rutas ni URLs. Nación valida firma, emisor, destino y versión vigente; consume JTI e inserta recibo idempotente. Solo entonces cambia el estado a `community_received`. Hasta ese momento el estado permanece `assigned` o `reassigned`. El acuse tardío de una asignación revocada se registra como rechazado/no vigente y no cambia el estado actual.

La recepción técnica no equivale a resolución ni garantiza despacho de policía, bomberos o ambulancias.

## 6. Reasignación, revocación y concurrencia

- Toda reasignación incrementa `assignment_version`, revoca grants/tickets pendientes de versiones anteriores y emite evento append-only con actor, motivo y timestamp.
- La nación no considera válido un acuse de versión anterior, aunque su firma sea correcta.
- El origen consulta introspección nacional antes de entregar manifest o binario; esto hace efectiva la revocación aunque el token no haya expirado.
- La emisión/consumo de grant, tickets y JTI usa transacciones y restricciones únicas; no confiar en memoria local ni en locks de proceso.
- Dos destinos concurrentes no pueden confirmar la misma versión. La actualización se realiza con comparación atómica de `assignment_version` y destino actual.
- Reintentos de red no crean un segundo incidente. `incident_id` se conserva en todo el ciclo.
- Si origen, destino o nación no están disponibles, no se marca como recibido; queda pendiente/revisión y se reintenta con límites y backoff.

### Punto de linealización de la autorización\n\nEl consumo atómico del grant JTI y de la prueba del destino, bajo bloqueo de la fila de asignación y del grant, es el punto de linealización de la autorización. Si la reasignación confirma primero, el claim observa destino/versión nuevos y falla sin consumir JTIs. Si el claim confirma primero, la autorización queda consumida para esa versión; una reasignación posterior impide nuevas autorizaciones y acuses de esa versión, pero no puede retirar retroactivamente bytes que ya hayan comenzado a transmitirse. No mantener una transacción PostgreSQL abierta durante streaming de red. Si se requiere cancelación durante una transferencia ya iniciada, deberá diseñarse un protocolo adicional de lease/heartbeat y confirmación, con pruebas específicas antes de habilitar entrega.\n\n## 7. Auditoría y minimización

Registrar en auditoría: actor/servicio, acción, `incident_id`, emisor, destino, `assignment_version`, `grant_id`/receipt ID, resultado codificado y timestamp.

No registrar: grant/JWS completo, tokens, Authorization, prueba firmada, cuerpo de transferencia, descripción, coordenadas exactas, correo, rutas/URLs firmadas, hashes de archivos en logs generales ni binarios. Los hashes necesarios para integridad permanecen en registros técnicos restringidos, no en analytics.

Las respuestas de error son códigos no sensibles; nunca devuelven si un incidente privado existe para un destino no autorizado.

## 8. Retención y borrado

Antes de implementar deben aprobarse plazos separados para:
- expediente fuente y originales;
- copia operativa local del destino;
- grants, tickets, JTI y acuses;
- auditoría técnica;
- derivados públicos.

La expiración del grant no borra el expediente fuente ni la copia ya recibida. La reasignación revoca permisos de transferencia pendientes, pero no elimina por sí sola copias que deban conservarse por una política aprobada. El procedimiento de borrado debe cubrir DB, Storage, derivados, copias y respaldos, con evidencia de borrado sin conservar el contenido eliminado.

## 9. Pruebas de aceptación bloqueantes

1. Grant válido y prueba del destino válida: entrega solo la proyección autorizada.
2. Firma, `kid`, audiencia, propósito, versión, scope o issuer incorrectos: denegado.
3. Grant expirado, revocado, consumido o de versión antigua: denegado.
4. Nación/introspección inaccesible: fallo cerrado, cero bytes entregados.
5. Destino diferente al grant, comunidad inactiva o clave revocada: denegado.
6. Replay de grant JTI, proof JTI, ticket JTI o request JTI: denegado.
7. ID de adjunto no incluido, más de dos adjuntos, MIME/tamaño/hash distinto: denegado.
8. Ticket de archivo usado por otro destino/incidente/versión: denegado.
9. Interrupción de descarga: ticket consumido no reutilizable; nuevo ticket sujeto a revalidación.
10. Reasignación concurrente durante la transferencia: la introspección o el acuse detectan versión obsoleta; no se confirma el destino anterior.
11. Acuse firmado correcto: una única transición a `community_received`.
12. Acuse tardío o duplicado: no cambia la asignación vigente ni duplica recibos.
13. Inspección de logs/traces/errores: no aparecen PII, descripción, coordenadas, tokens ni binarios.
14. Usuario de comunidad A no puede acceder a archivos, proyección ni Storage de B.
15. El mapa público no obtiene datos de este endpoint ni originales fotográficos.

## 10. Bloqueos antes de código/producción

- Aprobar legalmente aviso, finalidad, base jurídica, transferencias entre responsables, retención y borrado.
- Definir máximos de bytes/dimensiones y pipeline de escaneo/recodificación.
- Definir registro de endpoints de origen por comunidad con protección SSRF: dominio verificado, TLS, sin redirects, DNS/IP checks y allowlist administrada.
- Definir custodia/rotación/revocación de claves públicas y privadas y recuperación ante pérdida.
- Implementar introspección nacional autenticada, durable y con límites de disponibilidad.
- Probar el esquema real de grants/RLS/Storage en staging aislado, sin usar Tafí.
- Diseñar y aprobar el contrato de acuse de recepción como archivo independiente versionado.
- Completar backup y restore probados.
- Obtener autorización expresa para implementar y desplegar cada recurso.

Este documento y el JSON Schema son especificaciones solamente. No crean tablas, buckets, secretos, claves, endpoints ni funciones; no ejecutan SQL; no modifican Supabase remoto, Vercel, producción, `main` ni Tafí del Valle. El receptor nacional de ingreso debe continuar respondiendo HTTP 503 hasta que la persistencia y el ciclo completo estén implementados, probados y aprobados.
