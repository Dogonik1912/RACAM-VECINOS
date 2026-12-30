# RACAM Argentina — Revisión previa del backend nacional para ALERTA GPS

Fecha: 30 de diciembre de 2026  
Alcance: revisión estática de solo lectura de las dos Edge Functions nacionales existentes y de los avisos de seguridad de Supabase.  
Estado: hallazgos y recomendaciones; no se modificó código ni configuración.

## 1. Resumen

El proyecto nacional ya dispone de dos Edge Functions activas:

- `national-directory` (versión 4): lectura pública del directorio.
- `national-cms` (versión 5): administración de contenidos y medios.

Estas funciones no implementan ALERTA GPS. Sus patrones de autenticación y uso de credenciales privilegiadas no deben copiarse automáticamente para los nuevos endpoints. Antes de ampliar el backend, hay que cerrar los puntos de revisión de este documento y mantener pruebas específicas por endpoint.

## 2. Hallazgos por función

### 2.1 `national-directory`

Comportamiento observado:
- Solo atiende GET y OPTIONS.
- Comprueba origen permitido y clave pública enviada como `apikey`.
- Consulta una función RPC con credencial privilegiada del servidor.
- Valida que la respuesta contenga arreglos de localidades, comunidades y códigos postales.
- Devuelve el payload del directorio con `Cache-Control: no-store`.
- La función figura con `verify_jwt=false`.

Evaluación:
- La ausencia de JWT puede ser compatible con un directorio deliberadamente público, siempre que el RPC devuelva exclusivamente datos públicos.
- CORS/origin y una clave publicable no son mecanismos de autorización ni deben considerarse protección contra scraping o llamadas desde otros clientes.
- La seguridad real depende de la proyección RPC y de que no incluya datos administrativos/privados.

Acciones previas:
1. Revisar el SQL de `racam_national_directory_payload` y demostrar que solo retorna campos públicos.
2. Añadir límites de frecuencia/abuso y monitoreo sin registrar coordenadas o datos personales.
3. Mantener pruebas que intenten obtener campos administrativos desde la ruta pública.
4. Gestionar claves publicables mediante configuración y rotación documentada; nunca confundirlas con secretos de servicio.

### 2.2 `national-cms`

Comportamiento observado:
- Figura con `verify_jwt=false`, pero la función valida manualmente el bearer token consultando Auth.
- Comprueba que el usuario tenga una fila activa en la tabla de administradores y uno de los roles nacionales permitidos.
- Las operaciones de base de datos y almacenamiento usan una credencial privilegiada de servidor.
- Restringe acciones de asignación/revocación de administradores al rol `national_admin`.
- Permite operaciones de contenido, secciones, tarjetas, campos y carga de imágenes.
- Registra acciones administrativas en la tabla de auditoría.
- La carga multimedia se realiza en el bucket público `racam-national-media`.

Evaluación:
- La comprobación manual de sesión/rol es una forma de autenticación propia, pero debe cubrir todas las rutas y acciones futuras. No se debe interpretar `verify_jwt=false` como una autorización.
- Como el backend utiliza credenciales privilegiadas, un error de autorización en una sola acción puede superar RLS.
- El bucket público corresponde a medios institucionales y no es apto para adjuntos privados de ALERTA GPS.
- El tipo declarado por el navegador (`File.type`) no demuestra por sí solo el formato real del archivo. La carga observada no realiza una inspección explícita de firma binaria ni eliminación de EXIF antes de almacenar/publicar.
- La auditoría debe fallar de forma cerrada en acciones críticas; comprobar que toda modificación de estado/configuración queda registrada incluso ante errores parciales.

Acciones previas:
1. Construir pruebas negativas para cada acción y rol, incluyendo usuario autenticado sin rol, rol inactivo y token inválido/vencido.
2. Aplicar limitación de frecuencia, tamaño máximo de cuerpo y protección contra abuso.
3. Validar el contenido real de archivos por firma/MIME, decodificar y re-codificar imágenes y eliminar EXIF/GPS antes de cualquier publicación.
4. Mantener originales no públicos si se requiere custodia; no devolver URL pública para archivos privados.
5. Revisar consistencia transaccional entre operación y auditoría para que no exista cambio crítico sin evento de auditoría.
6. Confirmar que los roles `national_editor` y `national_supervisor` tengan exactamente las facultades previstas; no heredar permisos por conveniencia.
7. Añadir reautenticación para acciones especialmente sensibles y controles de sesión/revocación apropiados.

