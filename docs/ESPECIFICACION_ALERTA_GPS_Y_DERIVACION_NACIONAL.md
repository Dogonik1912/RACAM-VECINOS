# RACAM — Especificación funcional y técnica de ALERTA GPS

Fecha: 30 de diciembre de 2026  
Repositorio: `Dogonik1912/RACAM-VECINOS`  
Rama: `main`  
Estado: especificación aprobada para diseño; implementación pendiente de validación territorial y revisión de seguridad.

## 1. Alcance

El botón se denomina exactamente **ALERTA GPS** y estará disponible en RACAM VECINOS y RACAM Argentina. Debe conservar la identidad institucional existente y ubicarse de forma prominente debajo de los botones principales de portada/encabezado.

La función permite a una persona registrada enviar un reporte geolocalizado. No sustituye ni promete conexión con policía, bomberos, ambulancias u otros servicios de emergencia.

## 2. Flujo del vecino

1. La persona autenticada toca ALERTA GPS.
2. La aplicación solicita permiso de ubicación en ese momento, no antes.
3. Obtiene coordenadas, precisión y hora de captura. Si el permiso se deniega, no hay señal o la precisión no es suficiente, permite corregir/indicar manualmente la ubicación y marca claramente el método usado.
4. Selecciona una categoría desde un catálogo amplio con búsqueda y opción «Otro».
5. Escribe una descripción libre.
6. Puede adjuntar hasta dos fotografías.
7. Revisa los datos y confirma el envío.
8. Recibe un identificador y confirmación de recepción; no se promete atención de emergencia.

Categorías iniciales: desastres naturales; accidentes; tránsito y rutas; incendios; infraestructura; servicios públicos; seguridad y prevención; salud; animales; ambiente; y otros. El catálogo debe ser extensible sin desplegar código para cada nueva categoría, con validación en servidor.

## 2.1 Consulta territorial Georef en tiempo real

La descarga completa de Georef es una optimización opcional, no un requisito para que ALERTA GPS pueda funcionar. Si la base local no contiene una correspondencia suficiente, el backend de RACAM puede consultar la API oficial Georef en tiempo real usando las coordenadas capturadas.

Flujo recomendado:
1. Validar en backend que las coordenadas sean numéricas, estén dentro del territorio esperado y tengan precisión suficiente.
2. Consultar el endpoint oficial de georreferenciación inversa `/georef/api/v2.0/ubicacion` con latitud y longitud.
3. Interpretar provincia, departamento y municipio cuando corresponda. El recurso `/ubicacion` no garantiza devolver una localidad: su respuesta documentada identifica provincia, departamento y municipio (si aplica). No inferir una localidad concreta a partir del municipio ni asumir que la respuesta identifica una comunidad RACAM inequívoca.
4. Cruzar los identificadores/nombres territoriales devueltos con el directorio RACAM y las comunidades activas. Si el directorio no permite resolver una localidad con evidencia suficiente, mantener `national_review`; no realizar consultas adicionales masivas ni descargar catálogos completos como parte de este flujo.
5. Si hay una sola coincidencia fiable, asignar automáticamente. Si hay ambigüedad, ausencia de localidad, precisión insuficiente, timeout, error o cuota agotada, crear el caso en `national_review`.
6. Guardar fuente, fecha de consulta, versión/endpoint, resultado territorial y nivel de confianza para auditoría; no guardar datos personales innecesarios de la consulta.

Resiliencia y cuotas:
- La llamada se realiza desde backend, nunca directamente desde el navegador como autoridad de asignación.
- Aplicar caché por área/coordenada generalizada y jerarquía territorial cuando sea seguro, con expiración y actualización; no reutilizar un resultado antiguo como prueba de precisión GPS actual.
- Aplicar límites propios por usuario/IP y una cola con control de concurrencia, respetando las cuotas públicas de Georef.
- Reintentar solo errores transitorios con espera incremental; usar timeout y circuit breaker para no bloquear el envío.
- Ante cuota agotada o indisponibilidad, conservar el reporte y enviarlo a la bandeja nacional; la derivación manual sigue siendo el mecanismo de continuidad.
- Mantener una tabla local de correspondencias RACAM↔Georef y sus identificadores si se puede obtener o construir gradualmente. Esta caché mejora rendimiento, pero no sustituye la revisión nacional en casos dudosos.

