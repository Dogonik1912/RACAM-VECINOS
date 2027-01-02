# Auditoría de acceso, datos públicos y compatibilidad Android

Fecha: 2027-01-02  
Rama: `preparacion-android`  
Método: revisión estática de los archivos fuente del repositorio. No se hicieron llamadas operativas a las APIs ni se consultaron datos de residentes.

## Hallazgos

### 1. No se encontró un flujo de eliminación de cuenta en las pantallas revisadas

En los flujos revisados de `index.html`, `admin.html` y `racam-argentina/admin.html` aparecen inicio de sesión por enlace mágico y cierre de sesión. No se encontró una acción de eliminación de cuenta en esas pantallas ni coincidencias de `deleteUser` / `account.delete` en la búsqueda de código del repositorio.

Esto no demuestra por sí solo que no exista un procedimiento administrativo o externo. Antes de distribuir, hay que revisar todas las rutas de alta, identidad y datos vinculados y definir un mecanismo de solicitud y ejecución de eliminación que incluya datos comunitarios/nacionales y sesiones, con verificación de identidad y auditoría.

### 2. El mapa nacional tiene una ruta pública para recuperar descripciones y fotografías

La página `racam-argentina/alerta-gps.html` consulta la función `national-alert-public-media` al abrir un incidente. El código de esa función:
- acepta solicitudes GET sin exigir un token de usuario;
- consulta la descripción y rutas de adjuntos de un incidente público;
- genera URLs firmadas para las fotografías, con expiración de una hora;
- devuelve descripción y enlaces firmados al cliente.

La propia página nacional explica que al tocar un punto se muestran fotografías adjuntas. En cambio, la portada comunitaria `index.html` informa que las fotografías de los reportes quedan privadas para administración. Esto requiere una decisión funcional explícita y una prueba de privacidad: las fotografías pueden contener rostros, patentes, domicilios, documentos u otros datos incidentales. La descripción libre también puede incluir datos personales aunque se solicite no ingresarlos.

**No cambiar automáticamente el endpoint ni publicar imágenes durante esta preparación.** Confirmar qué campos y adjuntos pueden ser públicos, aplicar moderación/ocultamiento y verificar el contenido antes de habilitarlos. La ubicación generalizada no basta para proteger los datos que aparezcan en una foto o descripción.

### 3. Riesgo de CORS/origen para Capacitor Android

La configuración de staging declara una app Capacitor local, sin `server.url`. En los endpoints revisados se encontraron listas de orígenes web:
- `national-directory` exige un origen web de RACAM Argentina para GET y OPTIONS.
- `national-alert-public-media` solo incluye `https://racam-argentina.vercel.app` en su lista.
- `access` y `admin` de RACAM VECINOS admiten orígenes web Vercel y contemplan solicitudes sin encabezado Origin en ciertos flujos autenticados; no se encontró una regla equivalente para un origen local explícito.

El origen efectivo del WebView debe confirmarse en el proyecto Android generado y en dispositivo. Si el WebView envía un origen local de Capacitor en vez del dominio Vercel, las listas actuales podrían rechazar las solicitudes o impedirlas por CORS. No se debe solucionar con `Access-Control-Allow-Origin: *` indiscriminado ni debilitando la autenticación.

**Prueba obligatoria antes de aceptar cada APK:** comprobar desde la app instalada el directorio nacional, autenticación por enlace, consulta de reportes, fotografías autorizadas y envío GPS en CP 4137. Si falla, diseñar una allowlist específica para el origen nativo y para cada app, con validación de token del lado servidor. No cambiar producción hasta tener pruebas y autorización.

### 4. Separación de datos y autorización

En los archivos revisados, las pantallas administrativas recuperan sesión y llaman funciones de servidor con el access token. La función comunitaria `admin` valida el usuario contra Auth y comprueba su membresía activa para la comunidad Tafí antes de ejecutar operaciones administrativas. Esto es una buena señal de control del lado servidor, pero no reemplaza pruebas de roles cruzados, revocación, expiración y acceso a datos de otras comunidades.

### 5. Claves públicas en el cliente

Las páginas contienen claves públicas de Supabase (anon/publishable), que no son equivalentes a la clave `service_role`. La función `national-directory` obtiene la clave de servicio desde una variable de entorno del servidor. No se encontró una clave de servicio en los fragmentos cliente revisados. Mantener esta separación y nunca empaquetar secretos en los APK.

## Pruebas pendientes por aplicación

### RACAM ARGENTINA
- Abrir el directorio desde la app instalada y comprobar CORS y carga del catálogo.
- Iniciar sesión administrativa y confirmar que el enlace mágico vuelve a la app o a una ruta funcional.
- Confirmar que el mapa público no muestra información privada.
- Definir si fotografías y descripciones son públicas; validar moderación y datos incidentales.
- Incorporar y enlazar una política de privacidad propia antes de distribución.

### RACAM 4137
- Confirmar login de usuarios aprobados y validación de rol del lado servidor.
- Confirmar envío GPS con token válido y rechazo de cuentas no aprobadas.
- Probar CORS del endpoint de envío, consulta del mapa y endpoints de acceso desde el origen real de Capacitor.
- Confirmar que adjuntos solo son visibles para roles autorizados, de acuerdo con la regla de privacidad aprobada.
- Definir y probar eliminación de cuenta y datos asociados.

## Límites

Esta es una revisión estática del código fuente. No se probó una instalación Android ni se ejecutaron solicitudes a Supabase. No se alteraron funciones, tablas, políticas RLS, claves, webs publicadas o datos. No se instaló software, no se compiló APK/AAB, no se desplegó y no se incurrió en costos.
