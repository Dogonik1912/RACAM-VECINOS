# RACAM Argentina — Perfil criptográfico ALERTA GPS v1

Fecha: 30 de diciembre de 2026  
Estado: decisión técnica documental para prototipo local; no autoriza producción.

## 1. Decisión

Se adopta **JWS compacto con payload incluido** como aserción de autenticación, enviado en:

`Authorization: Bearer <JWS_COMPACT>`

El cuerpo HTTP sigue siendo JSON independiente. El JWS no contiene el reporte ni datos personales: contiene únicamente claims técnicos y el hash del cuerpo. El receptor calcula SHA-256 sobre los bytes exactos recibidos del cuerpo HTTP, antes de decodificar JSON, y compara el resultado con el claim firmado.

No se usa JWS detached ni se canonicaliza/reserializa el cuerpo para calcular el hash.

## 2. Header protegido JWS

El header protegido debe contener exactamente los campos admitidos por la implementación:
- `alg`: `ES256`.
- `kid`: identificador de clave pública registrado para el emisor.
- `typ`: `JWT`.

Rechazar `alg=none`, algoritmos alternativos, headers críticos desconocidos, `jku`, `x5u`, claves embebidas y cualquier mecanismo de descubrimiento de claves desde la solicitud. La clave pública se obtiene exclusivamente del registro nacional mediante `iss + kid`.

La firma JWS ES256 usa la representación JOSE de 64 bytes `R || S` (IEEE P1363), no DER.

## 3. Claims firmados

Claims requeridos:
- `iss`: slug de comunidad registrada y activa.
- `aud`: exactamente `racam-argentina-alert-gps-ingest`.
- `iat`: NumericDate entero UTC.
- `exp`: NumericDate entero UTC, mayor que `iat`.
- `jti`: identificador aleatorio de un solo uso, entre 16 y 256 caracteres.
- `purpose`: exactamente `alert-gps-report`.
- `schema_version`: exactamente `1.1.0` en el contrato de evento ALERTA GPS vigente.
- `payload_sha256`: digest SHA-256 de los bytes exactos del cuerpo HTTP, codificado como base64url sin padding.

No incluir correo, DNI, teléfono, nombre, domicilio, coordenadas, descripción, tokens ni datos del formulario en la aserción.

## 4. Ventana temporal

- `exp` debe ser posterior a `iat`.
- `exp - iat` no puede superar 120 segundos.
- Tolerancia de reloj: 30 segundos.
- Rechazar `iat` mayor que hora actual + 30 segundos.
- Rechazar `exp` menor que hora actual - 30 segundos.
- El emisor debe generar una aserción nueva para cada transmisión, con JTI nuevo y ventana temporal actualizada.

La tolerancia debe aplicarse de forma idéntica en todas las implementaciones y quedar cubierta por vectores de prueba.

## 5. Hash del cuerpo

1. Leer el cuerpo HTTP como bytes, con límite de tamaño aplicado antes de procesarlo.
2. Calcular SHA-256 directamente sobre esos bytes.
3. Codificar el digest en base64url sin `=` final.
4. Comparar en tiempo constante con el claim firmado.
5. Solo después de verificar firma y hash, parsear JSON y validar el esquema.

Un cambio de espacios, saltos de línea, orden de propiedades o codificación UTF-8 cambia el hash y requiere una nueva aserción firmada. El emisor conserva los bytes exactos para reintentar el mismo contenido.

## 6. Reintentos y replay

- Cada intento de transporte lleva un JWS nuevo y un JTI nuevo.
- El cuerpo, `incident_id` y `payload_sha256` se conservan idénticos en reintentos del mismo evento.
- Una JTI consumida nunca se vuelve a procesar.
- La clave idempotente de negocio es `iss + incident_id`; el hash permite distinguir reintento idéntico de conflicto de contenido.
- Consumo de JTI, recibo e incidente se deben confirmar en una única transacción de base de datos.
- Reasignaciones posteriores conservan el `incident_id`, pero son eventos operativos nuevos; no se reutiliza el JTI de recepción.

## 7. Cabeceras y transporte

- HTTPS obligatorio.
- `Content-Type: application/json`.
- Una única cabecera `Authorization: Bearer` con JWS compacto.
- Rechazar cabeceras de autorización duplicadas, tokens múltiples, token en query string o token en body.
- No registrar la cabecera Authorization ni el JWS.
- CORS no participa en la autenticación servidor-a-servidor.

## 8. Vectores de prueba

La suite local genera en tiempo de ejecución pares ES256 efímeros y aserciones válidas; no se almacenan claves privadas en GitHub. Debe probar:
- firma válida y alterada;
- algoritmo, kid, emisor y claims inválidos;
- hash del cuerpo coincidente y divergente;
- límites temporales y tolerancia;
- JTI repetido y JTI nuevo para reintento;
- bytes del cuerpo modificados;
- longitud/formato de JTI y claims con tipos incorrectos.

Las claves efímeras de los tests no son claves de comunidad y jamás se reutilizan en staging o producción.

## 9. Estado

Este perfil cierra la ambigüedad JWS/hash para el prototipo local. No implementa un receptor conectado a Supabase, no registra comunidades reales, no crea secretos ni despliega Edge Functions. La política de firma debe someterse a revisión de seguridad antes de producción.
