# Inventario de fuentes web para Android

Auditoría de la rama `preparacion-android`. Este documento no modifica las aplicaciones web ni sus despliegues.

## RACAM ARGENTINA

Fuente: `racam-argentina/`.

La entrada `index.html` es estática y contiene el código de interfaz en línea. Para que funcionen los enlaces internos detectados, el paquete debe conservar en la raíz de `www/`:

- `index.html`
- `admin.html`
- `alerta-gps.html`
- `manifest.webmanifest`
- `assets/bandera-argentina.svg`
- `assets/racam-app-icon.svg`
- `assets/racam-logo.jpg`

La página administrativa usa la biblioteca Supabase JS desde CDN. La página ALERTA GPS usa Leaflet desde CDN. Por lo tanto, estas funciones necesitan conectividad y no son plenamente autónomas sin internet. No se debe cambiar silenciosamente a una URL remota como `server.url`: el paquete debe abrir su copia local.

## RACAM 4137

Fuente: aplicación comunitaria en la raíz del repositorio.

Lista de páginas y recursos locales detectados en los enlaces de la entrada:

- `index.html`
- `admin.html`
- `alerta-gps-mapa.html`
- `guia-servicios.html`
- `legal.html`
- `manifest.webmanifest`
- `assets/bandera-argentina.svg`
- `assets/racam-app-icon.svg`
- `assets/racam-cover-original.png`
- `assets/racam-logo.jpg`
- `assets/racam-logo.png`

La página principal y la administrativa cargan Supabase JS desde CDN. El mapa carga Leaflet desde CDN. La ubicación GPS se solicita mediante la API de geolocalización del navegador; la cámara se abre mediante un selector de archivo con captura `environment`, y las imágenes de galería se seleccionan mediante un input de archivos. No se detectó uso de `getUserMedia` en la inspección inicial.

## Reglas para el empaquetado

1. Mantener dos carpetas `www/` independientes y reproducibles; nunca copiar la raíz completa dentro del portal nacional.
2. Mantener rutas absolutas locales (`/assets/...`, `/admin.html`, etc.) válidas desde la raíz del WebView.
3. No incluir documentación interna, scripts de pruebas, repositorios Supabase, datos de residentes, archivos de entorno, claves de servicio ni credenciales.
4. Las claves públicas anon que ya forman parte del frontend no son claves de servicio; aun así, verificar las políticas RLS y que no concedan acceso a datos privados. Nunca empaquetar una service-role key.
5. Mantener el mismo arte RACAM aprobado en ambas apps, sin redibujarlo ni sustituirlo.
6. No modificar los manifiestos ni las fuentes web publicadas como parte de esta etapa.
7. Antes de generar el proyecto nativo, comprobar automáticamente que cada ruta local referenciada exista en su respectivo `www/`.

## Estado y limitaciones de la auditoría

Se inspeccionaron las entradas HTML y las páginas locales directamente referenciadas. Las dependencias externas identificadas son Supabase JS y Leaflet. Aún falta una pasada recursiva por CSS/HTML/JS embebido para verificar todas las rutas de recursos y endpoints, y ejecutar las pruebas funcionales en un dispositivo Android.

La documentación oficial de Capacitor exige un `package.json`, un directorio web separado (por ejemplo `www/`) y un `index.html` en la raíz de ese directorio. La configuración debe declarar ese `webDir` y cada app debe tener un identificador propio. Referencia: https://capacitorjs.com/docs/getting-started

No se han instalado dependencias, generado proyectos nativos ni producido APK/AAB. No se ha ejecutado ningún despliegue ni operación paga.
