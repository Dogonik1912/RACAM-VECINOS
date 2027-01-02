# Permisos y matriz de pruebas Android

Este documento fija el criterio de revisión para los dos paquetes. No concede permisos por anticipado ni modifica las páginas web publicadas.

## Reglas comunes

- Mantener cada aplicación con su propio identificador, almacenamiento, proyecto nativo y paquete web.
- Conservar el contenido web empaquetado localmente; no configurar `server.url` para cargar la producción.
- Solicitar permisos solo cuando la persona inicia una función que los necesita, explicar para qué se usan y permitir continuar cuando sean opcionales.
- No solicitar contactos, micrófono, SMS, llamadas, ubicación en segundo plano ni acceso amplio a archivos: no surgen de las funciones web inventariadas.
- No incorporar claves de servicio, credenciales, datos vecinales ni archivos de configuración secretos.
- La conexión a Internet es necesaria para Supabase y los recursos cartográficos externos. Verificar errores de red sin mostrar éxito falso.

## RACAM ARGENTINA

Funciones inventariadas: directorio nacional, panel administrativo, mapa nacional de incidencias, autenticación y enlaces externos.

- Permiso funcional especial: ninguno identificado para ubicación o cámara.
- Mantener el permiso de Internet que requiere la aplicación.
- El mapa nacional muestra incidencias recibidas; no debe pedir ubicación al visitante para visualizarlo.
- No agregar permisos de ubicación, cámara, fotos ni almacenamiento por mera conveniencia.

## RACAM 4137

Funciones inventariadas: autenticación, reportes ALERTA GPS con geolocalización, captura mediante selector de archivos/cámara y mapa de incidencias.

- Ubicación: solicitar ubicación aproximada y precisa en primer plano únicamente al iniciar el reporte que la necesita. La precisión es necesaria para ubicar el incidente; si se deniega, explicar que no puede obtenerse la posición y ofrecer reintento, sin fabricar coordenadas.
- No solicitar ubicación en segundo plano.
- Cámara/fotografías: el formulario usa selector de archivos con captura de cámara y permite hasta tres imágenes JPEG, PNG o WebP de hasta 2 MB cada una. Probar tanto captura como selección de imágenes.
- No agregar automáticamente permisos amplios de lectura de medios. Preferir el selector del sistema. Evaluar el permiso CAMERA solo si la implementación nativa final accede directamente al hardware de cámara; el atributo HTML `capture` por sí solo no justifica conceder permisos amplios.
- No declarar un reporte enviado hasta recibir confirmación del servidor. Ante error temporal, conservar el estado de error y permitir reintentar de forma segura.

## Matriz de pruebas antes de generar una versión distribuible

| Área | RACAM ARGENTINA | RACAM 4137 |
|---|---|---|
| Instalación limpia y apertura | Obligatoria | Obligatoria |
| Separación de datos y almacenamiento | Obligatoria | Obligatoria |
| Inicio, restauración y cierre de sesión | Panel nacional | Usuarios registrados |
| Ubicación | No solicitar | Precisa, en primer plano y solo al reportar |
| Cámara y selección de imágenes | No solicitar | Captura y selector; límites y formatos |
| Envío GPS | No aplica como emisor comunitario | Confirmación real del servidor y reintento |
| Mapa público y privacidad | Sin datos personales | Sin identidad ni datos privados del denunciante |
| Enlaces externos y compartir | Obligatoria | Obligatoria |
| Botón Atrás y navegación interna | Obligatoria | Obligatoria |
| Sin conexión / reconexión | Obligatoria | Obligatoria |
| Revisión de secretos y permisos | Obligatoria | Obligatoria |

## Condiciones de salida

No considerar listo un APK/AAB hasta completar las pruebas en dispositivos Android reales, revisar el manifiesto fusionado y confirmar que cada permiso aparece por una necesidad concreta. Verificar además políticas de privacidad, eliminación de cuenta/datos y datos del responsable antes de cualquier publicación.

La única comunidad habilitada para recibir reportes GPS continúa siendo RACAM VECINOS Tafí del Valle, CP 4137. Las demás localidades no se deben activar durante esta preparación.
