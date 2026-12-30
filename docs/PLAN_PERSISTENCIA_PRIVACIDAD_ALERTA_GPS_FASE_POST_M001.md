# ALERTA GPS — criterios de diseño de persistencia del reporte y privacidad (fase posterior a M001)

Fecha: 30 de diciembre de 2026  
Rama: `work/alert-gps-deno-compatibility`  
Estado: documento de diseño y bloqueos; no es migración ni aprobación para recibir reportes reales.

## 1. Por qué esta fase es necesaria

M001 V2.4 es deliberadamente una base de idempotencia y trazabilidad técnica. La RPC `receive_alert_v1` guarda emisor, `incident_id`, JTI, hash, categoría, estado, recibo y evento inicial. No guarda descripción, coordenadas, precisión GPS, referencia de fotografías ni identidad del denunciante.

Por tanto, M001 por sí solo **no conserva el contenido operativo de una denuncia** y no puede ser la base de una recepción productiva. El receptor debe continuar respondiendo `503 temporary_failure` hasta que se diseñe, implemente y pruebe la persistencia completa y su frontera de privacidad.

## 2. Regla de minimización

No crear un padrón nacional de vecinos ni replicar por defecto el expediente privado comunitario. Antes de persistir cualquier campo, documentar:
- finalidad funcional concreta;
- sistema custodio y responsable;
- quién puede leerlo y bajo qué permiso;
- si es imprescindible en el ámbito nacional o puede permanecer en la comunidad de origen;
- plazo de conservación aprobado y procedimiento de eliminación;
- si puede aparecer en el mapa público, y qué transformación/moderación requiere.

No inferir consentimiento ni base legal. La aprobación legal y de privacidad sigue siendo un bloqueo previo a producción.

## 3. Separación de datos que debe conservarse en el diseño

### 3.1 Datos privados de origen

La comunidad de origen debe seguir siendo custodio del expediente vecinal completo y de la identidad autenticada. No copiar automáticamente nombre, DNI, teléfono, correo, domicilio, ID Auth ni otros datos del padrón a RACAM Argentina.

### 3.2 Coordinación nacional

El ámbito nacional necesita un registro de coordinación para evitar duplicados, revisar y derivar. Su contenido exacto debe limitarse a los campos que se aprueben expresamente. El hash del cuerpo no sustituye los datos de coordinación necesarios para operar, pero tampoco autoriza a almacenar el cuerpo íntegro.

### 3.3 Ubicación

La ubicación exacta y su precisión son datos sensibles desde el punto de vista operativo. No se deben mezclar con la proyección pública. La futura arquitectura debe decidir explícitamente:
- si la coordenada exacta se queda en la comunidad de origen;
- si se transfiere temporalmente a un servicio nacional para resolver territorio;
- qué rol nacional puede consultarla y con qué auditoría;
- qué área generalizada se publica y con qué umbral de precisión;
- cómo se trata una ubicación manual, imprecisa o no disponible.

No asignar comunidad por proximidad, centroide, nombre parecido ni CP aislado. Sin mapping territorial único, vigente y verificado, mantener `national_review`.

### 3.4 Descripción y categoría

La descripción original puede contener PII o información de terceros. No publicarla directamente. Definir límites de longitud, sanitización, moderación, visibilidad y si la descripción completa permanece en origen mientras la nación recibe un resumen mínimo. La categoría debe pertenecer a un catálogo versionado.

### 3.5 Fotografías

Máximo dos fotos por denuncia. Los originales permanecen privados, con validación binaria, cuarentena, análisis disponible, recodificación y eliminación de EXIF/GPS. No usar el bucket público institucional `racam-national-media`. Solo derivados sanitizados y moderados pueden alimentar el mapa. Las referencias privadas deben ser opacas, de un solo uso y ligadas a incidente/destino/vencimiento.

## 4. Estados de recepción y respuestas

- Antes de persistencia transaccional completa: HTTP 503 `temporary_failure`; no afirmar que el reporte fue recibido.
- Solo después de validar JWS ES256, emisor/clave, claims, hash exacto y contrato, y completar la transacción durable: emitir acuse de aceptación.
- Reintentos: mismo `incident_id`, mismo cuerpo/hash y JTI nueva. La JTI usada nunca se reutiliza.
- Fallo de base de datos, almacenamiento o red: no devolver éxito ficticio; la política de reintentos debe preservar el reporte en el proyecto comunitario de origen.

## 5. Transacción e integridad

La futura recepción debe definir qué entidades se escriben juntas y qué ocurre si falla cada paso. Como mínimo:
- claim durable de JTI;
- idempotencia por emisor + `incident_id`;
- hash de bytes HTTP exactos;
- registro de coordinación mínimo;
- recibo y evento inicial;
- outbox si corresponde derivación posterior.

