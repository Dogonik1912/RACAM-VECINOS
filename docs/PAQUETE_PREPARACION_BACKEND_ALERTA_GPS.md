# RACAM Argentina — Paquete de preparación de backend ALERTA GPS

Fecha: 30 de diciembre de 2026  
Rama: `main`  
Tipo: preparación técnica basada en inspección real; no es migración ni código desplegable.

## 1. Estado real del backend nacional inspeccionado

Proyecto objetivo: Supabase `RACAM ARGENTINA`, ref `rmttldhnccirmvxgbmzw`, región `sa-east-1`. Proyecto comunitario `RACAM VECINOS` (`xmkztxreosmcaffrikfd`) excluido.

La consulta de solo lectura al esquema `racam_national` devolvió estas 12 tablas:

- `identities`
- `access_codes`
- `communities`
- `audit_log`
- `admins`
- `content_items`
- `content_sections`
- `media_assets`
- `content_cards`
- `content_fields`
- `localities`
- `postal_codes`

RLS está habilitado en las 12 tablas. No se deben agregar políticas genéricas para `authenticated`: el diseño vigente es deny-by-default y no se verificó necesidad de acceso directo desde clientes. Las nuevas entidades de ALERTA GPS deben ubicarse en esquema no expuesto `private`, con grants mínimos y RLS de defensa en profundidad.

El proyecto tiene siete migraciones aplicadas y dos Edge Functions activas (`national-directory` y `national-cms`). No se encontraron entidades ni funciones de ALERTA GPS.

## 2. Hallazgos que condicionan la implementación

1. **No copiar el patrón CMS sin endurecerlo.** `national-cms` usa una credencial privilegiada en servidor y valida manualmente la sesión/rol. Toda nueva acción debe repetir validación por endpoint, ámbito y rol; CORS/origin no es autenticación.
2. **Auditoría transaccional.** En el CMS existente, varias operaciones y el registro de auditoría se ejecutan como llamadas separadas. ALERTA GPS debe guardar mutación + evento/outbox/auditoría de forma atómica en RPC/transacción, sin depender de una segunda llamada posterior.
3. **No reutilizar el bucket público.** `racam-national-media` es institucional y público. No guardar allí originales, evidencias ni transferencias privadas de ALERTA GPS.
4. **No abrir las tablas operativas.** RLS habilitado sin políticas significa acceso directo denegado; preservar esa condición hasta que exista una matriz probada de permisos.
5. **Auth pendiente de revisión.** Security Advisor informa protección de contraseñas filtradas deshabilitada. Es una advertencia preexistente, no se modificó y no debe cambiarse como parte automática de ALERTA GPS.
6. **Territorio aún no habilitado.** Los datos actuales no demuestran cobertura geográfica verificada para asignación automática. Los reportes iniciales deben poder recibirse y quedar en `national_review`.
7. **Sin staging Supabase gratuito confirmado.** No hay rama de desarrollo Supabase. No crear una rama paga ni utilizar Tafí como entorno de pruebas.

## 3. Secuencia de construcción propuesta — sin desplegar

### Etapa A — Núcleo nacional, sin datos personales ni adjuntos
- Crear en esquema privado el registro de comunidades emisoras y claves públicas ES256.
- Crear incidentes nacionales mínimos, recibos/JTI, eventos append-only y outbox.
- Imponer unicidad por emisor + `incident_id` y por emisor + `jti`.
- Validar firma, audiencia, propósito, versión, expiración, hash y replay antes de persistir.
- Aplicar el máximo de dos adjuntos en el receptor aunque la primera etapa no procese archivos.
- Mantener todos los clientes sin acceso SQL directo.

### Etapa B — Revisión nacional y derivación
- Incorporar correspondencias territoriales versionadas y verificadas.
- Por defecto, mapping inexistente/ambiguo/no verificado produce `national_review`.
- Solo un mapping único, verificado, vigente y sin conflicto habilita `assigned`.
- Usar `assignment_version`, outbox y confirmación firmada del destino.
- Reasignación serializada; un destino anterior no puede confirmar una versión revocada.

### Etapa C — Panel y consulta pública
- Endpoints administrativos con autorización de rol nacional verificada en servidor.
- Endpoints separados para acciones y lectura; no reutilizar rutas CMS.
- Mapa público servido exclusivamente desde una proyección allowlist sanitizada.
- No exponer correo, coordenadas exactas, IDs Auth, notas internas ni referencias privadas.
- El correo administrativo restringido queda desactivado hasta aprobación legal y definición de acceso específico.

### Etapa D — Adjuntos (bloqueada)
- Solo tras aprobación legal/retención y especificación de escaneo/recodificación.
- Bucket privado separado, cuarentena, inspección binaria, recodificación y eliminación EXIF/GPS.
- Originales bajo custodia del proyecto comunitario de origen; derivados públicos moderados.
- Máximo dos imágenes por incidente, tamaño/dimensiones definidos y límites de abuso.

## 4. Puertas obligatorias antes de aplicar SQL o desplegar

- Confirmar backup recuperable y procedimiento de restauración; hoy no está verificado.
- Confirmar límites/cupo del plan Free y que la operación concreta no genere cargos.
- Aprobación legal del aviso, base jurídica, transferencias y retención.
- Definir si el backend nacional necesita coordenadas exactas; opción por defecto: no conservarlas si la referencia territorial generalizada basta.
- Verificar administradores nacionales y permisos por acción.
- Verificar mappings territoriales; Tafí no se autoasigna por el mero hecho de estar activa.
- Pruebas automatizadas de firma, replay, idempotencia, concurrencia, aislamiento, auditoría y filtración.
- Rollback probado.
- Autorización específica para cada operación productiva.

## 5. Decisiones canónicas aplicables

- Estados: `received`, `national_review`, `assigned`, `community_received`, `in_progress`, `resolved`, `rejected`, `reassigned`.
- No existe estado `national_only`; ausencia de comunidad se expresa como `national_review` + `routing_outcome = no_active_community`.
- Máximo dos fotografías; el receptor rechaza eventos que excedan el máximo.
- Cada alerta conserva un `incident_id` estable en recepción, reintentos y reasignaciones.
- Ningún reporte se descarta por fallos de Georef o red.
- No hay conexión prometida con policía, bomberos o ambulancias.

## 6. Alcance de este paquete

Se preparó a partir de consultas de solo lectura y documentación del repositorio. No se creó SQL ni migración, no se modificaron tablas, RLS, Auth, Storage, secretos o Edge Functions; no se ejecutaron pruebas de escritura y no hubo despliegue. No se modificó RACAM VECINOS ni Tafí del Valle.