Georef es un servicio público gratuito, sujeto a cuotas y condiciones de uso. La aplicación debe atribuir la fuente como “Servicio Georef – argentina.gob.ar/georef” y respetar la licencia CC BY 4.0 al reutilizar sus datos. La disponibilidad externa no debe ser una dependencia crítica para aceptar y guardar una alerta.

## 2.2 Criterio de correspondencia territorial y habilitación de asignación automática

La respuesta de `/ubicacion` identifica provincia, departamento y municipio cuando corresponde; no identifica necesariamente la localidad puntual. Por eso, provincia + departamento o provincia + municipio no bastan por sí solos para asignar una alerta a una comunidad cuyo alcance sea una localidad.

Reglas obligatorias:
- No asignar automáticamente por coincidencia aproximada de nombres, código postal, centroide, municipio o departamento.
- La correspondencia debe usar identificadores oficiales Georef cuando estén disponibles y una relación RACAM revisada que defina expresamente el territorio cubierto por cada comunidad.
- La cobertura de una comunidad debe representar su alcance real (localidad o conjunto de localidades), no asumir que cubre todo el departamento o municipio.
- Si el punto cae en un territorio que contiene varias localidades posibles, o la cobertura RACAM no está definida de forma verificable, usar `national_review`.
- Las equivalencias por nombre solo pueden servir para proponer candidatos a revisión; nunca son prueba suficiente para asignar.
- Registrar quién verificó cada correspondencia, cuándo, con qué fuente/identificador y cuándo fue revisada por última vez.
- No incorporar ni descargar un padrón completo de Georef para resolver estas correspondencias. Se completarán de manera gradual cuando sea necesario y mediante revisión administrativa.

Estado observado en la inspección de solo lectura del proyecto RACAM VECINOS (30-12-2026):
- Hay una comunidad activa: RACAM VECINOS Tafí del Valle.
- Su localidad asociada figura como “Tafí del Valle”, provincia “Tucumán”; el campo de departamento está vacío.
- Las 22.784 filas de `racam_localities` tienen `georef_id` nulo/vacío.
- La tabla de localidades no dispone actualmente de geometrías territoriales.
- En consecuencia, todavía no existe evidencia suficiente en los datos actuales para habilitar asignación automática territorial. Hasta que se revise y documente la cobertura de Tafí del Valle, sus alertas deberán entrar en revisión nacional, sin impedir su recepción.

## 3. Resolución territorial y derivación

La asignación automática utiliza coordenadas y referencias territoriales oficiales (Georef), junto con el directorio RACAM y las comunidades activas. El código postal es un dato auxiliar, nunca la única clave territorial.

Estados de enrutamiento:
- `auto_assigned`: coincidencia territorial inequívoca con una comunidad activa.
- `national_review`: ubicación ambigua, baja precisión, localidad sin correspondencia fiable o servicio territorial no disponible.
- `national_only`: no existe comunidad RACAM activa para el territorio.
- `community_received`: la comunidad confirmó recepción.
- `reassigned`: la administración nacional corrigió el destino, conservando el historial.

Una alerta dudosa no se descarta ni se asigna por aproximación. Queda en la bandeja nacional de pendientes. Los administradores nacionales revisan ubicación y referencias y derivan a la comunidad correspondiente. Si no existe comunidad activa, permanece bajo gestión nacional.

La derivación debe mantener un único identificador lógico de incidente; no crear reportes duplicados. Toda derivación o reasignación guarda origen, destino, actor, fecha/hora y motivo opcional.

## 4. Separación de datos entre comunidad y nación

La arquitectura objetivo conserva cada comunidad en su propio proyecto Supabase independiente.

### Proyecto de la comunidad
Guarda el expediente operativo completo del reporte: ubicación precisa, precisión GPS, categoría, descripción, fotografías originales/sanitizadas, estado local y eventos de gestión. Solo los administradores autorizados de esa comunidad acceden a su historial.

### Proyecto nacional RACAM Argentina
Guarda el registro nacional necesario para el mapa público, la coordinación y la auditoría: identificador del incidente, fecha/hora, categoría, descripción publicable, localidad/provincia, ubicación pública generalizada, fotografías sanitizadas, estado público, comunidad destino y trazabilidad de derivación. La eventual conservación del correo verificado como identificador administrativo nacional es opcional y queda condicionada a aprobación expresa de finalidad, aviso, base jurídica, retención y permisos. Hasta esa aprobación, no se transmite ni se persiste nacionalmente.