La reserva de JTI, incidente, recibo y evento deben ser atómicos. La transferencia de adjuntos y la publicación del mapa no deben ocurrir dentro de una transacción larga de base de datos; requieren flujos separados, idempotentes y recuperables.

## 6. Decisiones aún no aprobadas — no codificar por suposición

1. Campos exactos que cruzan desde comunidad a nación.
2. Custodia y retención de coordenadas exactas.
3. Si descripción completa se conserva solo en origen o también en ámbito nacional.
4. Si la identidad verificada del denunciante se comparte; por defecto no replicar PII.
5. Catálogo de categorías y límites de descripción.
6. Política de retención y borrado de incidentes, claves, JTI, recibos y adjuntos.
7. Criterios de moderación y generalización del mapa público.
8. Transferencia de fotos entre proyectos y costos/límites de almacenamiento.
9. Roles nacionales habilitados para datos privados y auditoría de cada consulta.

## 7. Pruebas de aceptación obligatorias para la siguiente fase

- Solicitud válida persiste todos los campos aprobados o falla completa; nunca éxito parcial.
- JTI repetida no crea segundo incidente ni modifica el primero.
- Reintento con JTI nueva y hash idéntico devuelve duplicado idempotente.
- Mismo incidente con hash distinto genera conflicto y conserva el original.
- Dos sesiones concurrentes no duplican incidente/evento.
- Fallo inyectado entre escrituras revierte claim, incidente, recibo y evento.
- Fallo de Storage no publica ni pierde el expediente de origen.
- Datos privados no aparecen en logs, feed, respuestas, URLs ni auditoría de acceso ordinaria.
- Anon, usuario autenticado, admin local ajeno y admin nacional sin permiso no pueden leer datos privados.
- Derivados públicos no contienen EXIF/GPS ni coordenadas exactas.
- Reasignación conserva `incident_id` y registra versión/actor/motivo.
- Restauración y retención probadas en entorno aislado.

## 8. Estado operativo

- No se añadieron tablas ni migraciones.
- No se ejecutó SQL.
- No se modificó Supabase, Storage, Auth, Vercel ni producción.
- No se desplegó ninguna Edge Function.
- No se alteró `main` ni RACAM VECINOS — Tafí del Valle.
- El prototipo continúa respondiendo 503 ante solicitud válida mientras no exista persistencia durable revisada.


## 9. Validación M001 V2.4 en PostgreSQL 17 aislado (2026-12-30)

