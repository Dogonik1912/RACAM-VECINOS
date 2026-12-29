# RACAM — Arquitectura Supabase independiente por comunidad

Fecha: 29 de diciembre de 2026  
Repositorio: `Dogonik1912/RACAM-VECINOS`  
Rama: `main`  
Estado: diseño aprobado; no implementado en producción.

## 1. Decisión y límites

Cada comunidad tendrá un proyecto Supabase propio. Cada proyecto contiene su propia base Postgres, Auth, Storage, Edge Functions, Realtime, claves y políticas. Una comunidad no comparte tablas, bucket ni usuarios Auth internos con otra comunidad.

RACAM Argentina mantiene el proyecto nacional existente y solo conserva:
- Identidad nacional mínima y correo verificado.
- Estado de verificación nacional.
- Identificador nacional interno y código individual de acceso/solicitud.
- Directorio de comunidades y estado (disponible/próximamente).
- Referencia técnica del proyecto comunitario (project ref, URL pública, estado y versión de contrato), sin secretos administrativos.
- Auditoría de operaciones nacionales.

RACAM Argentina no recibe ni replica formularios, expedientes, documentos, mensajes privados ni decisiones de aprobación comunitarias.

## 2. Topología lógica

```
RACAM Argentina (proyecto nacional)
  ├─ identidad nacional + verificación de correo
  ├─ código nacional revocable/expirable
  ├─ directorio: comunidad → endpoint público + estado
  └─ autoridad de firma nacional (solo backend)
        │ token firmado, de vida corta y uso único
        ▼
Proyecto Supabase Comunidad A
  ├─ Auth local
  ├─ solicitudes y miembros de A
  ├─ formularios/consentimientos de A
  ├─ CMS y auditoría de A
  └─ Storage privado de A

Proyecto Supabase Comunidad B (aislado)
  ├─ Auth local
  ├─ solicitudes y miembros de B
  ├─ formularios/consentimientos de B
  ├─ CMS y auditoría de B
  └─ Storage privado de B
```

El código nacional no será una contraseña ni un permiso de acceso directo. Se usará para iniciar un intercambio controlado con el backend nacional. El backend emite una aserción firmada de corta duración, con audiencia de una comunidad concreta, identificador de uso único (jti), expiración, emisor, sujeto nacional y propósito limitado. El backend de esa comunidad verifica firma, emisor, audiencia, expiración y uso único antes de crear una solicitud local. Nunca se aceptará un token destinado a otra comunidad.

## 3. Ciclo de ingreso

1. La persona verifica su correo en RACAM Argentina.
2. El backend nacional crea un identificador nacional opaco y un código aleatorio, no secuencial, que se muestra una sola vez cuando corresponda.
3. La persona selecciona una comunidad que el directorio marque como disponible.
4. RACAM Argentina inicia el intercambio con audiencia fijada a esa comunidad.
5. El backend comunitario valida la aserción y registra localmente una solicitud pendiente, usando solo los atributos mínimos necesarios.
6. La comunidad solicita sus propios datos, consentimiento y aceptación de sus propias condiciones.
7. El administrador autorizado de esa comunidad aprueba o rechaza en su proyecto.
8. La aprobación crea permisos locales únicamente en esa comunidad. No modifica el estado de otras comunidades.
9. La revocación del código nacional impide iniciar nuevos intercambios. La suspensión o revocación de membresía local se ejecuta en la comunidad correspondiente.

No se debe asumir que una sesión Auth de un proyecto Supabase sirve como sesión en otro proyecto. Cada proyecto comunitario tendrá su propia sesión local; el intercambio de identidad será explícito y de alcance limitado.

## 4. Datos y tablas conceptuales

### Proyecto nacional
- `national_identities`: UUID opaco, auth subject nacional, correo verificado, estado y timestamps mínimos.
- `national_access_codes`: hash del código (nunca el código en claro), identity_id, issued_at, expires_at, revoked_at, uso/estado.
- `communities`: slug, nombre público, estado, URL pública, project_ref, versión de contrato y metadatos no sensibles.
- `national_audit_log`: actor, acción, entidad, fecha y resultado; evitar guardar códigos, tokens o datos comunitarios.

### Cada proyecto comunitario
- `community_identity_links`: subject nacional opaco ↔ usuario Auth local, sin privilegios implícitos.
- `membership_requests`: solicitud, estado, fecha y versión del formulario/consentimiento.
- `membership_roles`: asignaciones locales y alcance de comunidad.
- `form_definitions` / `form_fields`: esquema editable por administradores autorizados, validado en servidor.
- `form_submissions`: respuestas privadas locales.
- `content_items`, `content_sections`, `content_cards`, `media_assets`: CMS local.
- `audit_log`: acciones administrativas locales.

Los nombres son entidades de diseño, no migraciones listas para aplicar. Los tipos, restricciones, índices, retención y relaciones se definirán tras inspeccionar cada esquema y los requisitos legales.

## 5. Seguridad obligatoria

