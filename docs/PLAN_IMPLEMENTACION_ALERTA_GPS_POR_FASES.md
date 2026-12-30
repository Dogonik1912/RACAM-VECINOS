# RACAM — Plan de implementación por fases de ALERTA GPS

Fecha: 30 de diciembre de 2026  
Repositorio: `Dogonik1912/RACAM-VECINOS`  
Rama objetivo de documentación: `main`  
Estado: plan de ejecución; no autoriza cambios productivos por sí solo.

## 1. Propósito

Convertir las especificaciones aprobadas de ALERTA GPS en una implementación verificable, con separación estricta entre los proyectos comunitarios y el backend nacional de RACAM Argentina.

El objetivo operativo es que una persona registrada pueda enviar una alerta desde una comunidad, que el sistema la conserve aunque no pueda determinar automáticamente su destino y que la administración nacional pueda revisarla y derivarla sin duplicar el incidente ni exponer datos personales.

## 2. Límites que no se negocian

- No modificar Tafí del Valle ni su aplicación por defecto. Cualquier cambio comunitario requiere una autorización de alcance específica.
- No aplicar migraciones, crear buckets, funciones, secretos o políticas en el proyecto Supabase comunitario existente.
- No asumir que el proyecto `xmkztxreosmcaffrikfd` es el backend nacional. Es el proyecto comunitario conocido.
- No crear un proyecto Supabase nuevo, cambiar de plan o consumir cupo sin autorización expresa.
- No acceder ni copiar expedientes vecinales completos al ámbito nacional.
- No mostrar en el mapa público correo, identidad, domicilio ni coordenadas exactas.
- No publicar una alerta como entregada hasta recibir un acuse firmado válido del destino.
- No implementar asignación automática por código postal, coincidencia aproximada, municipio/departamento sin cobertura probada o centroide.
- No descargar el padrón completo de Georef como requisito de esta solución. La consulta territorial externa será en tiempo real cuando haga falta y nunca bloqueará la recepción.
- Preservar el escudo, tipografía y bandera institucional RACAM. No rediseñar identidad como parte de esta función.
- Web y Android se construyen y verifican por separado; publicar web no actualiza Android.

## 3. Puertas de aprobación

Ninguna fase que cree o modifique recursos de producción comienza hasta superar estas puertas:

**G0 — Alcance y autorización**
- Confirmar por escrito qué aplicación y repositorio se modifican.
- Confirmar que Tafí queda fuera del alcance, salvo autorización específica.
- Confirmar responsables funcionales nacionales y locales sin inventar ni asignar cuentas.
- Confirmar que se autoriza crear recursos en el proyecto/entorno identificado.

**G1 — Infraestructura nacional**
- Identificar el proyecto Supabase nacional independiente y su organización.
- Verificar propietario, región, plan, cupo, límites, backups y recuperación.
- Verificar Vercel y dominio de RACAM Argentina sin alterar el proyecto Tafí.
- Si no existe proyecto nacional o no hay cupo, detenerse y presentar alternativas; no reutilizar el proyecto comunitario.

**G2 — Privacidad, legal y retención**
- Aprobar aviso al vecino, finalidad, base jurídica, responsable, canales de derechos y política de retención.
- Aprobar tratamiento del correo autenticado en el historial nacional restringido.
- Aprobar transferencia de proyección mínima entre comunidad y nación.
- Aprobar custodia, acceso, retención y borrado de fotografías originales y derivadas.
- Sin aprobación, no transferir datos personales ni originales fotográficos; mantener el diseño en espera.

**G3 — Territorio**
- Documentar cobertura geográfica de cada comunidad activa.
- Verificar correspondencias RACAM–Georef por identificadores oficiales cuando existan.
- Registrar revisor, fecha, fuente y alcance.
- Hasta que una cobertura sea verificada, sus alertas quedan en revisión nacional.