No copiar a la nación nombre, DNI, teléfono, domicilio ni formularios comunitarios. El correo se obtiene exclusivamente en el backend a partir de la sesión autenticada; nunca se acepta el correo enviado por el navegador como dato fiable.

## 5. Contrato de integración comunidad → nación

No reutilizar `identity-assertion.v1.json` ni su propósito `community-membership-request`.

Crear un contrato independiente y versionado para `alert-gps-report`, con:
- emisor comunitario registrado;
- audiencia fija del backend nacional;
- identificador de evento único y protección contra repetición;
- marca temporal y expiración breve;
- autenticación/firma servidor a servidor;
- versión de esquema;
- lista explícita de campos permitidos;
- idempotencia por identificador de incidente.

La identidad del usuario no debe incluirse en claims públicos del token. El backend comunitario obtiene la identidad desde la sesión verificada, pero no transmite el correo nacionalmente salvo que exista aprobación expresa y un campo administrativo autorizado. El backend nacional valida emisor, comunidad, firma, vigencia, audiencia e idempotencia antes de guardar.

## 6. Mapa público y privacidad

El mapa nacional muestra fecha, hora, tipo de incidente, descripción publicable, estado, localidad/área y fotografías sanitizadas. Nunca muestra correo, nombre, DNI, teléfono, domicilio ni identificadores del denunciante.

Las coordenadas exactas quedan restringidas a la gestión autorizada. La vista pública utiliza ubicación generalizada para evitar revelar domicilios o ubicaciones sensibles. La política de generalización debe ser consistente y documentada.

Las imágenes deben eliminar metadatos EXIF/GPS antes de su publicación. El almacenamiento debe separar originales privados y derivados públicos, con validación de tipo/tamaño y acceso firmado o controlado. Límite: dos imágenes por reporte.

## 7. Panel nacional y panel comunitario

### RACAM Argentina
- Bandeja de alertas sin comunidad confirmada.
- Mapa y ficha de ubicación para revisión autorizada.
- Identificación de provincia/localidad y comunidades candidatas.
- Derivar, reasignar y registrar motivo.
- Seguimiento de pendientes, recibidas, en curso y resueltas.
- Historial administrativo sin correo por defecto; solo podrá incorporarlo tras aprobación expresa y con permiso específico y auditoría.
- Registro inmutable de derivaciones, cambios críticos y eliminaciones.

### Comunidad
- Ver exclusivamente reportes derivados a su comunidad.
- Consultar ubicación precisa y datos operativos según su rol.
- Actualizar estado y dejar constancia de la gestión.
- No consultar reportes de otras comunidades ni el correo del denunciante en el mapa público.

## 8. Estados operativos sugeridos

`received`, `national_review`, `assigned`, `community_received`, `in_progress`, `resolved`, `rejected`, `reassigned`.

Los cambios de estado deben validarse en servidor y conservar eventos históricos; no sobrescribir el historial.

## 9. Auditoría y borrado

Toda acción administrativa relevante registra: incidente, actor, ámbito/comunidad, acción, fecha/hora, destino anterior/nuevo y motivo cuando corresponda.

Si un administrador elimina un reporte, se conserva un registro de auditoría no eliminable desde los paneles, con identificador del reporte, administrador, fecha/hora, ámbito y motivo opcional. El borrado de la vista pública no debe borrar la evidencia de auditoría. Deben definirse retención y acceso antes de producción.

## 10. Seguridad y controles obligatorios

- Requerir sesión autenticada y registro habilitado para enviar.
- Derivar identidad y correo desde Auth en backend.
- No aceptar permisos/roles declarados por el cliente.
- Mantener RLS y acceso directo denegado; toda operación pasa por funciones de servidor con autorización por ámbito.
- No reutilizar `neighbor_gestiones` ni `neighbor_notices`.
- Limitar frecuencia y tamaño de reportes; proteger contra spam y abuso.
- Validar MIME real, tamaño y cantidad de imágenes.
- Evitar registrar tokens, coordenadas privadas o correos en logs técnicos.
- Probar rechazo de eventos falsificados, repetidos, vencidos o emitidos por una comunidad no registrada.
- Probar aislamiento: administrador local A no puede leer reportes de B; administrador nacional solo ve el ámbito nacional permitido.
- Si falla la geolocalización o el servicio territorial, mantener la alerta en revisión nacional; nunca inventar comunidad.

