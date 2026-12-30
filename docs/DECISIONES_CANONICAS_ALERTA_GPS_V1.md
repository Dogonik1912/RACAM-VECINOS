# RACAM — Decisiones canónicas de ALERTA GPS (v1)

Fecha: 30 de diciembre de 2026  
Rama: `main`  
Estado: decisiones técnicas de coherencia documental; no constituyen autorización de despliegue ni sustituyen la aprobación legal.

## 1. Autoridad y alcance

Este documento resuelve contradicciones entre las especificaciones previas de ALERTA GPS. Para el diseño y la futura implementación, estas reglas prevalecen sobre menciones anteriores incompatibles en documentos descriptivos.

- Alcance nacional: proyecto RACAM ARGENTINA, separado de RACAM VECINOS.
- Tafí del Valle y su aplicación quedan fuera de cualquier modificación por defecto.
- El nombre visible del botón es exactamente **ALERTA GPS**.
- Solo usuarios autenticados y registrados pueden enviar reportes.
- Esta actualización afecta únicamente documentación y el contrato JSON de entrada. No implementa ni despliega el sistema.

## 2. Límite obligatorio de fotografías

- Cada reporte admite cero, una o dos fotografías.
- Tres o más fotografías invalidan el evento completo; el servidor responde con un error 4xx no sensible y no crea ni modifica el incidente.
- El límite se aplica en la interfaz, en el backend comunitario emisor y nuevamente en el receptor nacional. La validación del servidor es la autoridad.
- Solo JPEG, PNG y WebP, sujetos a verificación del contenido real, límites de tamaño/dimensiones aprobados, cuarentena y recodificación.
- Los originales permanecen privados. Nunca se publican originales, referencias temporales ni URLs privadas.
- El mapa público solo puede usar derivados sanitizados, sin EXIF/GPS, y aprobados para publicación.
- El bucket público institucional `racam-national-media` no se utiliza para ALERTA GPS.

## 3. Estados canónicos y resultado territorial

Los únicos estados operativos canónicos son:

`received`, `national_review`, `assigned`, `community_received`, `in_progress`, `resolved`, `rejected`, `reassigned`.

**No existe un estado `national_only`.** Cuando no hay una comunidad activa para el territorio, el incidente permanece en `national_review` y se registra `routing_outcome = no_active_community`. La bandeja nacional conserva el caso para revisión/gestión; no se descarta ni se inventa un destino.

Otros resultados de enrutamiento deben ser valores separados del estado:
- `verified_unique_match`: correspondencia territorial única, revisada y vigente.
- `needs_review`: ubicación imprecisa, ambigua, incompleta o mapping no verificado.
- `no_active_community`: no hay comunidad activa que cubra el territorio.
- `destination_unavailable`: destino inactivo o entrega fallida que requiere revisión.

La ausencia o caída de Georef, la falta de cobertura verificada y la ambigüedad nunca bloquean la recepción inicial ni autorizan asignación aproximada. El código postal, municipio, departamento, centroide o parecido de nombres no son por sí solos prueba suficiente para asignar.

## 4. Secuencia de recepción y derivación

1. El receptor valida firma ES256, emisor registrado, audiencia exacta, propósito, versión, ventana temporal, hash, JTI de un solo uso, idempotencia y todos los campos.
2. El receptor valida que `attachments` sea un array con máximo dos elementos. Si excede el límite, rechaza el evento completo sin persistencia de negocio.
3. Si el evento es válido, crea o recupera un único `incident_id` estable y registra `received`.
4. La evaluación territorial determina el resultado. Si requiere revisión o no hay comunidad activa, el estado pasa a `national_review` con el resultado correspondiente.
5. Solo una correspondencia territorial única, explícitamente verificada, vigente y sin conflicto permite pasar a `assigned`.
6. El estado permanece `assigned` o `reassigned` hasta que el destino correcto confirme con recibo firmado y versión de asignación vigente.
7. Una confirmación tardía de un destino revocado no cambia el destino ni el estado actuales.
8. Los reintentos y las reasignaciones conservan el mismo `incident_id`; la idempotencia impide crear duplicados.

## 5. Privacidad y separación de datos

- El proyecto comunitario de origen conserva el expediente privado completo.
- RACAM Argentina conserva únicamente el registro nacional mínimo de coordinación, proyección pública sanitizada y auditoría autorizada.
- No se crea un padrón nacional de vecinos.
- No se publican nombre, DNI, correo, teléfono, domicilio, ID de Auth, coordenadas exactas, notas internas, tokens, referencias privadas ni EXIF/GPS.
- El contrato operativo 1.1.0 excluye correo e identidad del denunciante. No se transfieren ni se conservan nacionalmente. Una excepción requiere contrato versionado separado y aprobación expresa documentada.
- Las coordenadas y descripción del evento sí se reciben transitoriamente en el backend nacional según el contrato 1.1.0; no se registran ni se persisten en Etapa A. La nación conserva el resultado territorial verificado y el área generalizada.
- La descripción libre se considera privada y no se publica sin minimización/moderación. Los originales fotográficos permanecen en Storage privado de origen.
- El flujo de custodia y transferencia al destino se especifica en `docs/CUSTODIA_COORDENADAS_Y_FOTOGRAFIAS_ALERTA_GPS.md`.
- Una comunidad solo accede a los reportes derivados a su ámbito.
- No se transfieren expedientes completos ni datos de registro comunitario a otra comunidad.

## 6. Condiciones que siguen bloqueando producción

Esta armonización no elimina los bloqueos existentes:
- aprobación legal del aviso, base jurídica, transferencias, retención y borrado;
- validación documentada de cobertura territorial de cada comunidad;
- auditoría de autorización de las funciones nacionales existentes;
- confirmación de backups/restauración y capacidad/cupo del plan sin incurrir en costos no autorizados;
- pruebas automatizadas de RLS, Storage, firma, replay, idempotencia, concurrencia, privacidad y recuperación;
- staging aislado gratuito o procedimiento de pruebas que no toque producción ni Tafí;
- autorización específica antes de aplicar migraciones, crear buckets/secretos/funciones o desplegar.

No se crearán recursos pagos ni ramas Supabase de desarrollo. No se usará Tafí como entorno de pruebas.

## 7. Registro de esta actualización

- Se fija un único límite de dos fotografías, validado en emisor y receptor.
- Se elimina la ambigüedad de `national_only`: se usa `national_review` más `routing_outcome = no_active_community`.
- Se confirma que la aceptación de recepción no equivale a atención de emergencia ni a confirmación de recepción por una comunidad.
- No se modifican archivos de aplicación, migraciones, tablas, políticas, buckets, secretos, Auth, funciones Edge ni despliegues.


## Armonización con contrato operativo 1.1.0

La identidad del denunciante no se transfiere ni se persiste en RACAM Argentina. El receptor nacional procesa coordenadas y descripción transitoriamente según el contrato 1.1.0, sin persistencia nacional de coordenadas exactas en Etapa A. El origen conserva expediente y originales; la ubicación operativa y los adjuntos autorizados se transfieren directamente del origen al destino mediante grant firmado, introspección nacional y acuse firmado, conforme a `docs/CONTRATO_TRANSFERENCIA_COMUNIDADES_ALERTA_GPS_V1.md`. Esta regla prevalece sobre menciones históricas incompatibles de este documento.
