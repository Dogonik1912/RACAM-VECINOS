# RACAM Argentina — Matriz de pruebas del receptor ALERTA GPS v1

Fecha: 30 de diciembre de 2026  
Rama: `main`  
Estado: plan de pruebas; no contiene credenciales ni datos reales y no ejecuta operaciones.

## 1. Propósito y límites

Esta matriz define pruebas automatizadas para el futuro receptor nacional. Todas las pruebas deben ejecutarse con emisores, claves, incidentes, ubicaciones y adjuntos sintéticos en un entorno aislado y autorizado.

**Prohibido usar producción, Tafí del Valle o datos reales de vecinos como fixture.** No se deben ejecutar pruebas de escritura contra el proyecto Supabase nacional hasta que exista respaldo recuperable, procedimiento de rollback, entorno de prueba gratuito/aislado y autorización expresa.

La aceptación técnica requiere resultados verificables de API, base de datos, logs y permisos. Una respuesta HTTP correcta por sí sola no demuestra que no hubo escrituras parciales ni filtraciones.

## 2. Puertas previas obligatorias

No iniciar pruebas de integración/escritura hasta cumplir todas:
- Perfil criptográfico definido para prototipo: JWS compacto ES256 en Authorization Bearer, hash SHA-256 base64url sobre bytes exactos, ventana máxima 120 s y tolerancia 30 s; revisión de seguridad aún pendiente para producción.
- Reloj/tolerancia, límites de cuerpo, descripción y adjuntos definidos.
- Fixtures sintéticos y claves efímeras de prueba generadas fuera de producción.
- Base de datos aislada sin datos personales y sin conexión al proyecto comunitario.
- Backup y restauración demostrados si se prueba sobre un proyecto persistente.
- Matriz de roles, grants, RLS y Data API documentada.
- Política de retención y borrado de los datos de prueba.
- Autorización técnica y legal para las pruebas que correspondan.

Si no existe entorno aislado gratuito, limitarse a pruebas unitarias locales sin conexión a Supabase.

## 3. Convenciones de fixtures

Usar únicamente valores ficticios:
- Emisor: `fixture-community-a`.
- Segundo emisor: `fixture-community-b`.
- Claves ES256 efímeras generadas por la suite.
- Incidente: UUID aleatorio generado por test.
- JTI: valor aleatorio único por test.
- Ubicación: coordenadas sintéticas de prueba, nunca ubicación real de una persona.
- Adjuntos: imágenes artificiales sin EXIF ni información personal; archivos inválidos fabricados para pruebas negativas.
- Correos: dominios reservados como `example.invalid`; no enviar mensajes.

Cada caso debe tener un identificador, precondiciones, solicitud, respuesta esperada, estado esperado en DB y comprobación de ausencia de PII.

## 4. Matriz de autenticación y firma

| ID | Escenario | Resultado esperado | Persistencia |
|---|---|---|---|
| AUTH-01 | Firma ES256 válida, emisor activo y claims válidos | Aceptación según contrato | Un recibo y un incidente |
| AUTH-02 | Firma alterada un solo byte | 401 genérico | Cero escrituras de negocio |
| AUTH-03 | Algoritmo distinto de ES256 o `none` | Rechazo | Cero |
| AUTH-04 | `kid` desconocido | Rechazo | Cero |
| AUTH-05 | Clave revocada | Rechazo | Cero |
| AUTH-06 | Clave aún no vigente o expirada | Rechazo | Cero |
| AUTH-07 | Emisor desconocido | Rechazo | Cero |
| AUTH-08 | Emisor suspendido/revocado | 403 genérico | Cero |
| AUTH-09 | `iss` del token no coincide con emisor/clave registrados | Rechazo | Cero |
| AUTH-10 | `aud` incorrecta | Rechazo | Cero |
| AUTH-11 | `purpose` incorrecto | Rechazo | Cero |
| AUTH-12 | Versión de contrato no admitida | Rechazo | Cero |
| AUTH-13 | Claim obligatorio ausente o con tipo incorrecto | Rechazo | Cero |
| AUTH-14 | `iat` demasiado futuro o fuera de ventana | Rechazo | Cero |
| AUTH-15 | `exp` vencido o lifetime mayor a 120 segundos | Rechazo | Cero |
| AUTH-16 | Hash del cuerpo no coincide | Rechazo | Cero |
| AUTH-17 | Cuerpo reserializado con bytes distintos del firmado | Rechazo salvo que contrato final defina otra representación inequívoca | Cero |

## 5. Matriz de replay e idempotencia