## 11. Fases antes de producción

1. Completar cruce territorial RACAM–Georef y revisar excepciones.
2. Aprobar contrato comunidad→nación y modelo de datos nacional/comunitario.
3. Diseñar migraciones y políticas RLS separadas, con pruebas negativas.
4. Implementar almacenamiento y sanitización de fotografías.
5. Implementar backend de recepción, bandeja nacional, derivación y paneles.
6. Implementar botón y flujo de envío en las dos aplicaciones, preservando identidad institucional.
7. Ejecutar pruebas funcionales, seguridad, privacidad, idempotencia, fallos de red y rutas de derivación.
8. Desplegar web y verificarla; preparar y verificar Android por separado. Un despliegue web no actualiza por sí mismo el paquete Android.

## 12. Límites de esta especificación

Este documento registra el comportamiento acordado; no es una migración ni autoriza cambios directos en producción. No se han creado tablas, políticas, buckets, funciones ni pantallas. No se ha realizado ningún despliegue. La implementación queda pendiente de completar la validación territorial, revisar la topología comunitaria y aprobar los controles de seguridad.


## 13. Documentos técnicos complementarios — 30 de diciembre de 2026

El diseño detallado de correspondencias territoriales, recepción, idempotencia, derivación y reasignación se encuentra en:

- `docs/DISENO_TERRITORIAL_Y_RECEPCION_ALERTA_GPS.md`
- Contrato servidor a servidor independiente: `supabase/contracts/alert-gps-event.v1.json`

El contrato de ALERTA GPS no sustituye ni modifica el contrato de identidad comunitaria `identity-assertion.v1.json`. Ambos tienen propósitos, audiencias y datos distintos.

La correspondencia territorial se habilita solo tras revisión y verificación administrativa. Hasta entonces, los casos permanecen en `national_review`. Los documentos complementarios son especificaciones; no son migraciones ni implementaciones.


## 14. Máquina de estados y aceptación técnica — 30 de diciembre de 2026

La máquina de estados canónica y la matriz de pruebas se documentan en `docs/MAQUINA_ESTADOS_Y_PRUEBAS_ALERTA_GPS.md`. Este documento define estados, transiciones permitidas, confirmación autenticada de destino, reintentos, reasignación serializada, rechazo, reapertura y pruebas funcionales/seguridad.

No se considera apto para producción hasta aprobar la revisión legal, verificar correspondencias territoriales, confirmar el proyecto Supabase nacional y superar todas las pruebas en entorno aislado. No se han ejecutado pruebas de aplicación ni cambios de base de datos.


## 15. Propuesta de esquema nacional y secuencia de migraciones — 30 de diciembre de 2026

La arquitectura de datos, separación de esquemas, entidades lógicas, permisos, pruebas SQL y orden de migraciones se detalla en:

- `docs/PROPUESTA_ESQUEMA_SQL_Y_MIGRACIONES_ALERTA_GPS.md`

La propuesta es para un proyecto Supabase nacional independiente. No debe aplicarse al proyecto comunitario existente. No se ha confirmado todavía el proyecto nacional ni se ha ejecutado SQL.


## 16. Funciones Edge y protocolo de recibos — 30 de diciembre de 2026

El catálogo de funciones lógicas, flujos de envío/ingestión/derivación/confirmación/reasignación/consulta, controles de seguridad y orden de implementación se encuentra en:

- `docs/ARQUITECTURA_EDGE_Y_PROTOCOLO_ALERTA_GPS.md`

El contrato versionado para acuses y confirmaciones firmadas se encuentra en:

- `supabase/contracts/alert-gps-receipt.v1.json`

Ambos son diseños previos a implementación. No se desplegaron funciones ni se configuraron secretos o endpoints.


## 17. Diseño del panel nacional de administración — 30 de diciembre de 2026

El diseño funcional, de navegación, roles, filtros, ficha de incidente, revisión de casos dudosos, reasignación segura, mapas, auditoría, exportaciones y criterios de aceptación se documenta en:

