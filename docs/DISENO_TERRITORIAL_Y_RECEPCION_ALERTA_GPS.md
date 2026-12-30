# RACAM — Diseño de correspondencias territoriales y recepción/derivación de ALERTA GPS

Fecha: 30 de diciembre de 2026  
Repositorio: `Dogonik1912/RACAM-VECINOS`  
Rama: `main`  
Estado: diseño técnico documentado; no implementado ni aplicado.

## 1. Decisiones de arquitectura

1. Cada comunidad conserva su expediente operativo completo en su propio proyecto Supabase.
2. RACAM Argentina actúa como receptor, coordinador territorial y registro nacional mínimo. No se convierte en una base nacional de vecinos.
3. Cada incidente recibe un `incident_id` UUID una sola vez, en el backend comunitario que origina el reporte. Ese mismo ID se conserva en la recepción nacional, los reintentos, las derivaciones y las reasignaciones.
4. El receptor nacional impone unicidad por emisor + `incident_id`. Repetir un envío no crea otro incidente.
5. Las transferencias se autentican servidor a servidor mediante el contrato independiente `alert-gps-event.v1.json`. No se reutiliza `identity-assertion.v1.json`.
6. La aplicación web, CORS, una clave publicable, el slug declarado por el cliente o una clave service-role compartida nunca autentican a una comunidad.

## 2. Registro de correspondencias territoriales RACAM–Georef

### 2.1 Propósito

El registro expresa qué unidades territoriales oficiales están cubiertas realmente por cada comunidad RACAM. No es un padrón de habitantes ni una copia completa de Georef. Se completa de manera gradual, cuando una comunidad se habilita o cuando una alerta requiere revisión.

### 2.2 Estructura lógica propuesta

Cada correspondencia versionada debe contener:

| Campo | Finalidad |
|---|---|
| `id` | UUID propio de la correspondencia |
| `community_id` | Comunidad RACAM destinataria |
| `georef_entity_type` | Tipo oficial: `locality`, `municipality` u otro tipo expresamente aprobado |
| `georef_id` | Identificador oficial estable de esa entidad |
| `province_georef_id` | Contexto provincial, cuando esté disponible |
| `department_georef_id` | Contexto departamental, cuando esté disponible |
| `coverage_mode` | `exact_entity` o `approved_multi_entity` |
| `status` | `candidate`, `verified`, `suspended`, `expired` |
| `valid_from`, `valid_to` | Vigencia de la relación |
| `verified_by`, `verified_at` | Administrador nacional responsable y fecha |
| `evidence_source` | Fuente oficial o evidencia administrativa consultada |
| `scope_notes` | Descripción breve y explícita del alcance aprobado |
| `created_at`, `updated_at` | Trazabilidad técnica |

La relación se versiona: una corrección no borra la anterior; la suspende/cierra y crea una nueva versión. No se guarda una geometría inventada ni se infiere cobertura a partir de un centroide.

### 2.3 Reglas de integridad y asignación

- Una fila `candidate` nunca habilita asignación automática.
- Solo una correspondencia `verified`, vigente y sin conflicto puede participar en el enrutamiento automático.
- Para una comunidad de localidad, el tipo preferido es `locality` y el ID debe ser el de esa localidad.
- Una correspondencia a municipio solo se admite si la comunidad fue aprobada expresamente para cubrir el municipio completo; no equivale a cubrir una localidad dentro de él.
- `approved_multi_entity` representa varias entidades identificadas por filas explícitas; no una expansión implícita a todo un departamento.
- No usar nombres aproximados, CP, provincia, departamento, municipio no aprobado ni centroides como prueba suficiente.
- No permitir dos comunidades activas con cobertura automática contradictoria sobre la misma entidad y vigencia. Los solapamientos excepcionales requieren resolución administrativa documentada y no se resuelven por prioridad arbitraria.
- Registrar autor, fecha, fuente/ID y notas de evidencia. Revisar la correspondencia cuando cambie la comunidad, la fuente territorial o el alcance de servicio.
- Si falta el ID, la vigencia, la verificación o existe conflicto, el resultado es `national_review`.

### 2.4 Alta progresiva y revisión