Workflow: [52847000438](https://github.com/Dogonik1912/RACAM-VECINOS/actions/runs/52847000438) — **SUCCESS**.  
Commit: `8ec2799c2917d961875e612590c8e096b3745fef`.

La ejecución completó correctamente:
- Verificador local ES256.
- Pruebas SQL de M001 V2.4 en PostgreSQL 17.12 descartable.
- Restricciones de JWK pública y ventanas de vigencia.
- Rechazo de emisor suspendido, replay de JTI, conflicto de idempotencia y aislamiento por emisor.
- Rollback completo cuando se inyecta un fallo después del claim de JTI y creación del incidente.
- RLS forzado, privilegios de tabla, permisos de RPC y propietario SECURITY DEFINER dedicado.
- Prueba de secuencia de handoff de propiedad con actor PostgreSQL no-superusuario.
- Dos sesiones concurrentes con mismo emisor/incidente/hash y JTI distintas: resultado `accepted,duplicate`; conteos finales `1 incidente | 1 evento | 2 recibos | 2 claims JTI | 1 accepted | 1 duplicate`.

### Alcance que no cambia

Este SUCCESS valida el borrador y sus pruebas en PostgreSQL 17 de CI, no en un proyecto Supabase. No demuestra que el rol real de migración Supabase pueda crear el rol `BYPASSRLS`, otorgar temporalmente `SET ROLE` ni transferir la propiedad bajo las ACL y membresías reales. Esa aceptación sigue pendiente en un proyecto Supabase aislado.

M001 continúa siendo un borrador no ejecutable en RACAM y no almacena el cuerpo completo, ubicación, descripción ni adjuntos. No se ejecutó SQL en Supabase, no se modificó producción y no se desplegó el receptor. La respuesta HTTP 503 sigue siendo obligatoria hasta completar el diseño de persistencia y privacidad y su aceptación integral.


## 10. Contrato operativo 1.1.0 — exclusión de identidad del denunciante (2026-12-30)

Se detectó que la versión anterior del contrato incluía `reporter_admin.verified_email` en el cuerpo HTTP aunque M001 no lo persistía. Para aplicar el criterio conservador de privacidad, el contrato de evento se actualizó a **1.1.0**:
- Se elimina `reporter_admin` del conjunto de campos obligatorios.
- El receptor rechaza `reporter_admin`, `verified_email`, `reporter_email` y campos no permitidos mediante validación exacta de claves.
- No se transmite ni se persiste correo o identidad del denunciante en la Etapa A.
- Una eventual excepción requerirá contrato versionado separado y aprobación documentada de finalidad, aviso, base jurídica, retención, responsables y permisos auditados.
- Se actualizaron el receptor Node, el receptor Deno, los vectores de interoperabilidad y las pruebas negativas. Se añadió una prueba en la frontera HTTP Edge con firma y hash válidos para comprobar que el campo de identidad se rechaza por esquema, no por fallo criptográfico.
- Se alinearon las especificaciones de receptor, perfil criptográfico, modelo de datos, implementación técnica y propuesta SQL para que no contradigan el contrato 1.1.0.

### Verificaciones de CI del código 1.1.0

Commit probado: `76840063fd6596698331691874a26b6a773d956a`.

- Deno Edge compatibility: [run 52848467677](https://github.com/Dogonik1912/RACAM-VECINOS/actions/runs/52848467677) — **SUCCESS**. Incluye Web Crypto, interoperabilidad Node/Deno, frontera HTTP, rechazo de identidad y controles negativos del receptor.
- PostgreSQL 17 / M001 smoke: [run 52848467695](https://github.com/Dogonik1912/RACAM-VECINOS/actions/runs/52848467695) — **SUCCESS**. Incluye pruebas SQL aisladas y verificador ES256.

La repetición en Supabase Edge Runtime local para este mismo cambio se inició separadamente y debe terminar correctamente antes de registrar su compatibilidad como validada para 1.1.0. La prueba anterior de Edge Runtime no se usa como sustituto de esta repetición.

### Límites

La versión 1.1.0 no cambia el 503 deliberado ni añade persistencia. No se ejecutó SQL en Supabase, no se modificó producción y no se desplegó ninguna función. La identidad del vecino permanece en el proyecto comunitario de origen; no se crea padrón nacional.


## 11. Supabase Edge Runtime local — contrato 1.1.0 aprobado (2026-12-30)

Workflow [52848467532](https://github.com/Dogonik1912/RACAM-VECINOS/actions/runs/52848467532) — **SUCCESS**.  
Commit probado: `76840063fd6596698331691874a26b6a773d956a`.

La prueba arrancó un stack Supabase local descartable sin vincular ningún proyecto remoto, invocó la Edge Function `alert-gps-ingest` en el Edge Runtime real y comprobó:
- La aserción sintética ES256 1.1.0 fue aceptada y verificada por el runtime.
- El receptor respondió exactamente HTTP 503 `{"code":"temporary_failure"}`, como condición de seguridad mientras no exista persistencia durable.
- El stack local se detuvo correctamente al finalizar.

Esto valida compatibilidad de la versión 1.1.0 con el Supabase Edge Runtime local probado. No valida recepción productiva, migraciones, RLS real, Storage, Auth ni persistencia; no se vinculó ni modificó Supabase remoto.

## 12. Armonización documental de privacidad

Se corrigieron las referencias históricas contradictorias en:
- `docs/DECISIONES_RETENCION_Y_ADJUNTOS_ALERTA_GPS.md`
- `docs/DISENO_TERRITORIAL_Y_RECEPCION_ALERTA_GPS.md`

Ambos documentos ahora reflejan que el contrato 1.1.0 excluye la identidad/correo del denunciante y que no existe autorización implícita para crear un historial nacional de identidad. La excepción futura exige contrato separado y aprobación expresa. Cambios solo documentales en la rama de trabajo.

## 13. Custodia de coordenadas, descripción y fotografías — diseño actualizado

Se incorporó docs/CUSTODIA_COORDENADAS_Y_FOTOGRAFIAS_ALERTA_GPS.md y se armonizaron DECISIONES_CANONICAS_ALERTA_GPS_V1.md, MODELO_DATOS_Y_PERMISOS_ALERTA_GPS.md, IMPLEMENTACION_TECNICA_BACKEND_NACIONAL_ALERTA_GPS.md y PROPUESTA_ESQUEMA_SQL_Y_MIGRACIONES_ALERTA_GPS.md.

Aclaración técnica importante del contrato 1.1.0: el cuerpo HTTPS sí incluye coordenadas, descripción y referencias privadas de adjuntos. Por eso el receptor nacional las recibe transitoriamente para verificar y procesar la solicitud; no sería correcto decir que nunca llegan al ámbito nacional. La regla de privacidad es no registrarlas ni persistirlas por defecto. En Etapa A no crear columnas nacionales de coordenadas exactas ni tablas de identidad/correo. El resolver territorial debe persistir solo la correspondencia Georef verificada y el área generalizada.

Los originales fotográficos permanecen privados en origen. El contrato incluye referencias opacas temporales, pero eso no autoriza a descargar o publicar los originales. La transferencia de ubicación y adjuntos al destino requiere un contrato servidor-a-servidor separado, autorización de un solo uso, versión de asignación vigente y aprobación legal/operativa. La descripción libre puede contener PII incidental: se trata como privada y no se publica sin minimización/moderación.

Esta actualización es documental. No cambia el contrato 1.1.0 ni el código del receptor, no crea SQL, tablas, buckets, políticas, endpoints o funciones y no modifica Supabase remoto ni producción. El receptor continúa en HTTP 503 hasta que la persistencia atómica y el flujo de custodia estén implementados y aprobados.

## 14. Transferencia firmada entre comunidades — especificación v1

Se documentó `docs/CONTRATO_TRANSFERENCIA_COMUNIDADES_ALERTA_GPS_V1.md` y se añadieron tres JSON Schemas versionados:
- `supabase/contracts/alert-gps-transfer-grant.v1.json` 1.0.0: grant nacional limitado al destino, incidente, versión, scopes y hasta dos IDs de adjuntos.
- `supabase/contracts/alert-gps-attachment-ticket.v1.json` 1.0.0: autorización de vida breve y un solo uso para un archivo concreto, con MIME, tamaño y SHA-256.
- `supabase/contracts/alert-gps-transfer-receipt.v1.json` 1.0.0: acuse firmado por el destino con hashes y versión, sin contenido privado.

El flujo propuesto es origen-a-destino, sin hacer que RACAM Argentina almacene el expediente completo: el destino prueba su identidad con su clave; el origen verifica el grant y consulta en línea a la nación antes de entregar datos; los binarios se descargan con tickets individuales; el destino confirma persistencia con un acuse firmado. Una reasignación incrementa `assignment_version` y revoca autorizaciones anteriores. La indisponibilidad de la nación produce fallo cerrado, nunca una transferencia no verificada.

Se armonizaron además la matriz de permisos, las decisiones canónicas y la implementación técnica para eliminar la idea de que el administrador nacional tiene acceso a coordenadas exactas persistidas. La nación procesa coordenadas transitoriamente para routing; el origen entrega la ubicación operativa al destino autorizado.

Validación realizada en esta revisión: los tres archivos JSON se pudieron parsear correctamente; los esquemas son estrictos (`additionalProperties: false`) y limitan adjuntos a dos. Esto no equivale aún a validación con un validador JSON Schema completo ni a pruebas criptográficas/interoperabilidad.

Estado: diseño y contratos de datos únicamente. No hay código de transferencia implementado, no se emitieron claves/grants reales, no se crearon tablas/endpoints/buckets ni se ejecutó SQL. No se modificaron Supabase remoto, Vercel, producción, `main` ni Tafí del Valle. El receptor de ingreso continúa respondiendo HTTP 503.

## 15. Verificación criptográfica aislada del grant de transferencia

Se añadió `prototypes/alert-gps-ingest/transfer-grant.deno.ts` y su suite `transfer-grant.deno.test.ts`. El verificador comprueba JWS compacto ES256/P-256, header JOSE exacto, `kid` y clave pública activa/no revocada dentro de vigencia, firma P1363 de 64 bytes, claims exactos del contrato 1.0.0, issuer/purpose/audiencia ligada al destino, ventana temporal máxima de 120 segundos, scopes obligatorios (`incident:read` y `location:read`), rechazo de scopes desconocidos/duplicados y máximo de dos IDs de adjuntos UUID únicos.

La suite usa claves efímeras y cubre grant válido, sustitución de destino, expiración/ventana excesiva/futuro, scopes insuficientes o no permitidos, adjuntos inválidos/excesivos/duplicados, claims extra, issuer/purpose/version incorrectos, firma alterada, `kid` desconocido, clave revocada/inactiva/vencida y JWS malformado. Se incorporó al workflow Deno de la rama.

GitHub Actions: `ALERTA GPS · compatibilidad Deno Edge` terminó **SUCCESS** en run `52851114735`, SHA `336b1b58b1baf00abdd0436f37edae63f73373ed`: https://github.com/Dogonik1912/RACAM-VECINOS/actions/runs/52851114735. Los pasos de Web Crypto, frontera HTTP, receptor Deno, grants de transferencia y verificación cruzada Deno→Node terminaron correctamente.

Límite no negociable: esta pieza verifica firma y estructura del grant, pero **no** consume JTI durablemente, no hace introspección nacional, no comprueba transaccionalmente la asignación vigente, no descarga archivos y no entrega información. No es un endpoint ni está conectada al flujo real. No se debe considerar habilitada la transferencia hasta implementar esas operaciones con persistencia/revocación atómica y pruebas concurrentes. No se tocó SQL ni Supabase remoto.
