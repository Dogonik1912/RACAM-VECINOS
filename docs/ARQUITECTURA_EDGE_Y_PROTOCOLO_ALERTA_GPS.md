# RACAM — Diseño de funciones Edge y protocolo entre comunidades para ALERTA GPS

Fecha: 30 de diciembre de 2026  
Estado: diseño técnico previo a implementación; no desplegado.

## 1. Objetivo y límites de confianza

Este diseño define los servicios mínimos para que una comunidad autenticada emita una ALERTA GPS, RACAM Argentina la reciba y clasifique, y la comunidad destino confirme la recepción. No crea un backend nacional compartido con las comunidades.

Cada proyecto Supabase mantiene sus propias claves privadas y su propio service_role. La comunicación entre proyectos es HTTPS servidor-a-servidor con JWS ES256 y claves públicas registradas. Nunca se comparte una clave service_role, JWT de usuario, contraseña ni clave privada entre proyectos.

El contrato de entrada existente supabase/contracts/alert-gps-event.v1.json se mantiene como contrato de reporte inicial. Los acuses y confirmaciones usan un contrato separado para no confundir la recepción nacional con la aceptación de una comunidad destino.

## 2. Catálogo de funciones

Los nombres siguientes son nombres lógicos propuestos; no se han creado funciones.

| Función lógica | Proyecto | Invocación | Responsabilidad |
|---|---|---|---|
| community-alert-submit | Comunidad origen | Usuario autenticado | Validar sesión, generar ID, persistir expediente local y outbox |
| community-alert-dispatch | Comunidad origen | Worker interno | Firmar y enviar evento al endpoint nacional; reintentos |
| national-alert-ingest | RACAM Argentina | HTTPS servidor-a-servidor | Verificar JWS, validar payload, consumir JTI e insertar receipt/incident |
| national-alert-route | RACAM Argentina | Worker interno | Resolver territorio, elegir destino o enviar a revisión |
| national-alert-deliver | RACAM Argentina | Worker interno | Entregar proyección mínima al destino asignado |
| community-alert-receive | Comunidad destino | HTTPS servidor-a-servidor | Verificar emisor nacional, registrar bandeja local y responder confirmación |
| national-alert-ack | RACAM Argentina | HTTPS servidor-a-servidor | Verificar confirmación del destino y actualizar estado |
| national-alert-transition | RACAM Argentina | Admin nacional autenticado | Validar permisos y transiciones de revisión, rechazo o reasignación |
| community-alert-status | Comunidad origen | Usuario autenticado | Mostrar al denunciante solo estado y datos autorizados de su propio incidente |
| national-alert-public-feed | RACAM Argentina | Público | Servir exclusivamente la proyección pública moderada del mapa |

Las funciones de worker deben tener invocación interna protegida. No confiar en que una ruta oculta o CORS impide llamadas. Las funciones públicas deben validar JWT/sesión o firma de máquina según su finalidad.

## 3. Flujo A — envío desde comunidad origen

1. El usuario inicia sesión en su comunidad. La función exige un JWT válido y deriva auth.uid() del contexto verificado.
2. La función valida que el usuario puede crear una alerta, que la categoría existe, que el texto respeta límites y que ubicación/fotos cumplen validaciones.
3. El servidor genera incident_id; no acepta un ID elegido por el cliente como autoridad.
4. El correo del usuario, si se requiere para el historial nacional, se obtiene en backend desde la sesión Auth verificada. Nunca se toma de un campo editable del formulario.
5. Se persiste el expediente completo en el proyecto comunitario y una tarea outbox en la misma transacción lógica. El original queda bajo custodia de origen.
6. El worker obtiene el evento permitido, genera jti, calcula SHA-256 del cuerpo exacto, firma JWS ES256 con la clave privada del proyecto origen y envía HTTPS al endpoint de RACAM Argentina.
7. El token tiene audiencia exacta, propósito exacto, iat/exp y vida máxima 120 segundos según contrato. La clave privada no sale del entorno servidor.
8. Un timeout no borra la alerta ni genera un ID nuevo. Se reintenta con el mismo incident_id; cada intento firmado usa un JTI nuevo.