1. El administrador nacional selecciona una comunidad existente.
2. Busca la entidad territorial candidata mediante identificador o consulta puntual a Georef.
3. Comprueba que la entidad corresponde al alcance real declarado por la comunidad.
4. Registra fuente, identificador, alcance, evidencia y vigencia.
5. Otro control de validación debe detectar conflictos con otras coberturas activas.
6. La correspondencia queda `verified` solo tras revisión administrativa autorizada.
7. La asignación automática se habilita únicamente para esa correspondencia verificada.

No se descargan catálogos completos ni se intenta completar masivamente los 22.784 registros. Las llamadas a Georef son puntuales, desde backend, con timeout, cuota, caché y fallback nacional.

### 2.5 Situación inicial

La inspección de solo lectura del 30-12-2026 encontró una comunidad activa, Tafí del Valle, con departamento y `georef_id` sin completar en la localidad asociada; tampoco hay geometrías en el catálogo local. Por tanto, el registro inicial de Tafí debe comenzar como `candidate` y permanecer en revisión nacional hasta verificar su entidad y cobertura. No se habilita asignación automática por el solo hecho de que la comunidad esté activa.

## 3. Flujo de recepción y derivación

### 3.1 Origen comunitario

1. El backend comunitario autentica la sesión del vecino y comprueba que puede enviar alertas.
2. Verifica la sesión del usuario y obtiene la identidad únicamente para la gestión local comunitaria; no la incluye en el evento nacional 1.1.0.
3. Crea el incidente local y genera una sola vez `incident_id`.
4. Guarda el expediente operativo privado y sus fotografías en el proyecto comunitario.
5. Prepara una proyección nacional permitida, firma el evento con la clave privada de esa comunidad y envía HTTPS al receptor nacional.
6. Si hay error de red, conserva el incidente y reintenta con el mismo `incident_id`; no crea un reporte nuevo.

### 3.2 Validación nacional

El receptor verifica, antes de persistir:
- emisor activo y clave pública previamente registrada;
- firma ES256, `aud`, `purpose`, versión, tiempo de emisión y expiración;
- hash del cuerpo firmado, identificador `jti` y protección anti-replay;
- esquema, campos, límites, coordenadas y referencias de adjuntos;
- unicidad de emisor + `incident_id`.

El `jti` identifica una entrega firmada y se consume una sola vez. El `incident_id` identifica el incidente y permanece estable en todos los reintentos y cambios de destino. Son identificadores distintos y no deben confundirse.

### 3.3 Recepción y estados

- Coincidencia territorial verificada y única: `assigned`, sujeto a confirmación de recepción de la comunidad destino.
- Falta de correspondencia, baja precisión, ambigüedad, error Georef o conflicto: `national_review`.
- No existe comunidad activa para el territorio: `national_review` con `routing_outcome = no_active_community`; no se utiliza un estado `national_only`.
- Reasignación administrativa: conserva el mismo `incident_id`, registra destino anterior/nuevo y motivo; nunca inserta un segundo incidente lógico.
- La comunidad destino confirma la recepción con un evento autenticado y el mismo `incident_id`; luego actualiza sus estados operativos mediante eventos versionados.

El panel nacional conserva la responsabilidad hasta que el destino confirme recepción. Un timeout no equivale a recepción.

## 4. Modelo lógico de datos (propuesta, no SQL ejecutable)

### 4.1 Registro territorial

- `community_territory_mappings`: correspondencias versionadas, identificadores Georef, alcance, estado, vigencia y evidencia.
- Restricción de unicidad para impedir coberturas automáticas activas duplicadas en la misma entidad, salvo excepción revisada.
- La tabla solo la modifica backend nacional con autorización administrativa; sin acceso directo de `anon` o `authenticated`.

### 4.2 Recepción nacional

- `alert_incidents`: una fila por incidente lógico, con `incident_id`, comunidad emisora, estado, categoría, fechas, ubicación precisa restringida, ubicación pública generalizada, comunidad destino y proyección publicable.
- `alert_deliveries`: recepción de eventos, `issuer`, `jti`, versión, hash, fecha, resultado e idempotencia.
- `alert_routing_events`: historial append-only de revisión, asignación, reasignación y confirmación de destino.
- `alert_audit_log`: acciones administrativas críticas y borrados; sin permisos de actualización/borrado desde los roles de aplicación.
- Los adjuntos públicos sanitizados y las referencias privadas deben separarse; no publicar URLs privadas ni metadatos EXIF/GPS.

