# RACAM Argentina — Especificación del receptor nacional ALERTA GPS v1

Fecha: 30 de diciembre de 2026  
Rama: `main`  
Estado: especificación de diseño; no es código desplegable ni autorización de producción.

## 1. Objetivo y límites

Definir el comportamiento del endpoint servidor-a-servidor que recibe alertas de comunidades registradas. El receptor vive exclusivamente en RACAM ARGENTINA. No modifica Tafí del Valle ni el backend comunitario.

El receptor:
- autentica criptográficamente a la comunidad emisora;
- valida el contrato completo antes de persistir;
- aplica replay protection e idempotencia;
- registra un incidente nacional mínimo y un recibo atómico;
- devuelve una respuesta no sensible;
- deja el incidente en revisión nacional cuando no exista cobertura territorial verificada.

No es un centro de despacho de emergencias ni garantiza asistencia policial, médica o de bomberos.

## 2. Ruta y transporte propuestos

- Método: HTTPS POST.
- Ruta lógica propuesta: `/functions/v1/alert-gps-ingest`.
- Content-Type: `application/json`.
- Tamaño máximo del cuerpo HTTP: **256 KiB** en el adaptador de laboratorio actual; el límite se aplica durante la lectura del stream, antes de parsear JSON. El valor es un límite técnico provisional para el receptor de laboratorio, no una autorización de producción. Debe revisarse junto con límites de descripción, metadatos de adjuntos y controles de abuso antes de aprobar la integración real.
- No aceptar CORS como mecanismo de autenticación.
- No aceptar credenciales `service_role`, claves publicables ni IDs de comunidad como prueba de identidad.
- La función no debe registrar cuerpos completos, firmas, correos ni referencias de transferencia en logs.

La ruta es una propuesta de diseño. No se creó ni desplegó ninguna Edge Function.

## 3. Autenticación del emisor

El emisor se resuelve exclusivamente desde el claim firmado `iss`, que debe coincidir con un slug registrado y activo. La clave se obtiene del registro nacional usando `iss + kid`; nunca se confía en una clave/JWK incluida en la solicitud.

Validar, en este orden lógico:
1. Existe una firma JWS con formato y estructura admitidos.
2. `alg` es exactamente `ES256`; rechazar `none`, algoritmos alternativos y confusión de algoritmos.
3. `kid` identifica una clave pública registrada, vigente y no revocada para ese emisor.
4. La firma verifica sobre los bytes exactos definidos por el formato JWS acordado.
5. Claims obligatorios presentes y tipados: `iss`, `aud`, `iat`, `exp`, `jti`, `purpose`, `schema_version`, `payload_sha256`.
6. `aud` coincide exactamente con `racam-argentina-alert-gps-ingest`; `purpose` coincide exactamente con `alert-gps-report`; versión admitida `1.1.0` para el cuerpo operativo sin identidad del denunciante.
7. `iat` y `exp` cumplen ventana máxima de 120 segundos, tolerancia de reloj explícita y límites de futuro/pasado.
8. `jti` tiene longitud/formato limitado y no fue consumido previamente.
9. SHA-256 del cuerpo HTTP original coincide en comparación de bytes con `payload_sha256`.
10. El JSON cumple el esquema y todas las reglas semánticas del contrato.

**Perfil criptográfico fijado para el prototipo local:** JWS compacto con payload incluido en `Authorization: Bearer`; header protegido `alg=ES256`, `typ=JWT`, `kid` registrado; firma JOSE R||S de 64 bytes (IEEE P1363); `payload_sha256` es SHA-256 de los bytes HTTP exactos, base64url sin padding; tolerancia de reloj de 30 segundos y vida máxima de 120 segundos. El perfil completo está en `docs/PERFIL_CRIPTOGRAFICO_ALERTA_GPS_V1.md`. Requiere revisión de seguridad antes de producción.

## 4. Validación del cuerpo

