# RACAM — Diseño del panel nacional de administración ALERTA GPS

Fecha: 30 de diciembre de 2026  
Repositorio: `Dogonik1912/RACAM-VECINOS`  
Rama: `main`  
Estado: diseño funcional y de seguridad; pendiente de aprobación final e implementación.

## 1. Objetivo y límites

Definir el panel de RACAM Argentina para recibir, revisar, clasificar, derivar y supervisar alertas GPS, especialmente aquellas que no pueden asignarse automáticamente con evidencia territorial suficiente.

El panel no es un centro de despacho de emergencias y no promete conexión con policía, bomberos, ambulancias u otros servicios. No reemplaza los canales oficiales de emergencia.

Este documento no autoriza cambios de producción. No crea tablas, políticas RLS, buckets, funciones Edge, pantallas ni despliegues.

## 2. Principios obligatorios

1. Ninguna alerta válida se pierde por falta de localidad, ambigüedad, baja precisión, fallo de Georef, cuota agotada o ausencia de comunidad activa.
2. La alerta conserva un único `incident_id` durante todo su ciclo, incluso tras varias derivaciones.
3. La ubicación exacta y los datos privados se muestran solo a roles autorizados y solo cuando son necesarios para su tarea.
4. El correo del denunciante queda restringido al historial administrativo nacional autorizado; no aparece en mapas, bandejas generales, exportaciones ordinarias ni paneles locales.
5. El panel nunca permite que el navegador decida roles, ámbito, destino o identidad. El backend vuelve a validar cada operación.
6. Las acciones críticas son auditables e idempotentes. El historial de auditoría no puede borrarse desde la aplicación.
7. La interfaz debe funcionar en móvil y escritorio y conservar íntegra la identidad institucional RACAM.

## 3. Navegación principal

El panel nacional se organiza en estas vistas:

- **Resumen:** contadores por estado, alertas recientes, pendientes prioritarias y fallos de integración.
- **Bandeja nacional:** alertas en revisión, sin comunidad activa, con destino pendiente o con confirmación pendiente.
- **Mapa operativo:** ubicación exacta o precisión disponible, visible solo para personal autorizado.
- **Directorio de comunidades:** comunidades activas, localidad y provincia, estado de integración y disponibilidad para recibir.
- **Historial y auditoría:** trazabilidad de cambios, derivaciones, reasignaciones, consultas sensibles y acciones administrativas.
- **Configuración controlada:** catálogo de categorías y parámetros no sensibles; cambios versionados y auditados.

El mapa público nacional es una vista distinta, con ubicación generalizada y campos sanitizados. No se reutiliza la capa operativa ni se cambia su nivel de privacidad mediante un simple parámetro del cliente.

## 4. Bandejas y filtros

### Bandejas sugeridas

- `national_review`: requiere clasificación humana.
- `national_only`: no existe comunidad activa adecuada.
- `assigned`: destino elegido, esperando acuse de recepción.
- `reassigned`: destino corregido; la asignación anterior debe quedar revocada.
- `community_received`: la comunidad confirmó recepción.
- `in_progress`: gestión local en curso.
- `resolved`: gestión declarada resuelta.
- `rejected`: rechazo justificado y registrado.

Los estados se derivan de la máquina de estados canónica. La bandeja no puede cambiar estados directamente ni permitir transiciones que el backend no autorice.

### Filtros

Permitir combinar:
- estado;
- provincia y localidad;
- comunidad destino;
- categoría;
- intervalo de fecha/hora;
- motivo de revisión (ambigüedad, precisión insuficiente, Georef no disponible, sin comunidad activa, etc.);
- confirmación pendiente;
- identificador del incidente.

No ofrecer búsqueda por correo, nombre, DNI, teléfono o domicilio. El correo no debe aparecer en resultados, sugerencias, contadores ni filtros.

La paginación y ordenación se ejecutan en servidor. Los filtros se validan y limitan para evitar consultas costosas o enumeración masiva.

## 5. Ficha de incidente

La ficha se divide en bloques claramente diferenciados:

### A. Resumen operativo
- identificador del incidente;
- fecha/hora de recepción y zona horaria;
- estado actual;
- categoría;
- descripción recibida y versión publicable, cuando corresponda;
- provincia/localidad identificadas o estado «ubicación pendiente de verificar»;
- comunidad actual y versión de asignación;
- método de ubicación (GPS o manual) y precisión declarada.

