# Revisión de privacidad y bloqueos previos a distribución Android

Fecha de revisión: 2027-01-02  
Rama: `preparacion-android`  
Alcance: auditoría documental de las dos apps; no modifica las webs ni configura servicios.

## Resultado ejecutivo

Ninguna de las dos aplicaciones debe considerarse lista para distribución. La documentación legal existente para RACAM VECINOS se identifica expresamente como preliminar y contiene datos y procedimientos pendientes. RACAM ARGENTINA, además, no incluye actualmente una página legal/privacidad en su lista de archivos empaquetados.

Este documento registra brechas técnicas y decisiones pendientes; no sustituye asesoramiento jurídico ni declara incumplimientos.

## Hallazgos comprobados

### RACAM 4137 (fuente web raíz)

- La página `legal.html` está incluida en el staging Android comunitario.
- La propia página la identifica como documentación preliminar, versión 0.1, y advierte que falta validación.
- Permanecen pendientes: identidad legal y CUIT/identificación del responsable; domicilio y jurisdicción; canal formal de privacidad; plazos de conservación; procedimiento real de eliminación o bloqueo; revisión de proveedores y transferencias internacionales; determinación sobre registro de bases; gestión de incidentes; reglas de edad/representación; y registro de la versión exacta del consentimiento.
- La página indica que no se verificó una política automática de eliminación.
- La denuncia policial en línea figura deshabilitada; no debe describirse como una función disponible.
- La documentación identifica datos personales tratados en registros, cuentas, avisos y gestiones. La interfaz y las pruebas deben evitar exponerlos en mapas, notificaciones, registros técnicos o pantallas públicas.

### RACAM ARGENTINA (fuente `racam-argentina/`)

- La lista de staging nacional incluye `index.html`, `admin.html`, `alerta-gps.html` y recursos gráficos; no incluye una página legal/privacidad propia.
- La portada nacional incluye el directorio, un mapa nacional de incidencias y enlaces institucionales. Antes de distribuir la app debe existir un acceso visible a una política de privacidad aplicable a la app nacional y a los datos que realmente procesa.
- No se debe asumir que la política de RACAM VECINOS cubre automáticamente RACAM ARGENTINA: confirmar responsable, finalidades, datos, proveedores, retención y canales de derechos para cada servicio.
- Verificar que el mapa nacional solo muestre los campos públicos autorizados y nunca identidad, correo, teléfono, DNI, domicilio ni otros datos del denunciante.

## Bloqueos que deben resolverse antes de una versión distribuible

1. **Responsable y contacto:** confirmar por escrito la persona o entidad responsable, identificación, domicilio y canal formal de privacidad. No inventar ni completar estos datos por inferencia.
2. **Aviso de privacidad por app:** documentar los datos reales, finalidades, destinatarios/proveedores, transferencias, base jurídica, derechos y contacto para RACAM ARGENTINA y RACAM 4137.
3. **Retención y eliminación:** definir plazos por categoría, responsables y procedimiento probado de eliminación/bloqueo, incluidos registros de cuenta, contenido, archivos adjuntos, copias y respaldos según corresponda.
4. **Cuentas:** comprobar si la app permite crear cuentas. Si es así, definir y probar un mecanismo accesible para solicitar eliminación de cuenta y datos asociados, además del canal de soporte cuando corresponda.
5. **Consentimientos:** registrar qué versión del aviso fue aceptada, cuándo y para qué finalidad; comprobar que la aceptación no se presume ni se mezcla con consentimientos opcionales.
6. **Proveedores y transferencias:** revisar contratos, subencargados, ubicaciones y garantías aplicables para Vercel, Supabase y servicios externos utilizados.
7. **Datos sensibles en mapas y reportes:** probar con cuentas de prueba que las vistas públicas no revelen datos personales del reportante ni coordenadas/direcciones privadas innecesarias.
8. **Permisos Android:** mantener permisos mínimos. RACAM ARGENTINA no necesita ubicación ni cámara para las funciones inventariadas. RACAM 4137 solo debe solicitar ubicación precisa en primer plano al iniciar un reporte; no solicitar ubicación en segundo plano. La cámara requiere permiso nativo solo si el código nativo accede directamente al hardware.
9. **Acceso administrativo:** comprobar que los paneles administrativos no otorgan acceso por el mero hecho de instalar la app; toda autorización debe validarse en servidor y estar limitada por rol.
10. **Pruebas finales:** ensayar acceso, cierre/eliminación de cuenta, exportación/rectificación cuando corresponda, pérdida de conectividad, reintentos, errores GPS, permisos denegados, botón Atrás y exposición de datos.

## Decisiones y evidencias necesarias

- Responsable legal y canal formal aprobados.
- Política de privacidad final para cada app y versión identificable.
- Tabla de categorías de datos, finalidades, roles con acceso, proveedores y plazos.
- Evidencia de procedimiento de eliminación y tratamiento de respaldos.
- Evidencia de que la API/mapa público no devuelve datos privados del denunciante.
- Manifiestos Android finales revisados y matriz de permisos probada en dispositivo.
- Confirmación de que solo RACAM VECINOS Tafí del Valle (CP 4137) está habilitada para recibir reportes GPS.

## Límites de esta revisión

No se modificó código web, configuración Supabase, Vercel ni datos de usuarios. No se instalaron dependencias, no se generaron proyectos Android nativos ni APK/AAB, no se ejecutaron despliegues y no se realizaron operaciones pagas.
