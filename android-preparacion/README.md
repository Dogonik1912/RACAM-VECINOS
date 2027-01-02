# Preparación Android RACAM

Esta carpeta prepara la conversión de las dos aplicaciones web existentes. No reemplaza ni modifica sus fuentes web ni sus proyectos Vercel.

## Aplicaciones independientes

- `racam-argentina/`: fuente web nacional en `../../racam-argentina/`.
- `racam-4137/`: fuente web de Tafí del Valle en la raíz del repositorio (`../../`).

Cada aplicación tendrá su propio proyecto Capacitor, su propio `applicationId`, su propio directorio `www`, su propio proyecto Android generado y sus propios artefactos AAB/APK. No compartirán almacenamiento local, identificador de aplicación ni configuración nativa.

## Identidad

- Nombre visible nacional: **RACAM ARGENTINA**.
- Nombre visible comunitario: **RACAM 4137**.
- Se conserva el mismo arte institucional RACAM aprobado. No redibujar ni sustituir el logo.
- Los nombres cortos de los manifiestos web deben diferenciarse antes de una futura publicación, sin desplegar esos cambios sobre las webs actuales.

## Identificadores propuestos, todavía no reservados

- Nacional: `ar.racam.argentina`.
- Tafí: `ar.racam.vecinos.cp4137`.

Son propuestas técnicas de trabajo, no identificadores definitivos ni garantía de disponibilidad. Deben confirmarse antes de generar/publicar el primer paquete.

## Reglas de seguridad y publicación

- No incluir claves de servicio Supabase, secretos, datos de residentes ni credenciales en los paquetes.
- Las sesiones deben seguir autenticándose contra los servicios actuales; no incorporar bases de datos locales con información vecinal.
- Revisar permisos Android de ubicación, cámara y selección de fotografías para RACAM 4137.
- Probar inicio/cierre/restauración de sesión, enlaces externos, compartir, botón Atrás, estado sin conexión y errores de recepción GPS.
- Completar y aprobar privacidad, conservación, eliminación de datos y datos del responsable antes de la ficha de Google Play.
- No publicar ni desplegar automáticamente desde esta rama.
- No realizar operaciones pagas. La inscripción de Google Play queda fuera de esta preparación.

## Estado

Esta rama contiene únicamente documentación de preparación. Todavía no se instalaron dependencias, no se generó código Android, APK ni AAB y no se ejecutaron builds.