Validar antes de cualquier escritura:
- `incident_id`: UUID válido.
- `created_at` y timestamps: RFC3339 válidos, con límites razonables de antigüedad/futuro.
- `category_code`: código permitido y activo.
- `description`: texto plano, longitud máxima aprobada, sin HTML ejecutable ni datos prohibidos conocidos.
- `location`: latitud [-90,90], longitud [-180,180], precisión no negativa y acotada; método solo `gps` o `manual`.
- `territory_hint`: identificadores tratados como pistas, no como prueba de cobertura.
- `attachments`: debe ser array; cero a dos elementos. Si hay más de dos, rechazar el evento completo con 4xx y sin persistencia de negocio. Validar UUID, MIME permitido, tamaño entero positivo dentro del límite aprobado y referencia opaca con formato/longitud limitada.
- `reporter_admin`, `verified_email` y `reporter_email`: rechazarlos en el contrato operativo 1.1.0. No transferir ni persistir identidad del denunciante en la Etapa A. Una eventual excepción requiere contrato versionado separado y aprobación legal, aviso, retención y permisos específicos.
- Rechazar campos prohibidos del contrato y propiedades desconocidas sensibles; definir explícitamente si el esquema usa `additionalProperties: false`.

En la Etapa A no se descargan ni transfieren adjuntos y no se habilita su publicación. El receptor valida el máximo y la estructura, conserva solo lo estrictamente necesario para el recibo técnico y deja cualquier tratamiento de archivos bloqueado hasta la Etapa D aprobada.

## 5. Secuencia transaccional de aceptación

La validación criptográfica y estructural ocurre antes de la transacción. La aceptación de negocio ocurre dentro de una única transacción de base de datos/RPC:

1. Bloquear/serializar la clave lógica `(issuer_community_id, jti)` y verificar que no exista recibo previo.
2. Buscar `(issuer_community_id, incident_id)`.
3. Si existe y el hash coincide, pero el JTI es nuevo y válido, registrar el recibo de esta nueva aserción y devolver duplicado sin crear otro incidente ni reabrir estados.
4. Si existe y el hash difiere, rechazar como conflicto no sensible y enviar el caso a revisión técnica/auditoría sin sobrescribir el original.
5. Si el JTI ya existe, rechazar replay; nunca volver a ejecutar una aserción consumida. Cada reintento legítimo usa una aserción JWS nueva con JTI nuevo, iat/exp vigentes, el mismo incident_id y exactamente el mismo hash/cuerpo.
6. Si es una entrega nueva, insertar incidente con `status = received` y `routing_outcome = needs_review` como valor conservador inicial.
7. Insertar receipt y evento append-only `received` en la misma transacción.
8. Insertar tarea outbox solo si hay una acción posterior definida y autorizada; no generar derivaciones ficticias.
9. Commit; solo después devolver respuesta de aceptación.

La unicidad en base de datos es la autoridad final frente a solicitudes concurrentes. Un patrón de “consultar y luego insertar” sin constraints/transacción no es suficiente.

## 6. Respuestas HTTP

| Caso | HTTP | Código lógico | Datos |
|---|---:|---|---|
| Nueva recepción confirmada | 202 | `accepted` | `incident_id`, `receipt_status` |
| Reintento idéntico reconocido | 200 | `duplicate` | mismo `incident_id`, estado del recibo |
| JSON/campos inválidos | 400 | `invalid_payload` | mensaje genérico |
| Firma/claim/clave inválida | 401 | `invalid_assertion` | mensaje genérico |
| Emisor válido pero suspendido/no autorizado | 403 | `issuer_not_allowed` | mensaje genérico |
| Tamaño o adjuntos excedidos | 413 o 422 | `payload_limit_exceeded` | mensaje genérico |
| Mismo incidente con contenido diferente | 409 | `idempotency_conflict` | sin datos privados |
| Replay de JTI | 409 | `replay_detected` | mensaje genérico |
| Fallo temporal interno | 503 | `temporary_failure` | reintentar con mismo incident_id |

No incluir en respuestas: existencia de correo, datos del denunciante, clave pública interna, detalles de firma, SQL, nombres de tablas, coordenadas, destino privado o stack trace.

## 7. Reglas de privacidad y observabilidad

