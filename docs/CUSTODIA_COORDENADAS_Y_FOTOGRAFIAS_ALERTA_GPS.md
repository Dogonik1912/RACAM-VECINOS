# RACAM — Custodia de coordenadas y fotografías en ALERTA GPS

Fecha: 30 de diciembre de 2026  
Estado: diseño técnico conservador; no implementado, no es autorización legal ni de despliegue.  
Contrato de ingreso considerado: `supabase/contracts/alert-gps-event.v1.json` versión 1.1.0.

## 1. Propósito y límite real del contrato

El contrato 1.1.0 transmite a RACAM Argentina una proyección operativa que incluye coordenadas, precisión, método y hora de captura; también incluye descripción y referencias privadas temporales de adjuntos. Por lo tanto, no sería correcto afirmar que la nación nunca recibe coordenadas o descripción: el Edge Runtime las recibe transitoriamente en el cuerpo HTTPS para validar el hash y procesar el evento.

La regla de esta etapa es distinta: **recepción transitoria no equivale a autorización para persistir, indexar, registrar en logs o publicar esos datos**. El receptor actual sigue devolviendo HTTP 503 y no persiste el incidente. No habilitar persistencia hasta aprobar el modelo completo que sigue.

El contrato 1.1.0 excluye identidad y correo del denunciante. Esa exclusión no elimina el riesgo de que una descripción libre contenga accidentalmente datos personales de terceros; la descripción debe tratarse como contenido privado y no publicarse sin revisión.

## 2. Custodia en origen

El proyecto comunitario de origen conserva el expediente fuente:
- identidad de cuenta y vínculo con el reporte;
- descripción original;
- coordenadas GPS/manuales, precisión y hora;
- fotografías originales y sus metadatos, dentro de Storage privado;
- aviso/versión de privacidad y auditoría local.

El navegador no escribe directamente en el ámbito nacional ni decide emisor, destino, estado o permisos. El backend comunitario valida sesión, crea un `incident_id` estable, valida archivos y genera la proyección firmada 1.1.0.

La identidad no se incorpora al evento nacional. Los originales fotográficos nunca se colocan en el bucket institucional público `racam-national-media`.

## 3. Tratamiento en RACAM Argentina

### 3.1 Mientras se procesa la solicitud

- Leer el cuerpo solo en memoria para verificar hash, esquema y firma.
- No registrar cuerpo, descripción, coordenadas, referencias de adjuntos, Authorization, JWS ni tokens en logs/traces/errores.
- No copiar esos valores a métricas, auditoría, analytics, mensajes de excepción o herramientas de observabilidad.
- No persistir la solicitud hasta que el diseño de almacenamiento y retención esté aprobado.
- Responder 503 mientras no exista transacción durable completa. No responder 202 ni mostrar «recibida» al vecino.

### 3.2 Persistencia nacional mínima propuesta

Como valor por defecto, el registro nacional durable debe conservar:
- `incident_id`, comunidad emisora y hash del cuerpo;
- categoría, estado y resultado territorial;
- IDs Georef verificados, versión de mapping y área pública generalizada;
- fechas técnicas mínimas, recibos, JTI y eventos de coordinación;
- descripción operativa solo si se define y aprueba su minimización/retención;
- referencias opacas de adjuntos solo mientras exista una transferencia autorizada pendiente, con expiración y consumo de un solo uso.

**No crear columnas nacionales permanentes de latitud/longitud exactas ni tablas de identidad/correo del denunciante en Etapa A.** El resolver territorial puede usar las coordenadas recibidas transitoriamente para producir una decisión territorial; persiste solo el resultado verificado y el área generalizada. Si la operación exige conservar precisión exacta, se requiere decisión específica de finalidad, necesidad, responsables, roles, retención, borrado y auditoría antes de añadir cualquier columna o tabla.

### 3.3 Derivación y ubicación operativa

El destino necesita la ubicación necesaria para actuar, pero no debe obtenerla mediante acceso abierto al expediente nacional. La opción preferida es una entrega servidor-a-servidor controlada desde el proyecto custodio de origen hacia el destino confirmado:
1. RACAM Argentina asigna un destino solo con mapping único, vigente y verificado o decisión manual auditada.
2. La nación emite una autorización firmada y de vida breve, vinculada a `incident_id`, destino, versión de asignación y propósito.
3. El destino solicita al origen únicamente la proyección operativa autorizada.
4. El origen valida firma, destino vigente, vencimiento y uso único; entrega ubicación/descrición necesarias y adjuntos aprobados por canal autenticado.
5. El destino confirma recepción firmada; la nación conserva recibo y trazabilidad, no el expediente fuente.
6. Si no existe autorización legal/operativa aprobada o el origen no está disponible, la alerta queda en `national_review`; no se inventa ni se aproxima la ubicación.

Este flujo requiere un contrato de transferencia/acuse separado y versionado. No está implementado por el contrato de ingreso 1.1.0 y no debe improvisarse reutilizando sus referencias temporales.

## 4. Fotografías: originales, cuarentena y derivados

