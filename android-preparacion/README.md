# Preparación Android RACAM

Esta carpeta prepara la conversión de las dos aplicaciones web existentes. No reemplaza ni modifica sus fuentes web ni sus proyectos Vercel.

## Aplicaciones independientes

- `racam-argentina/`: aplicación Android nacional.
- `racam-4137/`: aplicación Android comunitaria Tafí del Valle.

Cada aplicación tiene su propio `package.json`, configuración Capacitor, identificador de aplicación, directorio web `www/` y proyecto Android nativo independiente. Nunca comparten el directorio web ni el almacenamiento local de la app.

## Identidad

- Nombre visible nacional: **RACAM ARGENTINA**.
- Nombre visible comunitario: **RACAM 4137**.
- Se conserva el mismo arte institucional RACAM aprobado. No redibujar ni sustituir el logo.
- Los manifiestos web originales no se modifican en esta preparación.

## Identificadores propuestos, todavía no confirmados

- Nacional: `ar.racam.argentina`.
- Tafí: `ar.racam.vecinos.cp4137`.

Son valores técnicos provisionales configurados en los proyectos de preparación. Deben confirmarse antes de publicar; no hay apps registradas en Google Play.

## Empaquetado reproducible

Desde cada carpeta de aplicación:

```sh
npm install
npm run stage
```

El script `stage` copia una lista permitida de páginas y recursos desde la fuente web correspondiente hacia su propio `www/`, y comprueba que las referencias locales HTML encontradas existan dentro de ese paquete. Si falta un archivo o una ruta, falla en lugar de generar un paquete incompleto.

Una vez revisado el staging y con Android SDK/JDK configurados:

```sh
npm run android:add
npm run cap:sync
```

Los comandos anteriores crean y sincronizan el proyecto Android de esa app; todavía no se ejecutaron desde esta rama.

## Versiones y configuración

Los tres paquetes Capacitor (core, Android y CLI) están declarados en la misma línea mayor 9.x. La configuración usa un `webDir` local (`www`) y no define `server.url`, para evitar que la app instalada cargue accidentalmente la web de producción en lugar de sus archivos empaquetados.

## Reglas de seguridad y publicación

- No incluir claves de servicio Supabase, secretos, datos de residentes ni credenciales en los paquetes.
- Las sesiones deben seguir autenticándose contra los servicios actuales; no incorporar bases de datos locales con información vecinal.
- Revisar permisos Android de ubicación, cámara y selección de fotografías para RACAM 4137.
- Probar inicio/cierre/restauración de sesión, enlaces externos, compartir, botón Atrás, estado sin conexión y errores de recepción GPS.
- Completar y aprobar privacidad, conservación, eliminación de datos y datos del responsable antes de la ficha de Google Play.
- No publicar ni desplegar automáticamente desde esta rama.
- No realizar operaciones pagas. La inscripción de Google Play queda fuera de esta preparación.

## Permisos y validación

Consultar [PERMISOS-Y-PRUEBAS.md](./PERMISOS-Y-PRUEBAS.md) para la matriz de permisos mínimos y pruebas obligatorias por aplicación. No se agregan permisos de ubicación o cámara a RACAM ARGENTINA; RACAM 4137 solicita ubicación solo durante un reporte y usa el selector de imágenes.

## Estado

Se agregaron configuraciones, manifiestos de dependencias y scripts de staging. Aún no se instalaron dependencias, no se generaron los directorios `www/`, no se generó código Android, APK ni AAB y no se ejecutaron builds.