**G4 — Seguridad y arquitectura**
- Aprobar modelo lógico, RLS, contratos de eventos y recibos, secretos y rotación.
- Definir autorización nacional y comunitaria en backend.
- Completar threat model y pruebas negativas.
- Revisar límites de Georef y resiliencia.
- No desplegar si existen accesos cruzados o filtraciones de campos privados.

**G5 — Preparación de release**
- Pruebas funcionales, de seguridad, privacidad, accesibilidad y recuperación aprobadas.
- Migraciones revisadas, con respaldo y procedimiento de rollback.
- Plan de observabilidad y soporte operativo.
- Aprobación explícita para producción.

## 4. Fases de construcción

### Fase 0 — Inventario y entorno aislado

Actividades:
1. Inventariar repositorios, proyectos Supabase, proyectos Vercel, dominios y aplicaciones Android que realmente corresponden a RACAM Argentina y a cada comunidad.
2. Identificar la fuente de verdad de usuarios, roles, comunidades y configuración.
3. Crear un entorno de desarrollo/pruebas separado del productivo, solo después de G1.
4. Confirmar cómo se ejecutan pruebas y migraciones de forma reproducible.
5. Preparar backups y comprobar restauración antes de cualquier cambio de esquema.

Entregables: inventario validado, matriz de entornos, registro de autorización, plan de backup/restore.

Criterio de salida: se conoce con certeza cuál es el proyecto nacional, cuál es cada proyecto comunitario y cómo evitar tocar Tafí.

### Fase 1 — Correspondencias territoriales y catálogo

Actividades:
1. Definir el alcance territorial real de cada comunidad.
2. Consultar Georef en tiempo real desde backend cuando el directorio local no baste.
3. Construir progresivamente correspondencias revisadas RACAM–Georef; no importar el padrón completo.
4. Definir categorías de alerta extensibles, activas/inactivas y versionadas.
5. Definir criterios de precisión GPS y tratamiento de ubicación manual.
6. Preparar casos de prueba: localidad inequívoca, varias candidatas, área rural, límite territorial, comunidad inactiva, API caída y cuota agotada.

Entregables: catálogo versionado, matriz de cobertura verificada, política de precisión, pruebas de clasificación.

Criterio de salida: cada comunidad habilitada para asignación automática tiene cobertura revisada y demostrable; el resto se deriva a revisión nacional.

### Fase 2 — Datos y controles de acceso

Actividades:
1. Implementar esquema nacional independiente para incidente, asignación, eventos, bandeja, proyección pública, auditoría y referencias territoriales.
2. Separar datos privados y públicos mediante esquemas/proyecciones distintos.
3. Implementar políticas RLS deny-by-default y autorización adicional en servidor.
4. Implementar permisos por comunidad y roles nacionales específicos.
5. Añadir restricciones de integridad, idempotencia, control de versiones y concurrencia.
6. Crear pruebas de aislamiento entre comunidades y de no exposición de correo/coordenadas.
7. Verificar restauración y migración hacia delante/atrás en entorno de prueba.

Entregables: migraciones revisadas, matriz RLS, tests automatizados y evidencia de aislamiento.

Criterio de salida: todas las pruebas negativas de autorización pasan y no hay lectura cruzada entre comunidades.

### Fase 3 — Contratos y funciones servidor a servidor

Actividades:
1. Implementar autenticación de servicio comunitario a backend nacional según `alert-gps-event.v1.json`.
2. Implementar acuses según `alert-gps-receipt.v1.json`.
3. Validar emisor, audiencia, propósito, firma ES256, timestamps, expiración, JTI, hash del cuerpo y versión de esquema.
4. Implementar outbox comunitaria, cola nacional, reintentos limitados y dead-letter/revisión manual.
5. Implementar recepción idempotente y protección anti-replay.
6. Implementar asignación y reasignación serializadas con `assignment_version`.
7. Rechazar acuses repetidos, vencidos, falsificados o emitidos por un destino anterior.
8. No guardar tokens ni secretos en logs.

