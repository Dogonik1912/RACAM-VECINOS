# RACAM ARGENTINA — Portal nacional

Este directorio contiene exclusivamente la aplicación del portal nacional RACAM ARGENTINA.

## Contrato funcional y de publicación
- El proyecto Vercel `racam-argentina` debe publicar con `Root Directory = racam-argentina`.
- La entrada es `index.html` y muestra el Directorio Nacional de comunidades.
- La búsqueda y los filtros consultan el directorio central; cada comunidad existente se abre mediante su `app_url` pública.
- Tafí del Valle (4137) es una comunidad accesible desde el directorio, no la portada del portal.
- La portada y los datos de RACAM VECINOS permanecen en la raíz del repositorio y no se modifican al publicar este portal.
- No cambiar esta configuración ni reemplazar esta entrada por una página de comunidad.

## Control obligatorio
Desde la raíz del repositorio ejecutar:

```sh
node scripts/check-directory.mjs
```

La verificación impide que la entrada del portal nacional pierda su identidad, su conexión al directorio o su independencia de la portada local.
