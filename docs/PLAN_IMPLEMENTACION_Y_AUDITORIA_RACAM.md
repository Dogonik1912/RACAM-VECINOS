# RACAM — Plan de implementación y auditoría de preparación

Fecha de corte: 29 de diciembre de 2026  
Repositorio: `Dogonik1912/RACAM-VECINOS`  
Rama de trabajo: `main`  
Portal nacional: `racam-argentina/`  
Aplicación comunitaria existente: raíz del repositorio

Este documento fija el alcance funcional, las dependencias, los hallazgos de auditoría y las condiciones de salida a producción. No autoriza despliegues ni cambios directos en Supabase.

## 1. Arquitectura funcional acordada

### 1.1 Identidad nacional RACAM Argentina

1. El portal ofrece un botón **Registrarse** que abre un formulario desplegable.
2. El formulario solicita correo electrónico y aceptación explícita de términos, condiciones y política de privacidad nacional.
3. RACAM envía un enlace de verificación por correo. **Abrir correo** es solo una ayuda de navegación; la verificación real ocurre al validar el enlace.
4. El enlace devuelve al usuario al portal nacional.
5. Tras verificar la identidad, RACAM genera un código individual, personal e intransferible.
6. El código identifica la cuenta nacional y permite iniciar solicitudes en cualquier comunidad creada y disponible.
7. El código no concede por sí mismo acceso a información privada ni permisos comunitarios. Debe poder revocarse, tener vencimiento y protegerse contra reutilización indebida.

RACAM Argentina conserva únicamente correo verificado, identificador mínimo de identidad nacional, estado y datos técnicos estrictamente necesarios. No recibe copias de expedientes ni formularios comunitarios.

### 1.2 Registro independiente por comunidad

1. El directorio nacional permite seleccionar únicamente comunidades existentes y disponibles.
2. La comunidad presenta su propio formulario, condiciones y política de privacidad.
3. Su administración puede crear, editar, ordenar, marcar como obligatorio/opcional y eliminar campos.
4. La solicitud se guarda en el ámbito de esa comunidad y queda pendiente de aprobación.
5. Mientras está pendiente, el usuario puede visualizar la página pública, pero no utilizar funciones restringidas.
6. La aprobación o rechazo es independiente en cada comunidad. La aprobación en una no habilita ninguna otra.

Los formularios deben ser configurables por datos, con validación de servidor. No se deben ejecutar scripts arbitrarios introducidos por administradores.

### 1.3 Administración nacional y comunitaria

**Administración nacional:** gestiona publicaciones, secciones, tarjetas, campos, imágenes, portada, directorio y permisos nacionales.

**Administración comunitaria:** dispone de las mismas herramientas editoriales, pero únicamente sobre su comunidad: publicaciones, secciones, tarjetas, formularios, campos, imágenes, portada, solicitudes y miembros de su ámbito.

La autorización debe comprobarse en el servidor en cada operación. Ocultar botones en el navegador no constituye control de acceso.

### 1.4 Identidad institucional inalterable

Los paneles no podrán cambiar:
- El nombre/título institucional de RACAM.
- La bandera vertical fija a la izquierda, con franjas celeste/blanco/celeste y Sol de Mayo oficial centrado en la franja blanca.
- El logotipo institucional oficial.

La portada, las imágenes de contenido, las tarjetas y las publicaciones sí serán administrables. Las protecciones de marca deben aplicarse también en backend, no solo en la interfaz.

## 2. Límites de seguridad y datos

- Una identidad nacional y autorizaciones independientes por comunidad.
- No confiar en `user_metadata` para roles o permisos.
- Roles y asignaciones solo en tablas controladas por servidor o `app_metadata` protegido.
- Ningún administrador comunitario puede elevarse a administrador nacional.
- Ningún administrador comunitario puede leer o modificar registros, archivos, formularios o contenido de otra comunidad.
- Las tablas y objetos de Storage deben tener aislamiento por comunidad y políticas verificables.
- Registrar actor, acción, entidad, ámbito y fecha en auditoría.
- Confirmación de borrado y papelera/restauración para contenido editorial.
- No borrar ni reasignar automáticamente registros comunitarios existentes durante la migración.
- No otorgar administradores comunitarios automáticamente. Durante el desarrollo, el propietario del proyecto conserva el control de nombramientos y permisos.