Entregables: funciones servidoras, contratos de integración, pruebas de interoperabilidad y seguridad.

Criterio de salida: eventos duplicados no crean duplicados; mensajes inválidos no alteran incidentes; fallos temporales no pierden alertas.

### Fase 4 — Adjuntos y publicación segura

Actividades:
1. Implementar carga autenticada con límites de tamaño, cantidad y tipos permitidos.
2. Verificar MIME real y decodificar/re-codificar imágenes.
3. Mantener originales privados bajo custodia del origen.
4. Generar derivados públicos sin EXIF/GPS ni metadatos sensibles.
5. Aplicar cuarentena y validación antes de aceptar/publicar.
6. Implementar autorización temporal y específica para accesos excepcionales a originales, solo si se aprueba legalmente.
7. Implementar política de retención aprobada; no inventar plazos.

Entregables: almacenamiento separado, sanitización, permisos y pruebas de privacidad.

Criterio de salida: no existe URL pública a originales y los derivados no contienen metadatos de ubicación.

### Fase 5 — Panel nacional y panel comunitario

Actividades:
1. Construir bandeja nacional, filtros, ficha, mapa operativo y cola de casos dudosos.
2. Construir acciones de asignación/reasignación con confirmación, motivo y control de concurrencia.
3. Mostrar estado pendiente hasta el acuse válido.
4. Construir historial y auditoría append-only.
5. Restringir correo a la sección nacional específica y auditar cada consulta.
6. Construir panel local limitado a la comunidad del actor.
7. Construir feed/mapa público desde proyección sanitizada independiente.
8. Implementar estados vacíos, fallos, sesión vencida, conflictos de versión y accesibilidad móvil/escritorio.

Entregables: paneles web, mapa público, pruebas de permisos y evidencia de auditoría.

Criterio de salida: roles, vistas y acciones respetan la matriz de permisos; no se filtra información privada.

### Fase 6 — Flujo del vecino en aplicaciones

Actividades:
1. Incorporar botón exacto **ALERTA GPS** y mantener identidad institucional.
2. Exigir sesión autenticada para envío.
3. Solicitar permiso de ubicación en el momento de uso.
4. Permitir ubicación manual si GPS no está disponible, con identificación clara del método.
5. Incorporar catálogo buscable, descripción, máximo dos fotos y pantalla de confirmación.
6. Mostrar identificador, recepción y estado de la alerta.
7. No prometer despacho de emergencias.
8. No alterar otros formularios o funciones existentes.

Entregables: integración web comunitaria y nacional según alcance autorizado, pruebas UX y de sesión.

Criterio de salida: el usuario puede enviar y consultar su propio estado sin acceder a datos de terceros.

### Fase 7 — Pruebas integrales y piloto controlado

Pruebas mínimas:
- envío autenticado y rechazo de anónimo;
- ubicación GPS y manual;
- precisión insuficiente;
- Georef lento, caído, cuota agotada o respuesta sin localidad;
- localidad sin comunidad activa;
- múltiples comunidades candidatas;
- asignación inequívoca solo con cobertura verificada;
- duplicación de solicitud y reintento;
- firma inválida, JTI repetido, evento vencido y hash incorrecto;
- reasignación concurrente y acuse tardío del destino anterior;
- aislamiento entre comunidades;
- correo y coordenadas fuera del mapa público;
- EXIF/GPS retirado de imágenes públicas;
- auditoría no modificable;
- accesibilidad y pruebas móviles;
- restauración desde backup.

El piloto debe usar cuentas y datos de prueba sintéticos, sin datos reales de vecinos. Habilitar primero un entorno cerrado y una comunidad expresamente autorizada. La expansión se decide con resultados documentados.

Criterio de salida: todas las pruebas críticas pasan, incidencias bloqueantes cerradas y aprobación G5 obtenida.

