# RACAM 4137 — preparación Android

- Fuente web: aplicación comunitaria situada en la raíz del repositorio.
- Nombre visible: **RACAM 4137**.
- Identificador Android provisional: `ar.racam.vecinos.cp4137` (pendiente de confirmación).
- Directorio web aislado: `www/`.
- Configuración Capacitor: `capacitor.config.json`.
- Script reproducible: `npm run stage`.
- Proyecto nativo previsto: `android/`, todavía no generado.

## Recursos empaquetados

El script copia la portada de Tafí, administración, mapa GPS, guía, información legal, manifiesto y recursos institucionales. No copia el portal nacional ni sus páginas administrativas.

## Comandos

```sh
npm install
npm run stage
npm run android:add
npm run cap:sync
```

Primero revisar que el staging finalice sin errores. Los comandos Capacitor no se han ejecutado aún.

## Permisos mínimos

Solicitar ubicación aproximada y precisa en primer plano únicamente cuando el usuario inicia un reporte ALERTA GPS. No pedir ubicación en segundo plano. Probar captura con cámara y selector del sistema; no agregar acceso amplio a fotos/archivos. El permiso CAMERA solo se justificará si el proyecto nativo final accede directamente al hardware, no por el mero atributo HTML `capture`.

## Capacidades y pruebas obligatorias

- Inicio, restauración y cierre de sesión; reportes solo para usuarios registrados y aprobados.
- Solicitud de permiso de ubicación en contexto y comprobación de ubicación precisa.
- Captura con cámara y selección de imágenes; validar formatos y límites actuales.
- Confirmación inequívoca del envío del reporte y tratamiento del error temporal de recepción.
- No exponer correo, identidad ni fotografías privadas en mapas o pantallas públicas.
- Botón Atrás, enlaces institucionales y acceso al Directorio Nacional.
- La única comunidad activa en el sistema GPS continúa siendo Tafí del Valle, CP 4137.

La app empaquetada no debe contener secretos ni datos vecinales precargados. No modificar la web publicada de Tafí como parte de esta preparación.