**Decisión técnica resuelta por el propietario (29-12-2026):** cada comunidad tendrá su propio proyecto Supabase independiente, con Postgres, Auth, Storage, Edge Functions y configuración aislados. RACAM Argentina conserva únicamente identidad nacional mínima, códigos, directorio y el registro de conexión de cada comunidad. No se usará una base compartida para expedientes comunitarios. La implementación de esta topología queda sujeta a revisar el límite de proyectos y costos: la organización actual muestra dos proyectos activos y el plan Free admite dos proyectos activos. No crear proyectos ni cambiar el plan sin autorización específica. Ver `docs/ARQUITECTURA_SUPABASE_INDEPENDIENTE_POR_COMUNIDAD.md`.

## 3. Estado técnico comprobado al corte

### Repositorio y aplicaciones

- El repositorio contiene dos aplicaciones diferenciadas: portal nacional en `racam-argentina/` y RACAM VECINOS en la raíz.
- El portal nacional actual muestra el directorio y enlaza comunidades; aún no implementa el registro nacional descrito ni el panel editorial completo.
- `admin.html` es el panel legado de RACAM VECINOS; no es el panel editorial nacional.
- `directorio-admin.html` administra localidades/códigos y transferencias; no es el CMS solicitado.
- Las pruebas Playwright actuales se centran en `directorio.html` de la raíz. No cubren integralmente el portal nacional ni los nuevos flujos.
- El workflow de calidad del commit `cc728eade36b467f0a822e06a97f7c40f5b7fdc6` terminó correctamente. Ese resultado valida únicamente los controles existentes, no las funciones aún no implementadas.

### Supabase (lectura de solo consulta)

Proyecto activo: `xmkztxreosmcaffrikfd`.

- La función `directory` está activa en versión 10.
- La función `access` desplegada está en versión 5 y conserva el flujo legado basado en registros aprobados. La versión de código en GitHub incorpora respuestas menos reveladoras y limitación de solicitudes, pero no está desplegada.
- La función `admin` desplegada está en versión 1 y usa una autorización por correo fijo; debe sustituirse por autorización basada en roles y ámbito.
- Hay tablas de administradores nacionales y comunitarios. En la inspección, existía una asignación nacional y no había administradores comunitarios asignados.
- Las tablas heredadas `neighbor_registrations`, `partner_registrations`, `neighbor_notices` y `neighbor_gestiones` no incluyen `community_id`. No deben reutilizarse como si ya ofrecieran aislamiento multi-comunidad.
- Las tablas administrativas con RLS y sin políticas mantienen denegación por defecto; no se debe abrir acceso directo para resolverlo.
- La migración `20261229160000_atomic_access_rate_limit.sql` está en GitHub, pero no figura entre las migraciones aplicadas en el proyecto. No se debe desplegar el flujo legado ni aplicar esa migración sin revisar su compatibilidad con la nueva arquitectura.

### Asesores Supabase observados

- Informativo: cinco tablas administrativas/auditoría tienen RLS habilitado y no tienen políticas directas. Mantenerlas cerradas salvo que se diseñen políticas específicas.
- Advertencia: protección de contraseñas filtradas desactivada. Revisar disponibilidad según el plan y el método de autenticación definitivo.
- Rendimiento: trece claves foráneas sin índice de cobertura y dos índices marcados como no utilizados. Evaluar antes de cambiar; no eliminar índices solo por la advertencia.
- No se ha realizado pentest externo ni se ha demostrado aislamiento real entre administradores de distintas comunidades.

## 4. Pendientes heredados que deben incluirse en el plan