### B. Evidencia territorial
- coordenadas exactas y precisión, solo para roles nacionales autorizados;
- resultado de Georef: provincia, departamento y municipio si están disponibles;
- endpoint/versión, fecha de consulta y resultado técnico;
- comunidades candidatas y motivo de ambigüedad;
- indicador visible de si la coincidencia está verificada o solo es una sugerencia.

Una coincidencia por nombre, código postal, centroide, municipio o departamento no se presenta como asignación confirmada cuando no prueba la cobertura territorial de la comunidad.

### C. Fotografías
Mostrar derivados sanitizados para revisión ordinaria. Los originales permanecen en almacenamiento privado de origen. El acceso excepcional a originales requiere autorización específica, motivo y auditoría; nunca se exponen mediante URL pública permanente.

### D. Derivación y seguimiento
- comunidad de origen, si existe;
- destino actual;
- destinos anteriores;
- estado del acuse;
- versión de asignación;
- fechas, actores y motivos;
- intentos de entrega y próximo reintento, sin exponer secretos ni tokens.

### E. Identidad administrativa restringida
El correo de la cuenta autenticada solo puede consultarse desde una sección separada del historial nacional, para el rol autorizado y con motivo de acceso. La apertura de esa sección genera un evento de auditoría. No mostrar el correo por defecto ni copiarlo a la ficha operativa o al panel local.

No se recopilan ni muestran nombre, DNI, teléfono o domicilio del denunciante como parte del modelo nacional acordado.

## 6. Revisión de casos dudosos

La bandeja nacional debe explicar por qué una alerta requiere intervención. Motivos mínimos:

- `georef_unavailable`: timeout, error o cuota agotada;
- `locality_unresolved`: Georef no devuelve localidad o no hay equivalencia RACAM verificada;
- `multiple_candidates`: más de una comunidad posible;
- `low_accuracy`: precisión insuficiente;
- `manual_location`: ubicación declarada manualmente;
- `no_active_community`: no existe comunidad activa para el área;
- `territorial_mapping_unverified`: cobertura de la comunidad no validada.

El administrador puede ver los datos territoriales disponibles, comparar candidatos y seleccionar un destino solo si tiene autoridad y evidencia suficiente. Debe registrar el motivo de la decisión. Si no puede resolverla, la alerta permanece en revisión nacional; nunca se fuerza una asignación.

El panel puede sugerir candidatos, pero debe distinguir visualmente «sugerido» de «verificado». No presentar un porcentaje de confianza inventado.

## 7. Acciones y confirmaciones

### Acciones nacionales

- asignar a una comunidad;
- reasignar a otra comunidad;
- mantener en revisión;
- marcar sin comunidad activa y dejar bajo gestión nacional;
- solicitar aclaración territorial cuando exista un mecanismo aprobado;
- rechazar solo bajo una causa permitida y con motivo obligatorio;
- consultar historial y auditoría según permisos.

Antes de asignar o reasignar, mostrar un resumen de incidente, destino, evidencia territorial y efecto de la acción. Exigir confirmación explícita y motivo cuando corresponda.

### Reasignación segura

1. Validar en backend que el actor tiene rol nacional y que el incidente sigue en la versión esperada.
2. Bloquear o serializar operaciones concurrentes sobre el incidente.
3. Conservar el mismo `incident_id`.
4. Incrementar `assignment_version`.
5. Revocar la autorización operativa del destino anterior.
6. Registrar destino anterior/nuevo, actor, hora y motivo.
7. Enviar el evento firmado al nuevo destino y esperar un acuse válido.
8. Rechazar acuses tardíos del destino anterior o de una versión anterior.
9. Si la entrega falla, mantener la alerta en estado pendiente/revisión y reintentar de forma controlada; no duplicar el incidente.

La interfaz debe comunicar «pendiente de confirmación» hasta recibir un acuse válido. No mostrar «entregada» solo porque se pulsó el botón.

### Acciones no disponibles

No incluir borrado físico del incidente en la interfaz ordinaria. Si en el futuro se aprueba una operación de retiro/ocultamiento, debe separarse del borrado del registro de auditoría y requerir política de retención, autorización y revisión legal. La auditoría es inmutable desde los paneles.