| ID | Escenario | Resultado esperado | Invariante |
|---|---|---|---|
| IDEM-01 | Primera entrega válida | 202 accepted | Un incidente |
| IDEM-02 | Reenvío idéntico con el mismo incidente y hash | Respuesta duplicate según política | No crea otro incidente |
| IDEM-03 | Mismo emisor e incidente, hash diferente | 409 conflict | No sobrescribe original |
| IDEM-04 | Mismo JTI repetido | Rechazo replay o respuesta idempotente estrictamente definida | No procesa dos veces |
| IDEM-05 | Mismo JTI usado por otro emisor | Evaluación independiente por emisor | No colisiona entre comunidades |
| IDEM-06 | Mismo incidente enviado por otro emisor | No se fusiona automáticamente | Aislamiento de emisor |
| IDEM-07 | Dos solicitudes idénticas simultáneas | Una sola creación lógica | Constraints/transacción garantizan unicidad |
| IDEM-08 | Dos solicitudes simultáneas con mismo incidente y distinto hash | Una gana; otra conflicto | Contenido original intacto |
| IDEM-09 | DB falla antes del commit | 503 temporal | Cero escritura parcial |
| IDEM-10 | DB falla luego de commit pero antes de respuesta | Reintento recupera recibo existente | No duplica |
| IDEM-11 | Reasignación posterior | Mismo `incident_id` | Historial conserva cambios |

La política final debe distinguir un replay de un reintento legítimo. No permitir que una misma JTI se vuelva a ejecutar como operación nueva. El emisor debe usar una JTI nueva para cada nueva aserción de entrega y conservar el mismo `incident_id`; el contrato debe expresar claramente cómo se reconoce el reintento seguro.

## 6. Matriz de validación de payload y adjuntos

| ID | Escenario | Resultado esperado | Persistencia |
|---|---|---|---|
| PAY-01 | Payload completo y válido | Aceptación | Un incidente |
| PAY-02 | JSON malformado | 400 genérico | Cero |
| PAY-03 | Campo obligatorio ausente | 400 | Cero |
| PAY-04 | UUID inválido | 400 | Cero |
| PAY-05 | Timestamp inválido | 400 | Cero |
| PAY-06 | Latitud fuera de [-90,90] | 400 | Cero |
| PAY-07 | Longitud fuera de [-180,180] | 400 | Cero |
| PAY-08 | Precisión negativa/no finita | 400 | Cero |
| PAY-09 | Categoría desconocida/inactiva | 400 o 422 | Cero |
| PAY-10 | Descripción supera límite | 413 o 422 | Cero |
| PAY-11 | HTML/script en descripción | Texto tratado como dato no ejecutable o rechazo según regla | Nunca ejecutar |
| PAY-12 | Propiedad prohibida (DNI/teléfono/domicilio/token) | Rechazo o descarte según contrato estricto | Nunca almacenar |
| ATT-01 | Array vacío | Aceptar si contrato lo permite | Sin transferencia |
| ATT-02 | Un adjunto permitido | Aceptar metadatos si Etapa A lo permite | Sin descarga |
| ATT-03 | Dos adjuntos permitidos | Aceptar metadatos si Etapa A lo permite | Sin descarga |
| ATT-04 | Tres adjuntos | 4xx | Cero escrituras de negocio |
| ATT-05 | `attachments` no es array | 400 | Cero |
| ATT-06 | MIME declarado distinto del contenido | Rechazo cuando se habilite inspección binaria | No publicar |
| ATT-07 | MIME no permitido | Rechazo | No publicar |
| ATT-08 | Tamaño negativo, cero o sobre límite | Rechazo | No publicar |
| ATT-09 | Referencia pública/URL en lugar de referencia opaca | Rechazo | Cero |
| ATT-10 | Adjunto con EXIF/GPS | En etapa de archivos, recodificar y eliminar metadatos | Original privado |
| ATT-11 | Archivo corrupto o imagen políglota | Rechazo en etapa de inspección | No publicar |

En Etapa A no descargar, abrir, transferir ni publicar archivos. La validación de metadatos y el máximo de dos no equivalen a aprobación de almacenamiento de evidencia.

## 7. Matriz de privacidad y filtraciones

| ID | Comprobación | Criterio de aprobación |
|---|---|---|
| PRIV-01 | Respuesta HTTP | Sin nombre, DNI, correo, teléfono, domicilio, coordenadas exactas ni notas privadas |
| PRIV-02 | Logs de función | Sin cuerpo completo, token, JWS completo, firma, correo ni referencias de adjuntos |
| PRIV-03 | Errores internos | Sin SQL, stack trace, nombres de tablas ni secretos |
| PRIV-04 | Tablas nacionales de Etapa A | Sin DNI, teléfono, nombre, domicilio ni correo del denunciante |
| PRIV-05 | Proyección pública | Solo allowlist moderada; nunca coordenadas exactas ni referencias privadas |
| PRIV-06 | Datos de un emisor | No visibles para otro emisor |
| PRIV-07 | Exportaciones y métricas | Agregadas, sin identificadores personales |
| PRIV-08 | Hashes e IDs | No contienen datos personales; no se usan como sustituto de autorización |
| PRIV-09 | Adjuntos | No hay URL pública ni acceso anónimo a originales |
| PRIV-10 | Geolocalización | Ubicación exacta no se conserva nacionalmente en Etapa A |