1. **Registro y acceso:** reemplazar el flujo legado de registro/aprobación por identidad nacional verificada, código personal y solicitudes comunitarias independientes.
2. **Autorización:** sustituir el correo fijo de la Edge Function `admin` por RBAC nacional/comunitario validado en servidor.
3. **CMS:** construir paneles editorial nacional y comunitario, gestión de campos, tarjetas, secciones, imágenes, portadas, papelera y auditoría.
4. **Aislamiento:** resolver las tablas heredadas sin `community_id` y definir la separación efectiva de expedientes sin mover ni exponer datos existentes.
5. **Logo de RACAM VECINOS:** el arte de portada `assets/racam-cover-original.png` todavía contiene el emblema anterior. Reemplazar únicamente el emblema integrado por el logotipo institucional nuevo, preservando la portada, composición, botones, enlaces y destinos.
6. **Enlaces externos:** los enlaces de Instagram y LinkedIn del portal nacional están actualmente configurados para navegar en la misma pestaña. Las pruebas existentes validan enlaces del directorio raíz, no el comportamiento integral del portal nacional ni la capa blanca/botón Cerrar reportados. Añadir pruebas reales de navegación, retorno y ausencia de overlays bloqueantes.
7. **SSO y dominios:** no desactivar SSO ni modificar ajustes de Vercel durante esta preparación. Antes de dominios propios, revisar la política de protección, DNS, callbacks y allowlists de Auth con pruebas específicas; no considerar resuelto hasta comprobar el flujo real.
8. **Google Play:** faltan preparación Android nativa/PWA completa, iconos y manifiestos verificados, política legal final, Data Safety, eliminación de cuenta y pruebas móviles reales. No afirmar que está listo para publicación.
9. **Límite de builds:** el bloqueo/límite `build-rate-limit` quedó pendiente de diagnóstico. No tocar Vercel durante esta preparación; resolverlo por separado cuando se autorice revisar esa plataforma.
9. **Pruebas del directorio:** conservar la comprobación real del código 4137 y la entrada a Tafí del Valle. El portal nacional debe seguir siendo el directorio, nunca la portada local.
11. **Documentación legal y privacidad:** completar responsable, finalidades, retención, derechos, consentimiento versionado y tratamiento/transferencia internacional antes de habilitar registros públicos.

## 5. Estrategia de implementación

### Fase A — Preparación sin impacto productivo
- Mantener el trabajo en `main`.
- Inspeccionar cada archivo y función afectada.
- Definir el modelo de identidad, solicitudes, roles, contenido, campos, medios y auditoría, con proyecto Supabase independiente por comunidad.
- Diseñar migración reversible y compatibilidad de datos heredados.
- Añadir pruebas automatizadas antes de habilitar rutas de escritura.
- No tocar datos, esquema, funciones desplegadas, secretos, Auth, SSO, Vercel ni producción.

### Fase B — Implementación en repositorio
- Portal nacional: registro desplegable, consentimiento y retorno de verificación, código personal y directorio.
- Comunidad: formulario dinámico, consentimiento y estados de solicitud.
- Backend: funciones con autorización por identidad y ámbito, validación, rate limit y respuestas no enumerables.
- CMS: panel nacional y panel comunitario con CRUD seguro, Storage aislado, papelera y auditoría.
- Marca: invariantes institucionales protegidas.
- Migración: conservar las tablas heredadas y los registros actuales hasta validar un plan de transición específico.

### Fase C — Auditoría automatizada
- Pruebas unitarias de generación/verificación/revocación de códigos.
- Pruebas de expiración, reutilización y rate limit.
- Matriz de autorización: anónimo, usuario verificado, pendiente, aprobado, administrador local, administrador nacional.
- Pruebas negativas de acceso cruzado entre comunidades.
- Pruebas de campos obligatorios/opcionales, cambios de formulario y versiones de consentimiento.
- Pruebas CRUD y restauración de publicaciones, tarjetas, imágenes y portadas.
- Pruebas de protección del nombre, bandera y logotipo.
- HTML validation, Playwright, axe, auditoría de dependencias y análisis estático.
- Supabase advisors y revisión de RLS/grants antes de cualquier migración aplicada.