Estas son entidades conceptuales. Los nombres, tipos, claves foráneas, retención, índices, particionado y políticas RLS deben revisarse contra el proyecto nacional definitivo antes de escribir una migración.

### 4.3 Datos que no se replican

No enviar nombre, DNI, correo, teléfono, domicilio, respuestas de formularios, roles comunitarios, contraseñas ni tokens. El contrato operativo 1.1.0 excluye toda identidad del denunciante; no crear un campo nacional de correo. Cualquier excepción exige contrato separado y aprobación expresa documentada.

Las fotografías no se exponen mediante URL pública. El diseño de transferencia de adjuntos debe usar referencias opacas, de vida breve y uso limitado; el backend receptor valida contenido y vuelve a generar derivados sin EXIF antes de publicación.

## 5. Contrato servidor a servidor

El contrato `supabase/contracts/alert-gps-event.v1.json` define el mensaje y controles. Puntos clave:

- Clave privada ES256 exclusiva por comunidad y guardada en secretos del proyecto comunitario.
- Clave pública registrada por RACAM Argentina fuera de banda, con `key_id`, estado, fechas de vigencia y rotación.
- JWT/JWS con claims técnicos mínimos y hash SHA-256 del cuerpo exacto; los datos personales del reporte no forman parte de los claims del token.
- El cuerpo HTTPS contiene únicamente la proyección operativa permitida por el contrato 1.1.0; no contiene identidad ni correo del denunciante.
- Ventana máxima de 120 segundos, `jti` único, audiencia fija y propósito exclusivo.
- El receptor consume `jti` de forma atómica y aplica idempotencia independiente por `issuer + incident_id`.
- Rotación de claves con período de solapamiento limitado, revocación inmediata y registro de auditoría.
- No compartir service-role keys entre proyectos; no confiar en CORS ni en headers aportados por el navegador.

## 6. Reasignación sin duplicación

El incidente nacional funciona como registro de coordinación con ID estable. La reasignación:
1. Inserta un evento de auditoría con destino anterior, destino nuevo, actor, hora y motivo.
2. Cambia el destino actual mediante una operación transaccional.
3. Envía una orden firmada al proyecto destino usando el mismo `incident_id`.
4. El proyecto destino crea/actualiza una proyección operativa con clave única `incident_id`; si ya existe, devuelve el registro existente.
5. La bandeja nacional no marca recepción completa hasta recibir confirmación autenticada.
6. El proyecto de origen conserva el expediente original según la política de retención; el nuevo destino recibe solo los datos operativos necesarios y autorizados.

La transferencia de adjuntos debe ser controlada, temporal y auditable. No se copian formularios ni datos de identidad local. La política de conservación/eliminación del expediente original y la base legal para transferir datos entre comunidades deben aprobarse antes de producción.

## 7. Seguridad, privacidad y pruebas requeridas

- RLS habilitado y denegación directa para clientes; funciones de servidor con autorización por rol y ámbito.
- Verificación de emisor y clave pública registrada; jamás aceptar una clave adjunta al evento.
- Pruebas de firma inválida, hash alterado, emisor desconocido, audiencia incorrecta, token vencido, `jti` repetido, incidente duplicado y reintentos concurrentes.
- Pruebas de no duplicación al reasignar entre proyectos y ante pérdida de respuesta HTTP.
- Pruebas de aislamiento entre comunidad A, comunidad B y administración nacional.
- Pruebas de que correo, coordenadas exactas, referencias privadas y EXIF nunca llegan al mapa público.
- Límites de tamaño, frecuencia, tipos MIME, cuotas Georef, timeout, circuit breaker y fallback.
- Auditoría append-only para recepción, derivación, reasignación y eliminación.
- Definir retención, consentimiento, base legal, transferencia intercomunitaria y derechos antes de producción.

