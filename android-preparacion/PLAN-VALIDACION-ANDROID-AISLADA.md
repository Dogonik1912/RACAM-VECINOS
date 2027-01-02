# Plan de validación Android aislada — RACAM

Fecha: 2027-01-02  
Rama: `android-play-separado`  
Base: `preparacion-android`

## Regla de alcance

Este trabajo prepara dos contenedores Android independientes para Google Play. Las dos aplicaciones web publicadas se consideran correctas y quedan fuera de alcance.

**Prohibido en esta preparación:**
- editar `index.html`, `racam-argentina/`, `assets/` o cualquier fuente web publicada;
- editar `supabase/`, migraciones, funciones Edge, tablas, RLS, Storage o configuración;
- editar configuración o proyectos de Vercel;
- desplegar, publicar, fusionar ramas o modificar `main`;
- crear recursos pagos, consumir CI facturable o generar claves de firma.

Solo se permiten cambios dentro de `android-preparacion/` en esta rama.

## Separación obligatoria

| Aplicación | Fuente web existente | Paquete Android |
|---|---|---|
| RACAM ARGENTINA | `racam-argentina/` | `android-preparacion/racam-argentina/` |
| RACAM VECINOS — Tafí del Valle CP 4137 | raíz del repositorio | `android-preparacion/racam-4137/` |

Los identificadores de aplicación actuales son provisionales y no deben publicarse hasta que el titular los confirme:
- `ar.racam.argentina`
- `ar.racam.vecinos.cp4137`

No intercambiar carpetas `www/`, configuración, iconos, recursos ni páginas entre aplicaciones.

## Puerta 1 — preparación local del contenido

Para cada aplicación, ejecutar su propio `npm run stage` únicamente en un clon local y comprobar:
- el directorio `www/` contiene solo las páginas y recursos de esa aplicación;
- no hay referencias locales rotas ni recursos de la otra aplicación;
- el manifiesto y los recursos gráficos se leen correctamente;
- no se han modificado archivos fuente web.

La ejecución de staging copia archivos dentro de la carpeta Android; no debe escribir fuera de ella.

## Puerta 2 — proyecto Android

Cuando exista un Android SDK gratuito/local disponible:
- crear el proyecto nativo dentro de la carpeta de cada aplicación;
- usar una instalación de Capacitor independiente para cada app;
- revisar el manifiesto fusionado y el origen efectivo del WebView;
- no añadir permisos por comodidad;
- no generar claves de firma ni subirlas al repositorio.

RACAM ARGENTINA: no solicitar permisos de ubicación ni cámara.

RACAM 4137: solicitar ubicación precisa solo en primer plano y únicamente al iniciar ALERTA GPS. No solicitar ubicación en segundo plano. Cámara/galería solo si la función existente lo requiere y tras comprobar el flujo real.

## Puerta 3 — conectividad y CORS

No cambiar CORS ni ninguna función de Supabase para hacer pasar una prueba Android.

Primero identificar el origen efectivo que presenta el WebView y probar las solicitudes desde el APK de prueba. Si una llamada falla por CORS:
1. registrar endpoint, método, origen y respuesta sin incluir tokens ni datos personales;
2. detener esa prueba;
3. informar el bloqueo y solicitar autorización separada antes de cualquier cambio de backend.

No usar `Access-Control-Allow-Origin: *`, no desactivar validaciones y no introducir credenciales privilegiadas en el cliente.

## Puerta 4 — privacidad y permisos

La envoltura Android no debe alterar los datos que las aplicaciones web ya procesan. Verificar con datos sintéticos:
- qué datos personales salen del dispositivo y a qué servicios;
- que no se transmitan credenciales en logs;
- que los permisos coincidan con las funciones utilizadas;
- que las fotografías no se dupliquen en almacenamiento público;
- que el mapa público no revele identidad del denunciante.

Si se detecta un defecto en la aplicación web o el backend, documentarlo como bloqueo. No corregirlo desde esta rama Android.

RACAM Argentina y RACAM VECINOS requieren revisiones legales independientes. RACAM VECINOS todavía no tiene responsable designado; no atribuirle el responsable de RACAM Argentina.

## Puerta 5 — pruebas funcionales

### RACAM ARGENTINA
- abre en su propia portada nacional;
- enlaces y navegación permanecen dentro de la aplicación;
- panel y contenido institucional se muestran correctamente;
- no pide ubicación ni cámara;
- botón Compartir y opción Instalar, si aplica, tienen comportamiento coherente en Android;
- retorno del sistema Android no crea bucles.

### RACAM VECINOS — CP 4137
- abre en la portada comunitaria de Tafí del Valle;
- el mapa y la guía de servicios cargan correctamente;
- ALERTA GPS se muestra con su identidad roja y parpadeo insistente;
- ubicación se solicita solo al iniciar el reporte y en primer plano;
- probar envío confirmado, error y reintento con entorno/datos de prueba autorizados;
- no se muestra información personal del denunciante en el mapa público.

## Estado inicial y criterio de aprobación

| Hito | RACAM Argentina | RACAM 4137 |
|---|---|---|
| Configuración Capacitor declarada | Preparada | Preparada |
| Staging ejecutado y verificado | Pendiente | Pendiente |
| Android SDK disponible | Pendiente | Pendiente |
| Proyecto nativo generado | Pendiente | Pendiente |
| Manifiesto y permisos revisados | Pendiente | Pendiente |
| Pruebas en dispositivo | Pendiente | Pendiente |
| APK/AAB de prueba | Pendiente | Pendiente |
| Firma de publicación | No iniciada | No iniciada |

No declarar una puerta aprobada sin evidencia de ejecución. No crear APK/AAB, firmar ni publicar sin autorización explícita.

## Política de costo cero

Usar herramientas locales y gratuitas ya disponibles. Antes de instalar, descargar o ejecutar cualquier herramienta, comprobar que no active servicios pagos, pruebas comerciales, CI facturable ni consumo sujeto a cargos. Ante duda, detenerse y pedir autorización.

## Condición de integridad

Antes de cada commit, verificar que todos los archivos añadidos o modificados estén bajo `android-preparacion/`. Si aparece cualquier ruta fuera de esa carpeta, cancelar el cambio.