- No conservar coordenadas exactas en la nación en Etapa A. La ubicación exacta permanece en el proyecto de origen salvo decisión legal/operativa posterior.
- No crear un padrón nacional de residentes.
- No almacenar correo administrativo en Etapa A.
- No registrar DNI, teléfono, nombre, domicilio, respuestas del formulario, token, firma completa ni cuerpo íntegro.
- Logs técnicos: request ID, código de resultado, duración, versión de contrato, emisor interno pseudónimo y hash truncado solo si se justifica.
- Nunca registrar JWS completo, claves, tokens, referencias privadas de adjuntos ni contenido de descripción.
- Métricas: conteos agregados de aceptación/rechazo/replay/duplicado/latencia, sin PII.
- Retención de recibos y eventos debe tener política aprobada; no asumir conservación indefinida.

## 8. Seguridad de ejecución

- Función servidor-a-servidor con secretos solo en configuración segura del proyecto nacional.
- La clave privada de cada comunidad permanece en el backend de esa comunidad.
- La clave pública nacional se obtiene del registro interno; rotación y revocación deben ser inmediatas para nuevas solicitudes.
- No habilitar acceso SQL directo de `anon` ni `authenticated` a las tablas operativas.
- Mantener el esquema operativo fuera de Data API expuesta y comprobarlo en configuración del proyecto antes de cualquier prueba.
- No usar `SECURITY DEFINER` por conveniencia. Si una RPC privilegiada fuera imprescindible, justificarla, aislarla, restringir EXECUTE, fijar `search_path` y auditarla.
- No confiar en `user_metadata` para roles ni autorización.
- CORS/origin no autentica solicitudes servidor-a-servidor.
- Limitar tasa por emisor, tamaño de cuerpo y concurrencia; los límites concretos quedan por definir sin incurrir en cargos.

## 9. Pruebas de aceptación obligatorias

1. Firma ES256 válida de emisor activo: aceptación única.
2. Firma alterada: rechazo sin escritura.
3. Emisor desconocido, suspendido o clave revocada: rechazo.
4. `aud`, `purpose`, versión o ventana temporal incorrectos: rechazo.
5. Hash de cuerpo alterado: rechazo.
6. JTI repetido: replay controlado.
7. Mismo incidente + mismo hash concurrente: un único incidente.
8. Mismo incidente + hash distinto: conflicto; contenido original intacto.
9. Tres adjuntos: 4xx y cero escrituras de negocio.
10. Dos adjuntos válidos: aceptación del evento, sin transferencia/descarga/publicación en Etapa A.
11. JSON inválido, cuerpo excesivo y campos prohibidos: rechazo sin filtración.
12. Caída temporal de base de datos: 503; reintento seguro con mismo incident_id.
13. Inspección de logs/respuestas: ausencia de PII, coordenadas exactas, tokens y referencias privadas.
14. Pruebas de concurrencia y aislamiento entre emisores.
15. Pruebas de grants/RLS/Data API confirman que clientes no pueden leer ni escribir tablas operativas.

## 10. Decisiones pendientes antes de implementar

- Revisar el perfil JWS compacto y hash base64url con auditoría de seguridad antes de producción.
- Definir límites máximos del cuerpo, descripción, tamaño y dimensiones de imagen.
- Validar tolerancia de reloj de 30 segundos y política de replay/idempotencia en pruebas de integración.
- El correo `reporter_admin` queda excluido del contrato operativo 1.1.0; no se transfiere ni persiste en Etapa A.
- Definir si el receptor acepta eventos con 1–2 adjuntos aunque el procesamiento de archivos esté deshabilitado; propuesta: aceptar metadatos opacos solo si el emisor los envía, sin transferirlos ni publicarlos.
- Definir categorías y versionado del catálogo.
- Confirmar límites/cupo Free, backup recuperable, rollback y staging gratuito/aislado.
- Aprobar aviso legal, base jurídica, transferencia intercomunitaria, retención y borrado.
- Revisar y corregir el borrador SQL M001 antes de cualquier ejecución; no se considera aprobado ni ejecutable.

## 11. Estado de cambios

Este documento se incorpora únicamente como especificación técnica. Se creó un prototipo local aislado sin conexión a servicios ni persistencia; no es una Edge Function. No se creó migración ejecutable ni secreto; no se ejecutó SQL; no se modificaron tablas, RLS, Auth, Storage, funciones activas, Vercel ni la aplicación Tafí. No se generó costo.