## 8. Roles y permisos

Los permisos se comprueban en backend contra una fuente de autorización administrada; no se aceptan roles, IDs de comunidad ni claims de alcance enviados por el cliente.

| Capacidad | Admin nacional | Admin local de destino | Vecino autenticado |
|---|---:|---:|---:|
| Ver bandeja nacional | Sí | No | No |
| Ver incidentes asignados a su comunidad | Sí, según necesidad | Sí | No |
| Ver coordenadas exactas | Sí, si autorizado | Solo en su ámbito y si necesario | Solo su propio reporte, según UX aprobada |
| Asignar/reasignar comunidad | Sí | No | No |
| Actualizar gestión local | Según supervisión | Sí, en su ámbito | No |
| Consultar correo en historial nacional | Rol nacional específico, auditado | No | No |
| Ver mapa público sanitizado | Sí | Sí | Sí |
| Administrar auditoría | Lectura restringida | Solo eventos de su ámbito permitidos | No |

La administración nacional no obtiene por defecto acceso al expediente comunitario original completo. La comunidad de origen conserva la custodia del expediente privado; el destino recibe solo la proyección mínima autorizada. El administrador local nunca consulta incidentes de otras comunidades.

## 9. Historial y auditoría

Registrar como mínimo:
- creación/recepción del incidente;
- cambios de estado;
- asignación, derivación y reasignación;
- confirmaciones y rechazos de recepción;
- accesos a coordenadas exactas;
- consulta del correo del denunciante;
- acceso excepcional a originales fotográficos;
- cambios de catálogo o configuración;
- exportaciones y acciones de moderación.

Cada evento registra identificador, actor autenticado, rol/ámbito efectivo, acción, incidente, fecha/hora UTC, resultado, destino anterior/nuevo y motivo cuando corresponda. Evitar guardar secretos, tokens o contenido privado innecesario en logs.

La auditoría debe ser append-only desde el punto de vista de la aplicación, con controles de integridad y permisos separados. Un administrador funcional no puede editar ni borrar eventos. Debe existir monitoreo de accesos fallidos y patrones anómalos.

## 10. Mapa operativo frente a mapa público

**Mapa operativo:** solo personal autorizado. Puede mostrar coordenadas exactas, precisión, evidencia territorial y estado de asignación. Las consultas a coordenadas exactas quedan auditadas.

**Mapa público:** solo datos sanitizados y ubicación generalizada. No muestra coordenadas exactas, correo, identidad, domicilio ni referencias que permitan inferir la vivienda del denunciante. Las fotografías públicas son derivados sin EXIF/GPS. El feed público debe tener una proyección de datos independiente, no una consulta directa a tablas privadas.

No se debe permitir que un administrador local publique accidentalmente datos privados al editar la descripción. La publicación usa campos/proyecciones explícitamente permitidos y, cuando corresponda, moderación.

## 11. Exportación y reportes

La exportación está deshabilitada por defecto durante la primera versión. Si se habilita más adelante:
- requerir permiso específico y motivo;
- limitar a campos operativos necesarios y al ámbito del actor;
- excluir correo, coordenadas exactas, originales fotográficos, tokens y datos de autenticación;
- registrar quién exportó, cuándo, filtros, alcance y cantidad;
- aplicar límites de volumen y expiración de enlaces;
- no generar archivos públicos ni enlaces permanentes.

Los reportes agregados deben evitar grupos tan pequeños que permitan reidentificar a una persona.

## 12. Seguridad de interfaz y operación

- Revalidar sesión, rol, ámbito y versión de asignación en cada acción del servidor.
- Protección CSRF cuando aplique, CSP, escape de contenido y defensa contra XSS almacenado.
- No insertar descripciones de usuarios como HTML ejecutable.
- No guardar coordenadas, correos ni datos sensibles en local storage, URLs, telemetría o analítica.
- Evitar que los datos sensibles aparezcan en notificaciones del sistema o previsualizaciones.
- Sesiones con expiración y reautenticación para operaciones sensibles.
- Registrar errores con IDs de correlación, no con payloads privados.
- Controles contra enumeración de IDs, scraping, fuerza bruta y abuso.
- Accesibilidad: navegación por teclado, etiquetas, contraste, estados no dependientes solo del color y compatibilidad con lectores de pantalla.
- Diseño adaptable a pantallas móviles sin ocultar las confirmaciones o el contexto de la acción.