### Fase 8 — Despliegue gradual y operación

1. Desplegar primero backend nacional y verificar health checks.
2. Habilitar una comunidad piloto autorizada.
3. Verificar envío, acuse, mapa, privacidad, derivación y auditoría.
4. Ampliar por comunidades en lotes pequeños, con interruptor de desactivación.
5. Vigilar errores, colas, latencia, límites Georef, reintentos, accesos denegados y eventos de seguridad.
6. Mantener mecanismo de pausa y rollback.
7. Preparar y publicar Android por separado, con versión, firma y pruebas propias.
8. No anunciar disponibilidad general hasta completar verificación web y Android según lo prometido.

Entregables: registro de despliegue, resultados de smoke tests, plan de soporte y rollback.

## 5. Orden recomendado de ejecución

Secuencia estricta:
1. G0 y G1: alcance e infraestructura.
2. G2 y G3: legal/retención y territorio.
3. Fase 0 y Fase 1.
4. G4: aprobación de arquitectura/seguridad.
5. Fases 2 y 3.
6. Fase 4.
7. Fase 5.
8. Fase 6.
9. Fase 7 y G5.
10. Fase 8.

No iniciar el botón del vecino antes de que exista una recepción backend segura y verificable. No activar asignación automática antes de validar cobertura territorial.

## 6. Estrategia de despliegue y rollback

- Separar entornos de desarrollo, pruebas y producción.
- Usar migraciones versionadas y revisadas; no editar tablas manualmente en producción.
- Hacer backup y comprobar restauración antes de cambios destructivos.
- Desplegar funciones compatibles hacia atrás antes de activar clientes nuevos.
- Usar flags para activar por comunidad y desactivar rápidamente.
- Mantener contratos versionados y aceptar temporalmente versiones compatibles durante una migración planificada.
- Ante fallo de Georef, mantener recepción y revisión nacional.
- Ante fallo de integración, conservar outbox/cola y reintentar sin duplicar.
- Ante filtración o fallo de permisos, desactivar la función afectada, preservar auditoría y activar respuesta a incidentes.
- Rollback de código no debe borrar incidentes ni eventos históricos.

## 7. Observabilidad y operación

Métricas agregadas:
- alertas recibidas por periodo y estado;
- tiempo en revisión nacional;
- tiempo hasta acuse de comunidad;
- fallos y latencia de Georef;
- tasa de reintentos y eventos duplicados bloqueados;
- fallos de firma/expiración/audiencia;
- cambios de asignación y conflictos de versión;
- errores de carga/sanitización;
- accesos denegados y consultas sensibles auditadas.

No incluir correo, coordenadas exactas, descripciones completas, fotos ni tokens en métricas o logs. Definir umbrales y responsables de respuesta antes del piloto.

## 8. Decisiones pendientes que bloquean producción

- Identificador y titularidad del proyecto Supabase nacional.
- Plan/cupo y recursos disponibles.
- Responsables nacionales y proceso formal de alta/revocación de roles.
- Base jurídica, aviso al vecino y plazos de retención.
- Política de conservación de originales y derivados.
- Cobertura territorial verificada de cada comunidad.
- Precisión GPS mínima aceptable y política para ubicación manual.
- Política de moderación/publicación de descripciones y fotos.
- Soporte operativo y tiempos internos de revisión.
- Autorización de producción y alcance concreto para cada aplicación.

No se rellenan estos puntos con supuestos. Cada decisión debe quedar registrada antes de habilitar la fase dependiente.

## 9. Estado actual

