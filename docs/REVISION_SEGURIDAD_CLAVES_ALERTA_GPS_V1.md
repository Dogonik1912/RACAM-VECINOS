# ALERTA GPS — revisión de claves públicas y ciclo de vida v1

Fecha: 30 de diciembre de 2026
Estado: revisión técnica y criterios de aceptación; no habilita producción.

## Hallazgos y alcance

El registro SQL nacional guarda claves públicas por comunidad y kid. El borrador M001 limita el formato a JWK EC P-256, exige kty, crv, x, y, rechaza miembros adicionales (incluido d) y exige una ventana not_before < not_after.

Estas restricciones comprueban la forma del registro, pero no demuestran por sí solas que las coordenadas correspondan a un punto válido de la curva P-256. La importación criptográfica de la clave y la verificación ES256 deben realizarse en el receptor antes de llamar a la RPC.

## Resolución de claves obligatoria en el receptor

1. Validar iss como emisor registrado y activo.
2. Resolver kid únicamente dentro del registro de ese iss; nunca hacer búsqueda global por kid.
3. Rechazar si no existe una coincidencia única.
4. Rechazar clave revocada (revoked_at IS NOT NULL).
5. Exigir not_before <= ahora <= not_after, con reloj UTC confiable.
6. Importar como clave pública EC P-256 y verificar la firma ES256 JOSE de 64 bytes.
7. Rechazar JWK con d, campos desconocidos, coordenadas no canónicas, punto fuera de curva o clave no importable.
8. La clave se selecciona por iss + kid del header protegido; no se aceptan URL, jku, x5u ni claves proporcionadas por el solicitante.

El prototipo local ya comprueba emisor activo, kid dentro del registro de ese emisor, revocación, vigencia e importación criptográfica. La suite local incluye escenarios de clave revocada, aún no vigente, expirada y ventana inválida. No equivale a una integración de producción.

## Ciclo de vida

- Alta: solo proceso administrativo autenticado y auditado; generar par ES256 en entorno controlado. La clave privada permanece en el dispositivo/servidor emisor y nunca se almacena en RACAM nacional, SQL, GitHub, logs o cliente web.
- Activación: registrar la clave pública, kid nuevo y ventana de vigencia; verificar una prueba de posesión antes de habilitarla.
- Rotación: permitir solapamiento temporal de clave anterior y nueva. Publicar primero la nueva clave, actualizar al emisor y retirar la anterior solo cuando se confirme la transición. Cada kid es único e inmutable por comunidad; nunca reutilizar un kid.
- Revocación: marcar revoked_at inmediatamente ante compromiso, pérdida o retiro urgente. La revocación prevalece sobre la ventana de vigencia y no admite periodo de gracia.
- Retiro: conservar el registro histórico y su auditoría; no borrar ni reciclar identificadores. Las claves retiradas no autentican nuevas entregas.
- Suspensión del emisor: bloquea todas sus claves independientemente de su vigencia.

## Privilegios de la RPC M001

La función SECURITY DEFINER no debe pertenecer a postgres, service_role ni a un rol con inicio de sesión. El borrador ahora asigna la función a alert_gps_rpc_owner, rol NOLOGIN dedicado con BYPASSRLS para operar con RLS forzado y grants explícitos mínimos sobre las tablas que necesita. No se concede escritura directa al rol service_role.

BYPASSRLS es un privilegio fuerte incluso en un rol NOLOGIN: su seguridad depende de que no sea miembro de roles de aplicación, no tenga credenciales, no pueda iniciar sesión y conserve únicamente los grants estrictamente necesarios. La revisión de privilegios reales en Supabase sigue pendiente.

## Límites y bloqueos pendientes

- Los tests PostgreSQL prueban forma del JWK y privilegios del rol en una base efímera, no la configuración real de roles de Supabase.
- Las pruebas no verifican la validez matemática de cada punto EC mediante una restricción SQL; esa validación corresponde al importador criptográfico del receptor.
- No existe aún endpoint de alta/rotación/revocación de claves, workflow administrativo ni auditoría de ciclo de vida.
- No se ha demostrado una rotación operativa con dos claves reales ni revocación distribuida/cache invalidation.
- La recepción productiva debe verificar firma, hash, claims, estado del emisor y estado de clave antes de invocar la RPC.
- La RPC SQL no verifica JWS ni kid: su contrato es una operación interna posterior a la verificación criptográfica. No debe exponerse a clientes.

## Criterio de salida

M001 solo podrá pasar a revisión de implementación cuando los tests aislados pasen, el propietario y grants estén revisados por separado, la Edge Function aplique íntegramente este perfil, exista procedimiento auditado de alta/rotación/revocación, se pruebe invalidación de caché y se confirme backup/restauración. La aplicación en producción requiere autorización explícita independiente.