### En origen
- Aceptar cero, una o dos imágenes; formatos JPEG, PNG o WebP.
- Validar contenido real, tamaño y dimensiones; no confiar solo en extensión/MIME del cliente.
- Guardar originales en Storage privado y en cuarentena hasta validar/analizar.
- Re-codificar para eliminar EXIF/GPS, miniaturas y metadatos no necesarios.
- Mantener referencia y hash privados ligados a `incident_id`; no exponer rutas ni URLs firmadas.

### Transferencia a destino
- No transferir fotos automáticamente al recibir el evento nacional.
- Usar autorización de un solo uso ligada a incidente, archivo, destino, versión de asignación y expiración.
- El destino vuelve a validar el binario y lo almacena en su propio espacio privado.
- Reasignación revoca autorizaciones del destino anterior; se emite una autorización nueva para el destino vigente.
- Los originales siguen bajo custodia del origen según política de retención aprobada.

### Mapa público
- Nunca usar originales ni referencias privadas.
- Crear un derivado independiente, recodificado, sin EXIF/GPS ni miniaturas, sujeto a moderación y aprobación.
- Publicar solo desde una proyección allowlist. La URL pública, si se aprueba, corresponde únicamente al derivado sanitizado.
- Retirar el derivado cuando se retire la publicación o venza la política aprobada; registrar la acción sin incluir datos privados.

## 5. Descripción y minimización

La descripción 1.1.0 es texto libre y puede contener nombres, teléfonos, domicilios u otros datos de terceros. Hasta que exista un mecanismo de minimización probado:
- tratarla como privada;
- no mostrarla en el mapa ni en feeds públicos;
- no incluirla en logs, correos, notificaciones ni auditoría;
- separar texto fuente de un resumen operativo revisado;
- moderar y aprobar el resumen antes de publicarlo o derivarlo;
- definir longitud máxima, categorías y reglas de redacción en una versión futura del contrato.

No afirmar que el contrato 1.1.0 garantiza ausencia de PII dentro de la descripción libre; garantiza que no incluye campos estructurados de identidad del denunciante.

## 6. Acceso y auditoría

- Administradores comunitarios de origen: expediente de su comunidad según rol.
- Administradores del destino: solo proyección operativa recibida para incidentes asignados a su comunidad.
- Administración nacional: coordinación, mapping, estados, recibos y reasignaciones; sin acceso rutinario a expediente fuente, identidad ni originales.
- Workers: credenciales separadas por proyecto y propósito; no compartir service-role keys.
- Auditoría: registrar actor/servicio, acción, incidente, ámbito, resultado y fecha. No registrar contenido, coordenadas exactas, correos, tokens, URLs firmadas ni binarios.
- Acceso excepcional a precisión o evidencia: denegado por defecto; requiere autorización independiente, motivo, alcance, vencimiento y auditoría.

RLS y Storage policies son defensa adicional; deben probarse junto con grants, endpoints, RPC y workers. Los clientes no reciben permisos directos sobre tablas privadas.

## 7. Retención y borrado — decisiones bloqueantes

No fijar plazos arbitrarios. Antes de producción deben aprobarse:
1. responsable del tratamiento y finalidad de cada proyecto;
2. base jurídica y aviso al vecino;
3. plazos separados para expediente fuente, originales, derivados, referencias temporales, recibos, JTI y auditoría;
4. suspensión legal de borrado cuando corresponda;
5. borrado coordinado entre DB y Storage, incluidas copias y derivados;
6. evidencia de borrado sin conservar el contenido eliminado;
7. derechos del titular y proceso de solicitud/revisión.

La expiración de una referencia de transferencia no elimina por sí sola el original. La reasignación tampoco borra el expediente del origen.

## 8. Pruebas de aceptación antes de persistir o transferir

- Solicitud válida 1.1.0: coordenadas y descripción no aparecen en logs, traces ni errores.
- El receptor sigue devolviendo 503 hasta que exista persistencia transaccional aprobada.
- No existe columna/tabla nacional de identidad/correo ni coordenadas exactas en el esquema Etapa A.
- Resolver territorial usa coordenadas transitoriamente y persiste solo mapping verificado/área generalizada.
- El destino no puede recuperar ubicación/archivos sin autorización firmada vigente.
- Referencia de adjunto vencida, repetida, revocada o de otro destino: denegada.
- Reasignación revoca la autorización anterior y mantiene el mismo `incident_id`.
- Originales y derivados están separados; el derivado público no contiene EXIF/GPS ni metadatos residuales.
- Texto libre con PII no se publica sin minimización/moderación.
- RLS, grants, Storage, workers y APIs se prueban con actores de comunidades distintas.
- Fallos de Storage/red no generan éxito ficticio ni pérdida del expediente de origen.

## 9. Estado

Este documento es un diseño de custodia y flujo, no una implementación. No crea tablas, migraciones, buckets, políticas, claves, endpoints ni funciones. No ejecuta SQL ni modifica Supabase, Vercel, Auth, Storage, producción, `main` o Tafí del Valle. La respuesta 503 continúa siendo obligatoria.
