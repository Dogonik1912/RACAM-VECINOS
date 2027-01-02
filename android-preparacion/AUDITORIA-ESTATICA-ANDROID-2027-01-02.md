# Auditoría estática previa al staging Android

Fecha: 2027-01-02
Rama: `android-play-separado`
Alcance: lectura de archivos del repositorio; no se ejecutó staging ni se modificó ninguna fuente web.

## Resultado por aplicación

### RACAM ARGENTINA
- Fuente revisada: `racam-argentina/index.html`, `admin.html`, `alerta-gps.html` y `manifest.webmanifest`.
- El staging declara 7 archivos: 3 páginas HTML, manifiesto y 3 recursos institucionales.
- Referencias locales visibles en las páginas: manifiesto, icono SVG, logotipo JPG, bandera SVG, portada nacional y acceso a las páginas administrativas/GPS.
- Dependencias externas detectadas: Supabase JS desde jsDelivr; Leaflet CSS/JS desde unpkg; enlaces institucionales externos.
- El manifiesto y los archivos de imagen deben validarse físicamente durante el staging.
- Pendiente: verificar navegación externa dentro de WebView, iconos Android PNG/adaptativos, permisos fusionados y funcionamiento real de las páginas.

### RACAM VECINOS — Tafí del Valle CP 4137
- Fuente revisada: `index.html`, `admin.html`, `alerta-gps-mapa.html`, `guia-servicios.html`, `legal.html` y `manifest.webmanifest`.
- El staging declara 11 archivos: 5 páginas HTML, manifiesto y 5 recursos institucionales.
- Referencias locales visibles: manifiesto, icono SVG, logotipo JPG/PNG, bandera SVG, portada comunitaria y páginas locales de administración, mapa, guía y legal.
- Dependencias externas detectadas: Supabase JS desde jsDelivr; Leaflet CSS/JS desde unpkg; enlaces a servicios externos, mapas y teléfonos.
- El manifiesto y los archivos de imagen deben validarse físicamente durante el staging.
- Pendiente: verificar navegación externa dentro de WebView, iconos Android PNG/adaptativos, permisos fusionados y funcionamiento real de ALERTA GPS y mapa.

## Observaciones sobre los scripts de staging
- Ambos scripts limpian y reconstruyen únicamente su propio directorio `www/` dentro de `android-preparacion/`.
- Ambos verifican referencias HTML locales y los iconos declarados en el manifiesto.
- La comprobación estática del script no demuestra que el staging funcione: debe ejecutarse localmente en un clon y revisar el resultado real.
- La extracción de referencias es deliberadamente simple; no detecta todas las referencias creadas dinámicamente por JavaScript ni garantiza la disponibilidad de recursos remotos.
- Las referencias absolutas con barra inicial se resuelven desde la raíz del paquete, como se espera para las rutas observadas en estas páginas.

## Bloqueos y próximos controles
1. Ejecutar cada staging de forma independiente en entorno local y verificar que no falte ningún archivo.
2. Preparar recursos PNG de launcher y adaptive icon por separado para cada app, preservando el arte institucional original.
3. Generar los proyectos nativos separados cuando Android SDK gratuito/local esté disponible.
4. Revisar el manifiesto fusionado: RACAM ARGENTINA sin permisos de ubicación/cámara; RACAM 4137 solo ubicación en primer plano cuando se inicia ALERTA GPS.
5. Probar las dependencias CDN y las llamadas de red dentro de WebView. Si aparece un bloqueo CORS, documentarlo y detenerse; no tocar Supabase.
6. Probar ambas apps por separado en dispositivo Android.

## Estado de esta auditoría
- Solo lectura de fuentes web y configuración Android.
- Staging ejecutado: no.
- Android SDK/ADB disponible: no verificado/disponible en el entorno de trabajo actual.
- APK/AAB generado: no.
- Cambios en fuentes web, Supabase, Vercel o `main`: ninguno.
- Despliegues, publicaciones, CI o recursos pagos: ninguno.

Esta auditoría no certifica compatibilidad Android ni sustituye las pruebas en dispositivo. Las dos aplicaciones web publicadas permanecen fuera de alcance y no deben modificarse durante esta preparación.