- RLS habilitado en todas las tablas expuestas; grants mínimos y pruebas de políticas.
- Roles almacenados en tablas controladas por backend o claims protegidos; nunca autorizar con `user_metadata`.
- Verificación server-side de rol y ámbito en cada Edge Function y mutación.
- `service_role` y secretos de firma solo en entorno backend/secret manager; jamás en HTML, JavaScript público, repositorio o logs.
- Código nacional almacenado como hash con entropía criptográfica, rotación, expiración, revocación, límites de intentos y consumo atómico.
- Tokens de intercambio con audiencia comunitaria, TTL breve, nonce/jti de un solo uso y protección contra replay.
- Storage privado por defecto; rutas y políticas limitadas al usuario/rol local.
- Formularios configurables mediante datos tipados; no ejecutar HTML/JS arbitrario ni expresiones de administrador.
- Aprobación comunitaria nunca concede rol nacional.
- Auditoría inmutable o de solo inserción para acciones críticas, sin volcar datos personales innecesarios.
- Pruebas negativas explícitas: token de A rechazado por B; miembro de A sin capacidad de consultar B; administrador local no puede asignarse rol nacional.

## 6. Registro del proyecto y aprovisionamiento

El directorio nacional tendrá un registro por comunidad con estado `planned`, `provisioning`, `active`, `suspended` o `retired`. La comunidad solo se publica como disponible cuando:
- El proyecto Supabase se creó y está saludable.
- Se aplicó una versión de migraciones aprobada.
- Auth, URLs de retorno, CORS y plantillas de correo están configurados.
- Las Edge Functions requeridas están desplegadas y verificadas.
- Buckets y políticas de Storage están configurados.
- Se ejecutó la batería de pruebas de aislamiento y permisos.
- Se registraron URL y claves públicas necesarias; no secretos de servicio.
- Un administrador nacional habilitó explícitamente la comunidad.

El aprovisionamiento debe ser idempotente y auditable. Los secretos se inyectan fuera del repositorio. Fallos parciales dejan la comunidad no disponible; no se anuncia como activa hasta completar la verificación.

## 7. Migración y compatibilidad

- El proyecto RACAM VECINOS existente no se convierte automáticamente en plantilla de cada comunidad.
- Las tablas legacy sin `community_id` permanecen intactas hasta que se apruebe un plan de transición específico.
- No copiar registros, archivos, usuarios o expedientes entre proyectos durante el bootstrap.
- Tafí del Valle 4137 conserva su aplicación/datos actuales; no tocarla para construir el portal nacional.
- Antes de migrar cualquier comunidad existente, inventariar tablas, Storage, Auth, funciones, políticas, integraciones y propietarios; preparar exportación, validación, rollback y autorización separada.

## 8. Restricción de capacidad y costo

La organización Supabase actual muestra dos proyectos activos: `RACAM VECINOS` y `UNO`. El plan Free permite dos proyectos activos en total bajo las reglas actuales. Por tanto, no hay cupo gratuito disponible en esa organización para crear el siguiente proyecto mientras ambos sigan activos. Un proyecto por comunidad requiere revisar la estrategia de organizaciones/planes y el costo de cómputo por proyecto. No se debe pausar, eliminar, transferir ni cambiar el plan de ningún proyecto para liberar cupo sin autorización expresa.

La documentación vigente de Supabase describe un proyecto como instancia dedicada con Postgres y servicios asociados; el plan Free permite dos proyectos activos y los proyectos adicionales en planes pagos generan cómputo adicional. La estructura de facturación es por organización. Esta restricción se debe recalcular justo antes de cualquier alta, porque precios y límites pueden cambiar.

## 9. Secuencia de implementación

1. Completar inventario de esquema, Auth, funciones, Storage y rutas del proyecto nacional y de cada comunidad existente (solo lectura).
2. Definir contrato de identidad y aserción firmada; revisar amenazas, revocación y replay.
3. Definir plantilla versionada para proyecto comunitario y migraciones reproducibles.
4. Implementar el registro de comunidades en el portal nacional, inicialmente sin permitir alta automática.
5. Implementar backend de identidad nacional y emisión de aserciones.
6. Implementar el servicio comunitario de intercambio, solicitudes y RBAC local.
7. Implementar CMS nacional y CMS comunitario con separación de permisos.
8. Automatizar pruebas unitarias, integración, Playwright, RLS/grants, Storage y pruebas cruzadas A↔B.
9. Realizar pruebas en proyectos de prueba autorizados y revisar costos/plan.
10. Obtener autorización explícita antes de crear proyectos, aplicar migraciones, modificar Auth/Storage/secretos o desplegar.

## 10. Fuera de alcance de este documento

Este documento no crea proyectos Supabase, no aplica SQL, no despliega Edge Functions, no cambia Auth, RLS, Storage, claves, secretos, facturación, Vercel, SSO, dominios ni datos existentes. Tampoco declara terminado el registro, el CMS o el aislamiento. Es la especificación técnica que debe guiar la implementación y sus pruebas.