## 4. Flujo B — recepción nacional

national-alert-ingest debe, en este orden:

1. Aceptar solo HTTPS POST, con límite estricto de tamaño y tipo de contenido.
2. Resolver iss y kid contra el registro nacional de comunidades y claves públicas activas. Nunca confiar en una clave enviada por el llamante.
3. Verificar algoritmo ES256 fijo, firma, iss, aud, purpose, versión, ventana temporal, expiración y hash SHA-256 del cuerpo exacto.
4. Validar esquema, rangos de coordenadas, precisión, categorías, tamaños de descripción y referencias de adjuntos.
5. Consumir jti y registrar receipt/idempotencia atómicamente con la creación del incidente.
6. Si el mismo emisor + incident_id ya existe con el mismo hash, responder con el resultado existente; no insertar otra alerta.
7. Si existe el ID con hash distinto, devolver conflicto no sensible y generar una señal de seguridad para revisión; nunca sobrescribir el original.
8. Guardar la alerta en estado received y encolar la resolución territorial en transacción.
9. Devolver respuesta mínima firmada según el contrato de recibos, sin correo, descripción privada, coordenadas ni referencias de archivos.

Un evento inválido no crea incidente. Un fallo de Georef ocurre después de aceptar el evento y nunca debe provocar rechazo del reporte.

## 5. Flujo C — clasificación territorial y derivación

- El worker nacional llama Georef en tiempo real solo cuando el mapping local no resuelve con certeza la zona.
- El endpoint /ubicacion puede identificar provincia/departamento/municipio, pero no garantiza una localidad RACAM única. No convertir una aproximación municipal en asignación automática.
- Solo se asigna cuando la correspondencia verificada está vigente, el destino está activo y la coincidencia es única.
- Ambigüedad, precisión insuficiente, ausencia de localidad, error/cuota de Georef o comunidad inexistente: national_review.
- El cambio de estado y el registro de outbox se guardan juntos. El envío al destino ocurre fuera de la transacción y puede reintentarse.
- El destino recibe solo la proyección operativa mínima aprobada. No recibe correo del denunciante ni acceso al expediente privado completo.

## 6. Flujo D — recepción y confirmación del destino

1. community-alert-receive valida que la firma nacional es válida y que el emisor está autorizado.
2. Comprueba que el destino del evento coincide con su propia identidad de comunidad y que el incidente no está revocado o reasignado.
3. Registra una única entrada local idempotente por incident_id + assignment_version.
4. Devuelve un acuse firmado que vincula el incidente, destino, versión de asignación y resultado de recepción.
5. La nación verifica firma, audiencia, propósito, JTI y que el destino coincide con el asignado vigente.
6. Solo después de esta confirmación la nación cambia a community_received.
7. Si el destino está inactivo o rechaza técnicamente la recepción, la alerta vuelve a revisión nacional. Nunca se marca recibida por un HTTP 200 sin acuse autenticado.

## 7. Flujo E — revisión, reasignación y estados

- national-alert-transition exige JWT Auth válido, rol nacional verificado en backend y permiso explícito para la acción.
- El cliente nunca envía el nuevo estado como autoridad: solicita una acción (assign, reassign, reject, reopen) y el servidor valida estado actual, rol, motivo y versión.
- Reasignar incrementa assignment_version, revoca el destino previo, emite evento de auditoría y crea una nueva entrega. Se conserva incident_id.
- Una confirmación atrasada de versión anterior se registra como tardía y no cambia el estado.
- Las transiciones deben ser atómicas con control optimista de versión o bloqueo de fila para impedir dos destinos vigentes.
- Las decisiones administrativas registran actor, fecha, acción, motivo codificado y correlation ID; no copian datos privados en logs.

## 8. Flujo F — consulta de estado del vecino

- El usuario consulta únicamente incidentes cuya propiedad/relación se verifica contra su identidad autenticada en el proyecto de origen.
- La comunidad origen consulta al backend nacional usando una credencial de máquina propia o un canal de eventos de estado autenticados; el navegador nunca recibe esa credencial.
- La respuesta contiene solo estado, fecha de actualización y texto público de seguimiento. No incluye comentarios internos, correo, IDs de administradores, coordenadas precisas ni datos de otros reportes.
- Un usuario no puede consultar por enumeración UUID incidentes de terceros.