A la fecha de este plan:
- Se encuentran documentadas la especificación funcional, la arquitectura territorial, los contratos de eventos y recibos, el modelo lógico de datos/permisos, la máquina de estados, la propuesta de migraciones, la arquitectura Edge y el diseño del panel nacional.
- La inspección previa de solo lectura encontró una comunidad activa (Tafí del Valle) sin correspondencia Georef verificada; no habilita asignación automática.
- No se han creado tablas, políticas RLS, buckets, funciones Edge ni secretos para ALERTA GPS.
- No se han desplegado cambios web ni Android.
- No se ha confirmado un proyecto Supabase nacional independiente.
- Tafí del Valle no se modifica como parte de este plan.

## 10. Documentos relacionados

- `docs/ESPECIFICACION_ALERTA_GPS_Y_DERIVACION_NACIONAL.md`
- `docs/DISENO_PANEL_NACIONAL_ALERTA_GPS.md`
- `docs/DISENO_TERRITORIAL_Y_RECEPCION_ALERTA_GPS.md`
- `docs/MODELO_DATOS_Y_PERMISOS_ALERTA_GPS.md`
- `docs/MAQUINA_ESTADOS_Y_PRUEBAS_ALERTA_GPS.md`
- `docs/PROPUESTA_ESQUEMA_SQL_Y_MIGRACIONES_ALERTA_GPS.md`
- `docs/ARQUITECTURA_EDGE_Y_PROTOCOLO_ALERTA_GPS.md`
- `docs/DECISIONES_RETENCION_Y_ADJUNTOS_ALERTA_GPS.md`
- `supabase/contracts/alert-gps-event.v1.json`
- `supabase/contracts/alert-gps-receipt.v1.json`


## 11. Actualización de infraestructura verificada — 30 de diciembre de 2026

La inspección de solo lectura encontró que el backend nacional ya existe como proyecto independiente `RACAM ARGENTINA` en Supabase, separado de `RACAM VECINOS`. También existe el proyecto Vercel `racam-argentina` con dominio de producción verificado y último despliegue consultado en estado READY.

Por tanto, **no crear un tercer proyecto Supabase para ALERTA GPS** en esta etapa. G1 queda parcialmente cumplida: todavía deben verificarse backups/restauración, límites/cupo del plan Free, configuración de entornos y correspondencia entre el commit desplegado y la fuente actual.

El proyecto nacional ya contiene directorio, CMS, tablas de administración y dos funciones Edge; no contiene todavía tablas ni funciones ALERTA GPS. Se detectaron 12 tablas del esquema nacional con RLS habilitado y sin políticas explícitas (acceso directo denegado por defecto) y una advertencia de protección de contraseñas filtradas deshabilitada. Estas observaciones deben revisarse antes de ampliar la superficie de acceso.

El bucket institucional existente es público y se reserva para medios institucionales; no se utilizará para fotos privadas de alertas. ALERTA GPS requerirá almacenamiento privado separado, sujeto a aprobación.

Inventario completo y límites de la inspección: `docs/INVENTARIO_INFRAESTRUCTURA_NACIONAL_Y_BLOQUEOS_ALERTA_GPS.md`.

No se cambiaron bases, funciones, políticas, buckets, ajustes de Auth ni despliegues.


## Revisión de producción y seguridad — 30 de diciembre de 2026

La revisión de diferencias entre producción Vercel y `main`, de cambios de autenticación/CORS en funciones comunitarias y de límites de verificación de backups está documentada en:

- `docs/REVISION_PREVIA_BACKEND_NACIONAL_ALERTA_GPS.md`

No desplegar en bloque los commits pendientes. La revisión debe preceder cualquier cambio de aplicación y no autoriza modificaciones en Tafí.

## Documento técnico del backend nacional

La implementación técnica detallada, contrastada con el proyecto Supabase RACAM Argentina ya identificado (`rmttldhnccirmvxgbmzw`), se mantiene en [IMPLEMENTACION_TECNICA_BACKEND_NACIONAL_ALERTA_GPS.md](IMPLEMENTACION_TECNICA_BACKEND_NACIONAL_ALERTA_GPS.md). Es un diseño previo: no se han aplicado migraciones ni desplegado funciones.