- `docs/DISENO_PANEL_NACIONAL_ALERTA_GPS.md`

El panel distingue mapa operativo restringido de mapa público sanitizado. El correo del denunciante permanece en una sección del historial nacional con permiso específico y auditoría de consulta; no aparece en bandejas, búsquedas, exportaciones ordinarias ni paneles comunitarios. La reasignación conserva el `incident_id`, incrementa `assignment_version`, revoca el destino anterior y requiere acuse válido del nuevo destino.

Este documento es un diseño previo a implementación. No se han creado pantallas, tablas, políticas, funciones ni despliegues.


## 18. Plan de implementación por fases — 30 de diciembre de 2026

El orden de construcción, puertas de aprobación, dependencias, pruebas, despliegue gradual, observabilidad y rollback se encuentra en:

- `docs/PLAN_IMPLEMENTACION_ALERTA_GPS_POR_FASES.md`

El plan establece como bloqueos previos a producción la identificación de un proyecto Supabase nacional independiente, la aprobación legal/retención, la validación de coberturas territoriales y la revisión de seguridad. No autoriza reutilizar el proyecto comunitario existente ni modificar Tafí del Valle por defecto.

El plan es documentación de ejecución. No se han aplicado migraciones, creado recursos ni desplegado cambios.


## 19. Infraestructura nacional existente — verificación 30 de diciembre de 2026

Se confirmó mediante inspección de solo lectura que ya existe un proyecto Supabase independiente `RACAM ARGENTINA`, separado de `RACAM VECINOS), y un proyecto Vercel `racam-argentina` con dominio de producción verificado. No es necesario crear otro proyecto Supabase para continuar el diseño.

El proyecto nacional contiene el directorio y el CMS, pero aún no contiene las tablas ni las funciones de ALERTA GPS. Las políticas RLS actuales del esquema nacional no tienen políticas explícitas; RLS está habilitado, por lo que el acceso directo queda denegado por defecto. La revisión de las funciones privilegiadas y sus autorizaciones es una condición previa.

El bucket institucional existente es público y no puede usarse para originales ni fotografías privadas de ALERTA GPS. Se requiere almacenamiento privado separado.

El inventario, las advertencias y los bloqueos pendientes están documentados en:

- `docs/INVENTARIO_INFRAESTRUCTURA_NACIONAL_Y_BLOQUEOS_ALERTA_GPS.md`

La verificación no creó ni modificó recursos, no leyó secretos y no desplegó cambios.


## 20. Revisión previa del backend nacional — 30 de diciembre de 2026

La revisión estática de las funciones `national-directory` y `national-cms`, sus patrones de autenticación y los avisos del Security Advisor se documenta en:

- `docs/REVISION_PREVIA_BACKEND_NACIONAL_ALERTA_GPS.md`

Antes de crear endpoints de ALERTA GPS deben revisarse el RPC público, la autorización por acción/rol, la auditoría, los límites de solicitudes y la validación de archivos. El bucket institucional existente es público y no se reutilizará para fotografías privadas. No se modificó código ni configuración durante la revisión.

## Documento técnico del backend nacional

La implementación técnica detallada, contrastada con el proyecto Supabase RACAM Argentina ya identificado (`rmttldhnccirmvxgbmzw`), se mantiene en [IMPLEMENTACION_TECNICA_BACKEND_NACIONAL_ALERTA_GPS.md](IMPLEMENTACION_TECNICA_BACKEND_NACIONAL_ALERTA_GPS.md). Es un diseño previo: no se han aplicado migraciones ni desplegado funciones.


## Aclaración de privacidad — decisión previa a persistencia

La arquitectura no debe interpretar las menciones anteriores al correo verificado como autorización automática para transferirlo o almacenarlo en RACAM Argentina. El valor por defecto es no compartir ni replicar identidad del denunciante entre proyectos. Cualquier excepción requiere aprobación expresa documentada de finalidad, aviso al usuario, base jurídica, retención, responsables y permisos de acceso auditados. El mapa y las bandejas operativas ordinarias nunca muestran correo ni otros datos personales. Esta aclaración no modifica el prototipo, el contrato firmado ni la base de datos: es una condición de diseño pendiente.
