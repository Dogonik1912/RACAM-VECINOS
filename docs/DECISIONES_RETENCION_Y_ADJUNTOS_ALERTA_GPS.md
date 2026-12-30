# RACAM — Decisiones de conservación, transferencia y adjuntos de ALERTA GPS

Fecha: 30 de diciembre de 2026  
Estado: criterio técnico propuesto para revisión; no constituye dictamen legal ni implementación.

## 1. Objetivo

Cerrar el diseño de conservación del expediente original, transferencia entre proyectos comunitarios aislados y tratamiento de fotografías, manteniendo el principio de minimización de datos y evitando que RACAM Argentina se convierta en un repositorio nacional de expedientes vecinales.

## 2. Conservación del expediente original

### Decisión técnica propuesta

1. El proyecto comunitario que recibe originalmente la alerta conserva el expediente fuente y sigue siendo responsable de su custodia.
2. Una derivación o reasignación no borra, mueve ni sobrescribe el expediente original.
3. RACAM Argentina conserva el registro nacional mínimo de coordinación, su identificador estable, estado, trazabilidad de derivación y los datos expresamente autorizados para el mapa público.
4. La comunidad destino recibe una proyección operativa mínima necesaria para atender el incidente. No recibe el formulario de registro del vecino, su perfil, DNI, teléfono, domicilio ni otros expedientes.
5. La comunidad de origen conserva el expediente mientras sea necesario para la finalidad declarada y conforme al plazo de conservación que se apruebe en su política local. No se fija un plazo arbitrario en este documento.
6. Al vencer el plazo aprobado, la eliminación o anonimización se ejecuta en el proyecto custodio y se registra en auditoría con identificador, actor/proceso, fecha y resultado. No se elimina el registro de auditoría.
7. Si existe una obligación legal de conservación, reclamo o investigación formal, el procedimiento de bloqueo/conservación excepcional debe definirse en la política legal correspondiente.

### Qué ocurre en una reasignación

- Se conserva el mismo `incident_id`.
- Se registra destino anterior, nuevo destino, actor, fecha, motivo y resultado.
- El destino recibe solo los datos necesarios para la continuidad operativa.
- El origen conserva el expediente fuente según su política aprobada; no se replica automáticamente el expediente íntegro.
- La nación mantiene la trazabilidad hasta que el destino confirme recepción.

## 3. Fotografías y otros adjuntos

### Principio

Los originales permanecen privados en el proyecto que los recibió. El mapa público usa derivados procesados, no los originales.

### Flujo propuesto

1. El backend de origen valida tamaño, extensión declarada y contenido real; no confía en el MIME enviado por el navegador.
2. El archivo se coloca en una zona privada de cuarentena.
3. Se valida que sea un formato admitido, se analiza con las herramientas disponibles y se vuelve a codificar para eliminar metadatos EXIF, GPS, miniaturas incrustadas y contenido no necesario.
4. Se genera un identificador opaco y una referencia de transferencia de vida breve. La referencia no es una URL pública ni concede acceso general al bucket.
5. El receptor solicita el archivo a un endpoint servidor-a-servidor autenticado con la clave registrada del emisor y una autorización de un solo uso, limitada a un incidente, archivo, receptor y vencimiento.
6. El emisor consume la autorización atómicamente; un segundo uso se rechaza.
7. El receptor vuelve a validar el contenido, guarda el archivo recibido en almacenamiento privado de cuarentena y genera su propio derivado sanitizado.
8. Solo el derivado aprobado puede incorporarse a la proyección pública del mapa, sujeto a moderación y a la política de publicación.
9. Las transferencias y eliminaciones se auditan sin guardar tokens, URLs firmadas ni contenido de los archivos en logs.

### Reasignación

- No se copian automáticamente los originales al nuevo destino.
- Si el destino necesita una imagen para atender el incidente, se transfiere un derivado sanitizado o una copia operativa expresamente permitida, con nueva autorización de un solo uso.
- El acceso a originales permanece en el proyecto custodio y limitado a roles autorizados.
- Nunca se publican URLs de Storage privadas, tokens de transferencia ni referencias temporales.

### Controles obligatorios

- Límite de dos imágenes por alerta, según el requisito funcional acordado.
- Límites de tamaño y dimensiones definidos antes de implementar.
- Lista permitida de formatos; rechazo de archivos ejecutables, SVG activo y contenido no reconocido.
- Verificación de firma real del archivo y re-codificación.
- Protección contra archivos maliciosos, bombas de descompresión y nombres/rutas manipulados.
- EXIF/GPS eliminado de todo derivado público.
- Almacenamiento privado separado de derivados públicos.
- Política de retención y borrado coordinada entre base de datos y Storage.