## 9. Mapa público

- La función pública lee solo una proyección de allowlist, no las tablas operativas.
- Restringir campos en SQL y en la respuesta; no basta con ocultar propiedades en el frontend.
- No exponer email, ID Auth, nombre, DNI, teléfono, domicilio, ubicación exacta, referencias privadas de adjuntos ni notas internas.
- La ubicación debe generalizarse a área/localidad aprobada. La fecha/hora y el texto se publican según política de moderación y privacidad.
- Imágenes públicas son derivados sanitizados, nunca los originales ni URLs firmadas de Storage privado.

## 10. Seguridad transversal

- CORS no autentica máquinas. Las funciones S2S verifican JWS y autorización de emisor/destino.
- Las claves privadas ES256 se almacenan como secretos de Edge Functions de cada proyecto; rotación y revocación se auditan. No se guardan en GitHub, tablas públicas, frontend ni logs.
- El receptor fija algoritmo, audiencia, propósito, emisor permitido y esquema; rechaza alg=none, algoritmos alternativos, kid desconocido, tokens expirados y payload hash distinto.
- Nonce/JTI se consume una sola vez; idempotencia del incidente es una protección separada.
- Aplicar límites de tamaño, rate limiting por emisor y usuario, timeout, backoff con jitter, circuit breaker y cola persistente.
- Validar MIME real y recodificar imágenes; no confiar en extensión ni Content-Type declarado.
- Redactar logs; no registrar Authorization, JWS completo, correo, coordenadas exactas, texto sensible ni URLs firmadas.
- Las funciones privilegiadas usan permisos mínimos, search_path controlado y validación de actor/ámbito. No confiar en metadata de perfil editable por el cliente como prueba de rol.
- Cada función tiene pruebas positivas y negativas, incluyendo replay, concurrencia, clave revocada, emisor incorrecto, destino antiguo y filtración de campos.

## 11. Disponibilidad y recuperación

- Persistir outbox antes de intentar HTTP.
- Reintentos at-least-once con mismo incident_id, JTI nuevo por intento y backoff limitado.
- Respuesta 4xx de validación: no reintentar automáticamente salvo código explícito recuperable.
- Respuesta 429/5xx/timeout: reintentar con jitter y respetar Retry-After cuando exista.
- Tras superar ventana de reintentos, alertar al administrador nacional y mantener national_review o entrega pendiente; no eliminar la alerta.
- Worker idempotente y recuperable después de reinicio; métricas agregadas sin datos personales.
- Documentar reconciliación manual para outbox atascado y entregas cuyo resultado HTTP se perdió.

## 12. Orden recomendado de implementación futura

1. Proyecto nacional independiente confirmado y staging aislado.
2. Registro de emisores y claves públicas; rotación y revocación.
3. Receptor nacional de ingestión y pruebas de firma/idempotencia.
4. Outbox/dispatcher comunitario y acuse firmado.
5. Registro y worker de routing Georef.
6. Receptor comunitario y confirmación de destino.
7. Transiciones administrativas y reasignación.
8. Consulta de estado del vecino.
9. Proyección pública del mapa.
10. Adjuntos y transferencia privada, solo después de aprobar aviso/base jurídica/retención y pruebas de seguridad.

## 13. Criterios de no implementación

No desplegar funciones ni ejecutar migraciones hasta:
- confirmar proyecto Supabase nacional independiente y autorización de uso/cupo;
- aprobar aviso de privacidad, base jurídica, retención y transferencias entre comunidades;
- completar contratos versionados de acuse/confirmación y estado;
- verificar correspondencias territoriales;
- definir administradores nacionales autorizados;
- probar RLS/grants, claves, rotación, replay, idempotencia, concurrencia y recuperación en staging;
- disponer de rollback y observabilidad.

## 14. Estado

Este documento describe funciones y protocolo. No se crearon Edge Functions, secretos, tablas, políticas, buckets, endpoints ni despliegues. No se modificaron proyectos Supabase existentes ni la aplicación Tafí del Valle.
