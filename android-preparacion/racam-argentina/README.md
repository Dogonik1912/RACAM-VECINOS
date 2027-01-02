# RACAM ARGENTINA — preparación Android

- Fuente web: `racam-argentina/` en la raíz del repositorio.
- Nombre visible: **RACAM ARGENTINA**.
- Identificador Android provisional: `ar.racam.argentina` (pendiente de confirmación).
- Directorio web aislado: `www/`.
- Configuración Capacitor: `capacitor.config.json`.
- Script reproducible: `npm run stage`.
- Proyecto nativo previsto: `android/`, todavía no generado.

## Recursos empaquetados

El script copia únicamente la entrada nacional, su página administrativa, la página nacional ALERTA GPS, manifiesto y recursos institucionales necesarios. No copia la portada, formularios, mapa comunitario ni archivos de Tafí.

## Comandos

```sh
npm install
npm run stage
npm run android:add
npm run cap:sync
```

Primero revisar que el staging finalice sin errores. Los comandos Capacitor no se han ejecutado aún.

## Permisos mínimos

RACAM ARGENTINA no necesita ubicación ni cámara para sus funciones inventariadas. No agregar permisos de ubicación, cámara, micrófono, fotos ni almacenamiento amplio. Mantener únicamente los permisos imprescindibles para conectividad y funcionamiento de Capacitor; verificar el manifiesto fusionado al compilar.

## Capacidades a verificar

- Carga del Directorio Nacional desde el recurso web empaquetado.
- Conectividad y errores de la función nacional de directorio.
- Inicio, restauración y cierre de sesión del panel nacional.
- Enlaces al portal institucional, referencias externas y apertura segura de enlaces.
- Compartir enlace y comportamiento de actualización.
- Botón Atrás y retorno a la pantalla principal.

No copiar secretos ni datos personales al paquete. No se configura una URL remota como origen de la app.