### Fase D — Puerta de despliegue
No desplegar hasta que:
- El CI pase en el último commit de `main`.
- La migración haya sido revisada contra el esquema real y probada en un entorno aislado autorizado.
- Los flujos de correo y Auth estén verificados con dominios/callbacks correctos.
- Las pruebas de aislamiento multi-comunidad pasen.
- No haya secretos en cliente ni permisos excesivos.
- Los enlaces, navegación móvil y portada se hayan probado.
- El propietario autorice explícitamente cada operación productiva y el despliegue.

## 6. Restricciones de publicación

- Desarrollo únicamente en `main`; no crear ramas alternativas.
- No publicar a producción ni generar previews sin autorización expresa.
- No modificar Vercel, SSO, dominios ni facturación durante esta preparación.
- No aplicar migraciones, desplegar Edge Functions, cambiar Auth, permisos o Storage productivos sin autorización expresa y revisión previa.
- No modificar datos ni archivos de la comunidad Tafí del Valle para corregir el portal nacional.
- No afirmar “listo para producción” hasta que las puertas de despliegue estén demostradas.

## 7. Criterio de finalización

El trabajo se considera preparado cuando el código, migraciones versionadas, pruebas y documentación estén completos y auditados en `main`, con resultados reproducibles. Se considera desplegado únicamente después de una autorización separada y de verificar el entorno productivo tras la publicación.


## 8. Avance de implementación — 29 de diciembre de 2026

Se incorporó una primera base de datos versionada y aislada, sin aplicarla a ningún proyecto:

- `supabase/templates/national/001_schema.sql`: esquema nacional para identidad mínima, correo verificado, hash del código individual, directorio técnico de comunidades y auditoría de solo inserción.
- `supabase/templates/community/001_schema.sql`: plantilla de un proyecto por comunidad para vínculo de identidad opaca, formularios versionados, solicitudes y consentimientos locales, roles comunitarios, CMS, medios y auditoría.
- `supabase/contracts/identity-assertion.v1.json`: contrato de aserción ES256, con audiencia comunitaria exacta, propósito limitado, identificador de un solo uso y duración máxima de 120 segundos; excluye correo, DNI, teléfono, domicilio, respuestas y permisos comunitarios.
- `scripts/check-identity-architecture.mjs`: controles estáticos de aislamiento, RLS, denegación directa, auditoría y contrato.
- `package.json`: incorpora la verificación de arquitectura al control estático ejecutado por CI.

Los SQL están bajo `supabase/templates/`, fuera de `supabase/migrations/`, para impedir que el pipeline heredado los aplique por accidente. Las tablas quedan con RLS y sin políticas de acceso directo de clientes; la auditoría se restringe a inserción/lectura del backend.

**Validación observada:** el trabajo estático del workflow GitHub Actions `52563025499` terminó correctamente, incluyendo el nuevo control de arquitectura. El trabajo de navegador/accesibilidad seguía en ejecución al momento de actualizar este documento. No se considera aprobado hasta que el workflow completo termine.

**No implementado todavía:** emisión y verificación real de aserciones, intercambio nacional-comunitario, verificación de correo nacional, alta de solicitudes desde UI, aprobaciones, RBAC operativo, CMS funcional, aprovisionamiento automatizado y pruebas de aislamiento entre dos proyectos reales.

**Dependencia de infraestructura:** el proyecto Supabase actual está identificado como RACAM VECINOS y no debe convertirse sin más en el proyecto nacional. Antes de conectar el portal, debe definirse/provisionarse el proyecto Supabase nacional independiente y resolver el límite/costo de proyectos activos de la organización. No pausar ni eliminar el proyecto `UNO`, no cambiar el plan y no crear proyectos sin autorización específica.

Estos archivos son plantillas de diseño e implementación; no son migraciones aplicadas ni autorizan operaciones productivas.
