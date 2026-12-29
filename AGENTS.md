# RACAM ARGENTINA — Reglas obligatorias de trabajo

Estas reglas tienen prioridad sobre cualquier flujo de trabajo, automatización o sugerencia de herramientas.

## Rama única
- Todo el desarrollo, corrección, auditoría y pruebas del proyecto se realiza directamente sobre la rama `main`.
- Está PROHIBIDO crear, cambiar, usar o publicar ramas de trabajo, pruebas, calidad, staging, feature o alternativas.
- Una rama nueva solo puede crearse si el usuario da autorización expresa y previa para esa rama concreta. El silencio, una petición de corregir un error o una autorización general de trabajo NO autorizan crear ramas.
- No crear ramas automáticamente desde herramientas, asistentes, workflows ni integraciones.
- No fusionar ni copiar ramas alternativas sin revisar cada diferencia y contar con autorización cuando corresponda.

## Separación obligatoria de aplicaciones RACAM
- `racam-argentina/` es la aplicación del portal nacional RACAM ARGENTINA.
- El proyecto Vercel `racam-argentina` DEBE tener `Root Directory = racam-argentina`; su archivo de entrada es `racam-argentina/index.html`.
- La portada nacional debe ser siempre el Directorio Nacional: buscador por código postal/localidad, filtros y acceso a comunidades existentes mediante sus URLs públicas.
- Tafí del Valle (4137) es una comunidad local a la que se accede desde el Directorio Nacional. Nunca debe convertirse en la portada, ruta raíz, archivo de entrada ni contenido sustituto de RACAM ARGENTINA.
- La aplicación local RACAM VECINOS conserva su propia portada raíz `index.html`, archivos, rutas y datos. No modificarla para corregir o publicar el portal nacional.
- No cambiar el Root Directory de `racam-vecinos` ni asignar dominios de un proyecto al otro.
- Cualquier cambio futuro debe conservar esta separación y superar `node scripts/check-directory.mjs`, que verifica tanto el directorio como la portada nacional independiente.

## Antes de modificar
- Leer el estado actual de `main` y los archivos afectados.
- Buscar implementaciones existentes antes de añadir funciones, componentes, archivos o dependencias.
- Identificar la causa raíz del problema. No añadir parches superpuestos ni duplicar lógica.
- Revisar el diff exacto antes de cada commit y mantener los cambios acotados al pedido.
- Si existe una rama no autorizada, detener el trabajo en ella. Auditar sus diferencias con `main` archivo por archivo; nunca fusionar ni copiar en bloque.

## Validación y publicación
- Ejecutar las comprobaciones pertinentes sobre el código de `main` y revisar sus resultados.
- No desplegar a producción ni generar previews sin autorización expresa del usuario.
- No modificar datos, esquemas, funciones o configuraciones de Supabase sin autorización expresa y revisión previa.
- No declarar un problema resuelto sin verificar el comportamiento afectado en el entorno real apropiado; distinguir pruebas automatizadas de pruebas en dispositivos reales.

## Regla de seguridad
Si una tarea parece requerir una rama, detenerse y pedir autorización antes de crearla. La rama de trabajo predeterminada y única es siempre `main`.
