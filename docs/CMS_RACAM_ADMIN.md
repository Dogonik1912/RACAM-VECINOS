# RACAM CMS: separación nacional y comunitaria

## Alcance

El CMS se implementa en dos capas independientes:

- **RACAM ARGENTINA:** contenido institucional nacional, publicaciones, secciones, tarjetas, campos dinámicos y medios propios del portal.
- **Cada comunidad:** los mismos recursos de edición, pero almacenados y administrados exclusivamente en el proyecto Supabase de esa comunidad.

El portal nacional administra el directorio y el contenido nacional. No administra el contenido interno de una comunidad ni comparte sus tablas.

## Recursos del CMS

Cada instancia dispone de:

- Publicaciones con estados borrador, publicado, archivado y eliminado.
- Secciones ordenables.
- Tarjetas ordenables con descripción, enlace e imagen.
- Campos dinámicos tipados vinculados a una publicación o tarjeta.
- Biblioteca de imágenes JPEG, PNG y WebP, con límite de 10 MB.
- Un único recurso marcado como portada.
- Registro de auditoría de solo inserción.

## Identidad institucional protegida

El CMS no ofrece campos editables para cambiar el título institucional fijo, la bandera vertical ni el logotipo institucional. Esos elementos quedan fuera del modelo de contenido. La implementación de la API y la interfaz debe mantener esta restricción; no se debe permitir que un editor de contenido los reemplace.

## Seguridad y API

- Las tablas mantienen RLS habilitado y revocan el acceso directo de `anon` y `authenticated`.
- El navegador no recibe claves de servicio.
- Las vistas `public.racam_national_*` y `public.racam_community_*` son puentes PostgREST para uso exclusivo de Edge Functions con `service_role`.
- Las vistas usan `security_invoker`; sus permisos no se conceden a usuarios públicos ni autenticados.
- La API debe verificar el token Auth y el rol activo antes de cualquier operación.
- Las imágenes se escriben desde el servidor en el bucket de la instancia; el bucket es público solo para lectura de recursos publicados.
- Cada operación de escritura debe registrar actor, acción, tipo de recurso, identificador y resultado en el registro de auditoría.

## Orden de aplicación

### Proyecto nacional RACAM ARGENTINA

1. `supabase/templates/national/001_schema.sql`
2. `supabase/templates/national/002_content_management.sql`
3. `supabase/templates/national/003_cms_api_views.sql`
4. `supabase/templates/national/004_atomic_cover_selection.sql`

### Proyecto independiente de cada comunidad

1. `supabase/templates/community/001_schema.sql`
2. `supabase/templates/community/002_content_management.sql`
3. `supabase/templates/community/003_cms_api_views.sql`
4. `supabase/templates/community/004_atomic_cover_selection.sql`

No aplicar estas plantillas comunitarias sobre el proyecto histórico compartido de RACAM VECINOS.

## Estado de implementación

- El esquema nacional inicial y las extensiones CMS 002, 003 y 004 ya están aplicadas al proyecto Supabase aislado RACAM ARGENTINA.
- Las tres plantillas comunitarias están preparadas para nuevos proyectos comunitarios; no se aplican automáticamente a bases históricas.
- La tabla de administradores nacionales se crea vacía. Antes de habilitar el panel se debe identificar y autorizar la cuenta administradora correcta.
- Quedan pendientes la Edge Function de CMS, la interfaz de administración, el alta del primer administrador nacional y las pruebas de autorización por rol.
- El directorio nacional todavía consume el backend histórico de RACAM VECINOS; su migración a la base nacional requiere una transferencia y reconciliación de datos controlada, separada del CMS.

## Publicación

Los proyectos Vercel RACAM ARGENTINA y RACAM VECINOS tienen configurada la omisión de builds Git para la rama `main`. Esto permite continuar el desarrollo en `main` sin que cada commit publique automáticamente cambios. La publicación deberá reactivarse únicamente cuando se autorice expresamente.