## 13. Estados de interfaz y resiliencia

Definir vistas explícitas para:
- carga inicial y paginación;
- bandeja vacía;
- búsqueda sin resultados;
- error de red y reintento;
- servicio Georef indisponible;
- incidente ya modificado por otro administrador;
- destino inactivo;
- acuse pendiente, vencido o inválido;
- permiso insuficiente;
- sesión vencida;
- incidente cerrado o reasignado mientras la ficha estaba abierta.

Ante conflicto de versión, no sobrescribir. Actualizar la ficha y pedir al operador revisar la nueva situación antes de repetir la acción.

## 14. Auditoría de cambios de configuración

El catálogo de categorías, reglas de asignación, equivalencias territoriales y comunidades activas son datos críticos. Cada modificación debe:
- tener actor autorizado;
- registrar valor anterior y nuevo o su representación segura;
- registrar fecha/hora y motivo;
- validar que no rompa correspondencias activas;
- contar con versión y posibilidad de reversión controlada;
- no modificar retroactivamente el historial de incidentes.

## 15. Criterios de aceptación

Antes de habilitar el panel deben superarse, al menos, estas pruebas:

1. Un administrador local no puede consultar bandejas ni incidentes de otra comunidad.
2. Un usuario sin rol nacional no puede asignar o reasignar, incluso manipulando solicitudes.
3. El correo no aparece en búsquedas, bandejas, mapa, exportación ni panel local.
4. El acceso autorizado al correo genera auditoría.
5. Coordenadas exactas no aparecen en feed público, logs ni telemetría.
6. La ficha distingue evidencia verificada de candidatos sugeridos.
7. Georef caído o sin localidad no impide conservar el incidente en revisión nacional.
8. Dos operadores que actúan simultáneamente no pueden producir asignaciones inconsistentes.
9. Una reasignación conserva el ID, incrementa versión y revoca el destino anterior.
10. Un acuse vencido, repetido o de una versión anterior se rechaza.
11. El panel no muestra éxito de entrega antes del acuse válido.
12. La auditoría no puede modificarse ni eliminarse desde el panel.
13. Las fotografías públicas carecen de EXIF/GPS y no exponen originales privados.
14. Las exportaciones permanecen deshabilitadas o respetan el permiso y alcance definidos.
15. Todas las vistas críticas funcionan en móvil y escritorio con controles accesibles.

## 16. Dependencias previas a implementación

- Confirmar y provisionar un proyecto Supabase nacional independiente, sin modificar el proyecto comunitario existente.
- Confirmar disponibilidad/cupo y permisos administrativos antes de crear recursos.
- Aprobar el modelo de datos, RLS, funciones Edge y contratos firmados ya documentados.
- Revisar base jurídica, aviso al usuario, retención y procedimiento de acceso a datos.
- Validar la cobertura territorial de cada comunidad; hasta entonces, los casos ambiguos siguen en revisión nacional.
- Definir formalmente qué cuentas tienen rol nacional y cómo se revoca.
- Implementar en entorno aislado y superar pruebas negativas de autorización, privacidad, idempotencia y reasignación.
- Verificar web y Android por separado; una publicación web no actualiza el paquete Android.

## 17. Documentos relacionados

- `docs/ESPECIFICACION_ALERTA_GPS_Y_DERIVACION_NACIONAL.md`
- `docs/DISENO_TERRITORIAL_Y_RECEPCION_ALERTA_GPS.md`
- `docs/MODELO_DATOS_Y_PERMISOS_ALERTA_GPS.md`
- `docs/MAQUINA_ESTADOS_Y_PRUEBAS_ALERTA_GPS.md`
- `docs/PROPUESTA_ESQUEMA_SQL_Y_MIGRACIONES_ALERTA_GPS.md`
- `docs/ARQUITECTURA_EDGE_Y_PROTOCOLO_ALERTA_GPS.md`
- `supabase/contracts/alert-gps-event.v1.json`
- `supabase/contracts/alert-gps-receipt.v1.json`
