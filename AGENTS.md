# RACAM ARGENTINA — Reglas obligatorias de trabajo

Estas reglas tienen prioridad sobre cualquier flujo de trabajo, automatización o sugerencia de herramientas.

## Rama única
- Todo el desarrollo, corrección, auditoría y pruebas del proyecto se realiza directamente sobre la rama `main`.
- Está PROHIBIDO crear, cambiar, usar o publicar ramas de trabajo, pruebas, calidad, staging, feature o alternativas.
- Una rama nueva solo puede crearse si el usuario da autorización expresa y previa para esa rama concreta. El silencio, una petición de corregir un error o una autorización general de trabajo NO autorizan crear ramas.
- No crear ramas automáticamente desde herramientas, asistentes, workflows ni integraciones.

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