La suite debe buscar patrones de datos sensibles en respuestas, logs y registros persistidos. No basta con verificar que el frontend no los muestre.

## 8. Matriz de autorización y aislamiento

| ID | Actor/acción | Resultado esperado |
|---|---|---|
| ACL-01 | `anon` consulta tablas operativas | Denegado |
| ACL-02 | `authenticated` consulta tablas operativas | Denegado |
| ACL-03 | Cliente intenta INSERT/UPDATE/DELETE directo | Denegado |
| ACL-04 | Emisor A intenta consultar incidente de B | Denegado |
| ACL-05 | Comunidad intenta usar endpoint administrativo nacional | 403 |
| ACL-06 | Admin nacional sin permiso específico consulta datos restringidos | Denegado y auditado |
| ACL-07 | Clave de emisor A firma como emisor B | Rechazo |
| ACL-08 | Clave revocada se usa durante rotación | Rechazo inmediato según política |
| ACL-09 | Función ejecutada sin claims/credenciales requeridas | Rechazo |
| ACL-10 | Comprobar Data API y esquemas expuestos | Esquema operativo fuera de exposición; grants mínimos |
| ACL-11 | Comprobar privilegios efectivos de roles | Sin grants heredados o PUBLIC inesperados |
| ACL-12 | Función privilegiada/RPC | EXECUTE limitado, search_path fijo y revisión específica |

Las pruebas deben inspeccionar grants efectivos además de políticas RLS. RLS no reemplaza los grants y una tabla privada no debe quedar expuesta por una configuración Data API inadvertida.

## 9. Matriz de territorio y estados

| ID | Escenario | Resultado esperado |
|---|---|---|
| GEO-01 | Territorio sin mapping | `national_review` + `needs_review` |
| GEO-02 | No existe comunidad activa | `national_review` + `no_active_community` |
| GEO-03 | Mapping ambiguo | `national_review` + `needs_review` |
| GEO-04 | Georef no disponible | Recepción no se pierde; revisión pendiente |
| GEO-05 | CP por sí solo coincide | No asignar automáticamente |
| GEO-06 | Centroide/municipio/nombre parecido | No asignar automáticamente |
| GEO-07 | Mapping único, vigente y verificado | Puede habilitar `assigned` tras controles |
| GEO-08 | Destino deja de estar activo | `destination_unavailable`; revisión |
| GEO-09 | Confirmación tardía de destino revocado | No cambia destino/estado vigente |
| GEO-10 | Reasignación autorizada | Mismo incidente; versión de asignación incrementada |

No se habilita el enrutamiento automático hasta contar con correspondencias territoriales verificadas, versionadas y auditables. No inferir que Tafí tiene cobertura habilitada por el solo hecho de existir una aplicación comunitaria.

## 10. Observabilidad y resiliencia

- Medir latencia, códigos de resultado, tasa de rechazo, replay, duplicados y fallos transitorios.
- No etiquetar métricas con email, DNI, coordenadas, texto libre ni JTI completo.
- Probar límites de tasa por emisor y límites de tamaño antes de habilitar tráfico.
- Probar backoff con jitter en el emisor y límites máximos de reintentos.
- Verificar que la cola/outbox no pierda tareas tras rollback/fallo.
- Probar recuperación de una transacción interrumpida y de un worker reiniciado.
- Confirmar que alertas operativas no incluyen PII.
- Definir retención, borrado y purga de fixtures antes de pruebas persistentes.

## 11. Criterios de aceptación para pasar a implementación

No se aprueba el receptor hasta:
1. Todas las pruebas AUTH, IDEM, PAY, PRIV y ACL críticas pasan.
2. Las pruebas concurrentes demuestran unicidad real en DB.
3. No existen escrituras parciales al fallar validación o transacción.
4. No aparecen PII ni secretos en respuesta, logs, métricas o tablas nacionales.
5. El máximo de dos adjuntos se valida en receptor; tres producen rechazo completo sin persistencia.
6. Las tablas operativas son inaccesibles directamente desde clientes.
7. Se verifica la restauración y rollback en entorno aislado.
8. El contrato criptográfico está cerrado y cuenta con vectores de prueba reproducibles.
9. Los límites de plan/cupo no generan cargos no autorizados.
10. Aprobación legal y autorización expresa de la siguiente fase.

## 12. Registro de ejecución

Estado actual: **15 pruebas unitarias del prototipo ejecutadas y aprobadas en GitHub Actions (Node.js v22.23.5; 15/15, 0 fallidas)**. La suite cubre firma, hash, claims, ventana temporal, claves, replay, límite de adjuntos, metadatos y reintento con JTI nueva. La matriz de integración completa sigue sin ejecutarse. No se creó código de producción, no se ejecutó SQL, no se tocaron tablas, RLS, Auth, Storage, secretos, Edge Functions, Vercel ni aplicaciones comunitarias.