## 3. Hallazgos de Supabase Security Advisor

En la consulta del 30-12-2026 se observaron:

### RLS habilitado sin políticas explícitas

El asesor informó 12 tablas del esquema `racam_national` con RLS habilitado y sin políticas. La consulta directa a `pg_policies` confirmó que no había políticas explícitas en ese esquema.

Esto representa denegación de acceso directo por defecto, no una exposición pública. Mantenerlo así mientras se decide el modelo de acceso. Si se crean políticas más adelante, deben ser específicas por rol y ámbito; no agregar una política genérica `authenticated` sin condición de autorización.

### Protección de contraseñas filtradas deshabilitada

El asesor informó que la protección de contraseñas comprometidas está deshabilitada. Recomendar habilitarla después de revisar la configuración Auth, compatibilidad y efecto sobre usuarios. No se modificó.

Referencias:
- https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy
- https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection

## 4. Reglas de diseño para ALERTA GPS

Los endpoints nuevos deben:
- verificar JWT/sesión o autenticación servidor-a-servidor de acuerdo con su contrato, no solo CORS;
- resolver identidad y rol en backend;
- comprobar ámbito comunitario y rol nacional en cada operación;
- utilizar credenciales privilegiadas solo en servidor y con validación completa antes de cada consulta/escritura;
- aplicar idempotencia, límites de tamaño/frecuencia y protección anti-replay;
- separar proyección pública, expediente privado, historial administrativo y auditoría;
- usar un bucket privado nuevo para originales y una proyección pública sanitizada independiente;
- no devolver correo del denunciante ni coordenadas exactas en respuestas públicas;
- registrar acciones críticas sin incluir tokens, secretos o payloads sensibles en logs;
- tener pruebas negativas automatizadas para cada endpoint.

Los contratos de evento y recibo ALERTA GPS ya documentados son la base para la integración servidor-a-servidor; no reutilizar el CMS ni sus rutas de contenido para procesar incidentes.

## 5. Prioridad de remediación

1. **Antes de crear endpoints de alertas:** revisar SQL del RPC público, matriz de roles del CMS, protección contra abuso y límites de payload.
2. **Antes de aceptar fotos de alertas:** bucket privado separado, validación binaria, re-codificación, EXIF stripping y política de retención aprobada.
3. **Antes de producción:** pruebas de autorización negativas, auditoría consistente, protección de contraseñas filtradas evaluada y todos los avisos de seguridad revisados.
4. **Durante la implementación:** mantener RLS deny-by-default y añadir solo políticas probadas y justificadas.

## 6. Alcance de la revisión

Se recuperó el código fuente de las funciones activas y se consultaron metadatos, políticas RLS, bucket y Security Advisor. No se ejecutaron pruebas de penetración ni pruebas funcionales contra usuarios. No se inspeccionaron valores secretos.

No se cambió código, no se alteraron roles, no se modificó Auth, no se añadieron políticas, no se crearon buckets, no se escribieron filas y no se desplegó ninguna función.

## 7. Documentos relacionados

- `docs/INVENTARIO_INFRAESTRUCTURA_NACIONAL_Y_BLOQUEOS_ALERTA_GPS.md`
- `docs/PLAN_IMPLEMENTACION_ALERTA_GPS_POR_FASES.md`
- `docs/ESPECIFICACION_ALERTA_GPS_Y_DERIVACION_NACIONAL.md`
- `docs/ARQUITECTURA_EDGE_Y_PROTOCOLO_ALERTA_GPS.md`
- `docs/MODELO_DATOS_Y_PERMISOS_ALERTA_GPS.md`
- `docs/DECISIONES_RETENCION_Y_ADJUNTOS_ALERTA_GPS.md`
