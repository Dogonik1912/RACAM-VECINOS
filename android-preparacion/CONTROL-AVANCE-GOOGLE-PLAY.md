# Control de avance — preparación para Google Play

Fecha de revisión: 2027-01-02
Rama: `preparacion-android`
Alcance: RACAM ARGENTINA y RACAM VECINOS — Tafí del Valle (CP 4137).

## Estado comprobado

| Elemento | RACAM ARGENTINA | RACAM 4137 |
|---|---|---|
| Carpeta de preparación independiente | Sí | Sí |
| `package.json` y Capacitor 9.x declarados | Sí | Sí |
| `capacitor.config.json` | Sí | Sí |
| Script de staging web | Sí | Sí |
| Archivos web y recursos enumerados por el staging | Presentes en la rama revisada | Presentes en la rama revisada |
| Proyecto Android nativo (`android/`) | No generado | No generado |
| Gradle / wrapper | No generado | No generado |
| APK / AAB | No generado | No generado |
| Firma de publicación | Pendiente | Pendiente |
| Pruebas en dispositivo Android | Pendientes | Pendientes |

## Hallazgos que condicionan la publicación

1. Los identificadores `ar.racam.argentina` y `ar.racam.vecinos.cp4137` son provisionales. Confirmarlos antes de generar el primer paquete firmado; no cambiarlos después de publicar.
2. Los iconos SVG actuales son recursos web/PWA. No equivalen todavía a los recursos PNG/adaptive icon del proyecto Android ni a todos los materiales gráficos que solicita la ficha de Play. Preparar y revisar esos recursos sin alterar el arte institucional aprobado.
3. Cada aplicación debe compilarse y probarse por separado. El paquete de RACAM Argentina no debe incorporar páginas comunitarias de Tafí; el paquete CP 4137 no debe incorporar el portal nacional como portada.
4. RACAM 4137 necesita pruebas de ubicación en primer plano, selector/captura de fotografías, envío confirmado y error/reintento de ALERTA GPS. RACAM Argentina no debe solicitar permisos de ubicación ni cámara.
5. Antes de la ficha de publicación faltan revisar y cerrar política de privacidad, formulario Data safety, declaración de permisos, contacto del responsable, clasificación de contenido y mecanismo de eliminación de cuenta/datos cuando corresponda.
6. La firma de publicación debe quedar bajo control del titular de RACAM. No subir claves privadas, keystores ni contraseñas al repositorio.
7. Verificar los requisitos vigentes de Google Play Console y la compatibilidad/target SDK al momento de generar cada AAB.

## Próximos pasos seguros

1. Ejecutar los dos scripts `npm run stage` en un entorno local con Node.js y verificar el resultado real de cada carpeta `www/`.
2. Resolver cualquier referencia local ausente antes de crear proyectos nativos.
3. Confirmar los dos identificadores de aplicación y generar el proyecto Capacitor Android de cada app por separado.
4. Revisar el manifiesto Android fusionado, permisos, iconos y navegación.
5. Compilar primero versiones de prueba sin firma de publicación y ejecutar la matriz de pruebas en dispositivos Android.
6. Solo tras aprobación explícita del titular, preparar firma/AAB y ficha de Play. La publicación queda fuera de esta etapa.

## Límites respetados

- No se modificó `main`, las páginas web publicadas, Vercel ni Supabase.
- No se generaron APK/AAB, no se creó una cuenta de Play Console y no se realizó ninguna publicación.
- No se instalaron dependencias ni se consumieron minutos de CI.
- No se crearon recursos pagos ni se aceptaron cargos.
