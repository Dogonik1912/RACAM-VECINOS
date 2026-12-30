# RACAM Argentina — Inventario de infraestructura y bloqueos de ALERTA GPS

Fecha de verificación: 30 de diciembre de 2026  
Repositorio documental: `Dogonik1912/RACAM-VECINOS`  
Rama: `main`  
Método: inspección de solo lectura mediante conectores Supabase y Vercel.

## 1. Resultado ejecutivo

**Ya existe infraestructura nacional independiente. No hace falta crear otro proyecto Supabase para continuar el diseño.**

Se identificó un proyecto Supabase llamado `RACAM ARGENTINA`, separado del proyecto comunitario `RACAM VECINOS`. Ambos aparecen activos y saludables en la organización `UNO`, cuyo plan informado es Free. La aplicación Vercel `racam-argentina` también existe, tiene el dominio de producción `racam-argentina.vercel.app) verificado y registra un último despliegue de producción en estado READY.

La infraestructura nacional ya contiene directorio, administración y CMS. Sin embargo, **no se encontraron tablas ni funciones específicas de ALERTA GPS**. Por lo tanto, la infraestructura es una base existente para continuar, no una implementación del sistema de alertas.

No se creó ningún proyecto, no se modificó configuración, no se leyeron secretos y no se desplegó nada.

## 2. Supabase: proyectos y organización

La organización `UNO` informa plan Free. En la lista de proyectos se encontraron:

| Proyecto | Estado observado | Región |
|---|---|---|
| RACAM ARGENTINA | ACTIVE_HEALTHY | sa-east-1 |
| RACAM VECINOS | ACTIVE_HEALTHY | sa-east-1 |

El proyecto nacional está separado del comunitario. Debe mantenerse esa separación. No se debe mover ALERTA GPS al proyecto RACAM VECINOS ni crear un tercer proyecto sin revisar antes el cupo y la autorización de costos.

El plan Free y los dos proyectos existentes hacen necesario verificar los límites vigentes antes de agregar recursos o servicios facturables. La inspección no modificó plan ni facturación.

## 3. Inventario del proyecto RACAM ARGENTINA

### Esquema nacional existente

Se encontraron tablas en el esquema `racam_national` para:
- identidades y códigos de acceso;
- comunidades;
- administradores y auditoría;
- localidades y códigos postales;
- publicaciones y campos dinámicos;
- secciones y tarjetas de contenido;
- recursos multimedia.

Conteos observados:
- 2 comunidades;
- 22.784 localidades;
- 23.240 códigos postales;
- tablas de contenido y multimedia sin registros al momento de la consulta.

Los conteos son una fotografía del momento de inspección, no una garantía de integridad territorial ni de actualización.

### Migraciones

Se encontraron siete migraciones aplicadas relacionadas con:
- esquema nacional inicial;
- gestión de contenidos;
- vistas/API del CMS;
- selección atómica de portada;
- aislamiento de datos del directorio;
- API de lectura del directorio;
- gestión de supervisores nacionales.

### Edge Functions

Se encontraron dos funciones activas:
- `national-directory`, versión 4;
- `national-cms`, versión 5.

La primera expone la lectura del directorio nacional mediante una operación de servidor. La segunda implementa administración de contenidos y verifica sesión/rol nacional dentro de la función. Ambas figuran con `verify_jwt=false`; por eso, antes de agregar endpoints sensibles debe revisarse cuidadosamente la autenticación propia, autorización por acción, CORS y pruebas negativas. No se debe copiar ese ajuste sin analizar el flujo concreto.

### ALERTA GPS aún no implementada

En el inventario actual no aparecen:
- tablas de incidentes ALERTA GPS;
- asignaciones y versiones de destino;
- eventos de entrega/acuse;
- bandeja nacional de revisión;
- proyección pública de alertas;
- auditoría específica de acceso a datos de alertas;
- funciones Edge del flujo ALERTA GPS.

Los contratos y documentos técnicos que ya están en GitHub siguen siendo especificaciones; no existen todavía como servicios desplegados.

## 4. RLS y advertencias de seguridad

La inspección de políticas del esquema `racam_national` devolvió cero políticas explícitas. El asesor de seguridad identificó 12 tablas con RLS habilitado y sin políticas.

Esto **no significa que las tablas estén abiertas**: con RLS habilitado y sin políticas, el acceso ordinario queda denegado. Es una postura restrictiva que debe preservarse mientras se diseña el modelo. Las funciones que usan credenciales privilegiadas deben comprobar identidad, rol y alcance en el servidor, ya que esas credenciales pueden eludir RLS.

El asesor también informó que la protección de contraseñas filtradas está deshabilitada. Debe evaluarse y habilitarse mediante una operación separada y autorizada, después de comprobar compatibilidad y efectos sobre el acceso de usuarios. No se cambió esa configuración.

Referencias de revisión:
- RLS habilitado sin políticas: https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy
- Protección contra contraseñas filtradas: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection

## 5. Almacenamiento

Se encontró un único bucket institucional llamado `racam-national-media`:
- público;
- límite de 10 MiB por archivo;
- tipos permitidos: JPEG, PNG y WebP.

El CMS nacional lo utiliza para recursos institucionales. Por ser público, **no debe reutilizarse para fotografías privadas de ALERTA GPS ni para originales que contengan metadatos o información sensible**.

El diseño de alertas requiere almacenamiento privado separado, originales bajo custodia del origen y derivados públicos sanitizados. La creación del bucket correspondiente queda pendiente de aprobación e implementación en la fase de adjuntos.

## 6. Vercel: aplicación nacional

Se encontró el proyecto `racam-argentina` en el equipo Vercel Hobby, vinculado al repositorio GitHub `Dogonik1912/RACAM-VECINOS`. También existe el proyecto separado `racam-vecinos`, vinculado al mismo repositorio.

Para `racam-argentina`:
- dominio `racam-argentina.vercel.app` verificado;
- último despliegue de producción consultado en estado `READY`;
- rama informada en el despliegue: `main`;
- commit del despliegue: `379a2b40a19db8f6dfd85597414ad8675d1f392f`.

El despliegue READY y el dominio verificado confirman que hay una aplicación Vercel nacional creada; no prueban por sí solos que todas las funciones de usuario estén correctas ni que el último código del repositorio esté desplegado. Los commits documentales posteriores no requieren ni justifican un despliegue de aplicación.

La consulta de variables del proyecto Vercel no devolvió variables visibles. No se inspeccionaron valores secretos ni se debe inferir de ese resultado que las funciones Supabase carezcan de sus propios secretos.

## 7. Puertas de aprobación: estado actualizado

- **G0 — Alcance:** documentado. RACAM Argentina es el alcance nacional; Tafí del Valle queda fuera de cambios por defecto.
- **G1 — Infraestructura nacional:** proyecto Supabase nacional identificado y saludable; proyecto Vercel nacional y dominio verificado identificados. Pendiente confirmar cupo/recursos, backups/restauración, titularidad operativa, configuración de entornos y correspondencia exacta entre código desplegado y rama.
- **G2 — Privacidad/legal/retención:** pendiente.
- **G3 — Territorio:** pendiente. La presencia de 22.784 localidades no demuestra que las coberturas de comunidades estén verificadas.
- **G4 — Seguridad/arquitectura:** pendiente. Deben resolverse advertencias, revisar funciones existentes y aprobar el modelo ALERTA GPS.
- **G5 — Release:** pendiente; no hay implementación de ALERTA GPS para liberar.

## 8. Próximos pasos recomendados

1. Confirmar backups, restauración y límites del plan Free, sin crear recursos.
2. Comparar el commit de producción Vercel con el estado actual de los archivos de aplicación en `main`; no desplegar solo por documentación.
3. Revisar políticas, funciones y permisos existentes del backend nacional antes de ampliar su superficie.
4. Preparar la migración de ALERTA GPS exclusivamente para el proyecto nacional, primero en entorno de prueba o rama aislada aprobada.
5. Diseñar un bucket privado separado y su flujo de sanitización, sujeto a política de retención.
6. Resolver G2 y G3 antes de transferir datos reales o habilitar asignación automática.
7. Ejecutar pruebas de seguridad y privacidad antes de cualquier piloto.

## 9. Registro de alcance de esta inspección

Operaciones realizadas: listar organizaciones/proyectos, leer metadatos, inventariar tablas, migraciones y funciones, recuperar código de funciones, consultar dominios/despliegues, leer políticas y ejecutar consultas SQL de solo lectura y asesores de seguridad.

Operaciones no realizadas:
- no se crearon ni modificaron proyectos;
- no se ejecutaron migraciones ni DDL;
- no se escribieron filas;
- no se cambiaron políticas RLS;
- no se cambiaron contraseñas ni ajustes de Auth;
- no se modificaron buckets ni archivos;
- no se leyeron valores secretos;
- no se desplegaron funciones ni aplicaciones;
- no se modificó RACAM VECINOS / Tafí del Valle.

## 10. Documentos relacionados

- `docs/PLAN_IMPLEMENTACION_ALERTA_GPS_POR_FASES.md`
- `docs/ESPECIFICACION_ALERTA_GPS_Y_DERIVACION_NACIONAL.md`
- `docs/DISENO_PANEL_NACIONAL_ALERTA_GPS.md`
- `docs/MODELO_DATOS_Y_PERMISOS_ALERTA_GPS.md`
- `docs/PROPUESTA_ESQUEMA_SQL_Y_MIGRACIONES_ALERTA_GPS.md`
- `docs/ARQUITECTURA_EDGE_Y_PROTOCOLO_ALERTA_GPS.md`
- `docs/DECISIONES_RETENCION_Y_ADJUNTOS_ALERTA_GPS.md`


## 11. Revisión estática de funciones nacionales

La revisión de código de `national-directory` y `national-cms`, junto con los avisos del Security Advisor, quedó documentada en:

- `docs/REVISION_PREVIA_BACKEND_NACIONAL_ALERTA_GPS.md`

Puntos principales: verificar que el RPC público solo devuelva datos públicos; no interpretar CORS como autorización; revisar todos los roles del CMS porque usa credenciales privilegiadas; validar archivos por contenido real y eliminar EXIF antes de publicación; no reutilizar el bucket público para adjuntos privados; evaluar la protección de contraseñas filtradas. La revisión fue estática y no modificó funciones ni configuración.


## 11. Revisión de diferencias de producción y seguridad

La comparación posterior encontró que el último despliegue Vercel de RACAM Argentina usa el commit `379a2b40a19db8f6dfd85597414ad8675d1f392f`, mientras que `main` está 47 commits por delante. Entre las diferencias existen cambios de aplicación en `index.html` y en cuatro funciones comunitarias. No se deben desplegar en bloque sin revisar porque algunos afectan el flujo de acceso y registro de Tafí y el tratamiento de solicitudes sin encabezado Origin.

El análisis de diferencias, riesgos CORS/autenticación, estado de checks y limitaciones de verificación de backups se encuentra en:

- `docs/REVISION_PREVIA_BACKEND_NACIONAL_ALERTA_GPS.md`

No se pudo confirmar mediante las consultas disponibles la existencia y restaurabilidad de backups. Tampoco hay ramas de desarrollo Supabase registradas en el proyecto nacional. La puerta G1 continúa parcialmente abierta.