## 4. Información que puede cruzar de una comunidad a otra

### Proyección operativa mínima propuesta

La transferencia al destino debe limitarse a:
- `incident_id` estable;
- categoría y descripción necesaria para responder;
- fecha/hora de recepción;
- ubicación necesaria para atender el incidente, con precisión solo para roles autorizados;
- fotografías sanitizadas que sean necesarias;
- localidad/comunidad y datos técnicos de trazabilidad.

No transferir por defecto:
- DNI, nombre completo, teléfono o domicilio;
- respuestas de formularios comunitarios;
- roles, estado de membresía o historial de vecino;
- credenciales, tokens o claves;
- nombre, DNI, teléfono, domicilio y correo del denunciante a la comunidad destino o al ámbito nacional.

El correo verificado no se transfiere ni se conserva en el ámbito nacional por defecto. El contrato operativo 1.1.0 lo excluye. Una eventual excepción requiere contrato versionado separado y aprobación documentada de finalidad, aviso, base jurídica, retención, responsables y permisos auditados. Si una necesidad futura requiriera revelar identidad al destino, será un alcance separado y nunca se habilita por este diseño.

## 5. Aviso al vecino y condición de transferencia

Antes de enviar una alerta, la interfaz debe explicar en lenguaje claro:
- qué datos se recogen;
- que la ubicación puede ser precisa y se usa para gestionar el incidente;
- que el reporte puede ser revisado por administradores nacionales;
- que, si se deriva, se compartirá con la comunidad responsable únicamente la información operativa necesaria;
- qué datos aparecerán en el mapa público y cuáles nunca serán públicos;
- cómo ejercer los derechos aplicables y dónde consultar la política vigente.

La pantalla debe separar la aceptación de la política/aviso de privacidad de cualquier autorización opcional que no sea necesaria para enviar el reporte. La base jurídica, texto definitivo, responsable del tratamiento, plazos, transferencias entre responsables y mecanismos de derechos deben ser revisados por asesoría legal antes de producción.

Si no está habilitada una base jurídica y una comunicación válida para la transferencia intercomunitaria, el sistema no debe enviar automáticamente los datos a otra comunidad: conserva la alerta en revisión nacional y aplica el procedimiento de contacto/gestión que se apruebe legalmente. No se debe presentar el consentimiento como sustituto automático de todas las obligaciones legales.

## 6. Auditoría y seguridad

Registrar como eventos append-only:
- creación del incidente;
- aceptación nacional;
- revisión y decisión territorial;
- autorización y ejecución de transferencia;
- comunidad destino y confirmación;
- acceso/transferencia de adjuntos;
- reasignaciones;
- publicación o retirada de derivados públicos;
- retención, anonimización o eliminación.

Los registros de auditoría no deben contener:
- correo o datos personales innecesarios;
- coordenadas exactas salvo que sean estrictamente necesarias y protegidas;
- tokens, secretos, URLs firmadas o claves;
- fotografías ni sus metadatos.

El acceso a coordenadas exactas y originales se concede solo a los roles que realmente lo necesiten, mediante comprobación en servidor y políticas RLS/Storage verificadas. El correo del denunciante queda excluido del contrato 1.1.0.

## 7. Condiciones para habilitar producción

Antes de implementar o desplegar:
1. Aprobar política de conservación por comunidad y calendario de eliminación.
2. Aprobar aviso y política de privacidad con asesoría legal argentina.
3. Determinar responsables y base jurídica de la transferencia entre proyectos.
4. Definir límites de tamaño, formatos, antivirus/escaneo y re-codificación de imágenes.
5. Probar transferencia de archivo de un solo uso, expiración, replay, destinatario incorrecto y revocación.
6. Probar que ningún dato privado aparece en el mapa público, cachés, logs o URLs.
7. Aprobar RLS, Storage policies, roles y pruebas de aislamiento entre proyectos.
8. Autorizar expresamente las migraciones y operaciones productivas por separado.

## 8. Estado

Este documento fija un criterio de diseño conservador. No cambia plazos legales ni sustituye revisión jurídica. No crea tablas, buckets, funciones, endpoints, claves o pantallas. No modifica Supabase, Auth, Storage, Vercel ni aplicaciones desplegadas.


## Actualización de privacidad — contrato operativo 1.1.0

Este documento queda armonizado con `supabase/contracts/alert-gps-event.v1.json` versión 1.1.0. Toda referencia histórica a un correo verificado en el historial nacional queda sustituida por la regla vigente: no transferir ni persistir identidad del denunciante. Las futuras excepciones requieren contrato separado y aprobación expresa. Esta actualización es documental y no modifica sistemas desplegados.