## 8. Decisiones pendientes antes de SQL e implementación

1. Aprobar la política de retención del expediente original al reasignar.
2. Definir la base legal/aviso de privacidad para transferir los datos operativos mínimos a otra comunidad.
3. Definir el mecanismo definitivo de adjuntos privados entre proyectos aislados.
4. Confirmar el proyecto Supabase nacional independiente y su disponibilidad/cupo, sin crear proyectos ni cambiar el plan en esta etapa.
5. Verificar y aprobar las correspondencias territoriales reales de cada comunidad.
6. Diseñar migraciones, grants, RLS, claves públicas, rotación y pruebas sobre un entorno aislado autorizado.

## 9. Límites

Este archivo y el contrato describen diseño. No crean tablas, claves, secretos, buckets, funciones, endpoints ni pantallas. No modifican Supabase, Auth, Storage, Vercel ni aplicaciones desplegadas. No se ha realizado despliegue. La implementación requiere autorización específica y revisión de seguridad.


## 10. Decisiones complementarias de conservación y adjuntos

Se documentó el criterio técnico conservador para custodia del expediente original, transferencia mínima entre comunidades, fotografías privadas, sanitización de derivados, aviso al vecino y condiciones legales previas a producción:

- `docs/DECISIONES_RETENCION_Y_ADJUNTOS_ALERTA_GPS.md`

Reglas principales:
- El proyecto comunitario de origen conserva el expediente fuente conforme a una política de retención que debe aprobarse; reasignar no lo borra.
- El destino recibe solo una proyección operativa mínima.
- Los originales fotográficos permanecen privados; los derivados públicos se re-codifican y se limpian de EXIF/GPS.
- La transferencia de archivos usa autorización servidor-a-servidor de un solo uso, limitada por incidente, archivo, destinatario y vencimiento.
- Sin base jurídica, aviso y revisión legal aprobados, no se activa transferencia intercomunitaria automática; la alerta permanece en revisión nacional.

El criterio es de diseño y no fija plazos legales ni sustituye asesoría jurídica.


## 11. Diccionario de datos y matriz de permisos

Se agregó el modelo lógico por ámbito, la separación de datos públicos/privados, las entidades propuestas y la matriz de permisos por actor:

- `docs/MODELO_DATOS_Y_PERMISOS_ALERTA_GPS.md`

El documento mantiene RLS deny-by-default y exige que toda escritura/derivación pase por backend autorizado. La matriz es un diseño mínimo de privilegio, no una política RLS ya aplicada.


## 12. Máquina de estados y pruebas de aceptación

Se agregó la máquina de estados canónica, transiciones autorizadas, reglas de confirmación/reasignación, rechazo y reapertura, y matrices de pruebas funcionales y de seguridad:

- `docs/MAQUINA_ESTADOS_Y_PRUEBAS_ALERTA_GPS.md`

La máquina rechaza transiciones no listadas; la confirmación del destino es obligatoria; los fallos técnicos no se convierten en rechazo del vecino; y todo reintento/reasignación conserva el mismo `incident_id`.


## 13. Armonización con decisiones canónicas v1 — 30 de diciembre de 2026

La decisión canónica vigente está en `docs/DECISIONES_CANONICAS_ALERTA_GPS_V1.md`. En caso de discrepancia prevalece ese documento. Los estados operativos válidos son `received`, `national_review`, `assigned`, `community_received`, `in_progress`, `resolved`, `rejected` y `reassigned`. La ausencia de comunidad activa se representa como `status = national_review` y `routing_outcome = no_active_community`; `national_only` no es un estado. La asignación automática requiere correspondencia territorial única, verificada, vigente y sin conflicto. El límite de adjuntos es cero a dos fotografías y se valida en el receptor nacional.


## Actualización de privacidad — contrato operativo 1.1.0

Este documento queda armonizado con `supabase/contracts/alert-gps-event.v1.json` versión 1.1.0. Toda referencia histórica a un correo verificado en el historial nacional queda sustituida por la regla vigente: no transferir ni persistir identidad del denunciante. Las futuras excepciones requieren contrato separado y aprobación expresa. Esta actualización es documental y no modifica sistemas desplegados.
