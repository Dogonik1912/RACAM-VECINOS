# RACAM — Máquina de estados y matriz de pruebas de ALERTA GPS

Fecha: 30 de diciembre de 2026  
Estado: especificación funcional y de pruebas; no implementada.

## 1. Identidad e invariantes del incidente

- `incident_id` es un UUID generado una sola vez por el backend comunitario de origen.
- El ID no cambia por reintentos, recepción nacional, derivación, reasignación, reapertura o cierre.
- La clave de idempotencia de entrada es `issuer_community_id + incident_id`; el `jti` identifica cada entrega firmada y solo puede consumirse una vez.
- Una entrega repetida no genera una segunda alerta ni duplica adjuntos o eventos de negocio.
- El proyecto de origen conserva el expediente privado; RACAM Argentina conserva el registro de coordinación y auditoría mínimos.
- Ninguna alerta se descarta por fallo de Georef, falta de correspondencia territorial, indisponibilidad del destino o error temporal de red.

## 2. Estados canónicos

| Estado | Significado | Responsable operativo |
|---|---|---|
| `received` | El backend nacional aceptó y registró el incidente | RACAM Argentina |
| `national_review` | Requiere revisión territorial o administrativa nacional | Admin nacional |
| `assigned` | Hay destino decidido y se emitió la derivación | RACAM Argentina hasta confirmación |
| `community_received` | El proyecto destino confirmó recepción autenticada | Comunidad destino |
| `in_progress` | La comunidad destino comenzó la atención | Comunidad destino |
| `resolved` | La comunidad destino informó resolución | Comunidad destino; cierre nacional auditable |
| `rejected` | Un administrador autorizado rechazó el reporte con motivo | RACAM Argentina o comunidad según ámbito |
| `reassigned` | Estado transitorio de cambio de destino; se espera confirmación del nuevo destino | RACAM Argentina |

No se agrega un estado independiente `national_only`: cuando no existe comunidad activa, el incidente permanece en `national_review` con `routing_outcome = no_active_community`. Esto evita dos estados distintos para la misma bandeja nacional.

## 3. Transiciones permitidas

| Estado actual | Próximo estado | Actor autorizado | Condiciones |
|---|---|---|---|
| `received` | `assigned` | Backend nacional | Correspondencia territorial única, verificada, vigente y sin conflicto |
| `received` | `national_review` | Backend nacional | Georef ausente/fallido, baja precisión, ambigüedad, sin comunidad o mapping no verificado |
| `received` | `rejected` | Admin nacional | Duplicado fraudulento o reporte inválido, con motivo y evidencia auditada |
| `national_review` | `assigned` | Admin nacional | Revisión completada y destino autorizado |
| `national_review` | `rejected` | Admin nacional | Criterio de rechazo documentado y revisión autorizada |
| `assigned` | `community_received` | Backend nacional | Confirmación firmada del destino correcto con el mismo `incident_id` |
| `assigned` | `national_review` | Backend nacional/admin | Rechazo técnico del destino, destino inactivo o expiración de entrega que exige revisión |
| `assigned` | `reassigned` | Admin nacional | Decisión explícita de cambiar destino; motivo obligatorio |
| `community_received` | `in_progress` | Admin/backend de comunidad destino | Acción local autorizada |
| `community_received` | `reassigned` | Admin nacional | Cambio justificado antes o durante la atención |
| `in_progress` | `resolved` | Admin/backend de comunidad destino | Resultado documentado; no implica publicar datos privados |
| `in_progress` | `reassigned` | Admin nacional | Cambio justificado; se registra continuidad y traspaso |
| `reassigned` | `community_received` | Backend nacional | El nuevo destino confirma recepción autenticada |
| `reassigned` | `national_review` | Backend nacional/admin | El nuevo destino no confirma, no es válido o la transferencia falla definitivamente |
| `resolved` | `in_progress` | Admin de comunidad destino + auditoría | Reapertura autorizada con motivo; no se crea otro incidente |
| `rejected` | `national_review` | Admin nacional distinto o revisión reforzada | Solo corrección documentada; nunca por solicitud no autenticada |

Cualquier transición no listada se rechaza en servidor. El cliente no puede elegir libremente el estado ni cambiar el destino enviando campos JSON.

## 4. Reglas de derivación y confirmación

1. El backend nacional crea el incidente con estado `received` tras validar autenticidad, esquema, firma, hash, audiencia, expiración e idempotencia.
2. La evaluación territorial produce una decisión reproducible: mapping verificado único, revisión nacional o sin comunidad activa.
3. Al derivar, la nación registra el destino y evento de auditoría en una transacción.
4. El envío al destino es asíncrono y reintentable. El mismo `incident_id` se usa en todos los intentos.
5. La nación mantiene estado `assigned` o `reassigned` hasta confirmación firmada del destino.
6. La confirmación debe vincular emisor destino, `incident_id`, destino asignado, versión de evento y `jti` único.
7. Si no hay confirmación, el incidente no se considera recibido por la comunidad. Se reintenta con backoff limitado y luego vuelve a revisión nacional.
8. Las reasignaciones son serializadas: solo un destino puede estar activo en cada instante. Un destino anterior no puede confirmar una asignación que ya fue revocada.
9. Un evento atrasado de un destino anterior se rechaza o se registra como tardío sin alterar el destino vigente.
10. Una alerta nunca se pierde por error de red: el outbox del origen y la bandeja nacional son persistentes; el proceso de reintentos debe ser observable y auditable.

## 5. Reglas de rechazo y reapertura

- Todo rechazo requiere código de motivo, actor/servicio, fecha y explicación administrativa breve; la descripción privada no se copia a la auditoría.
- Los errores técnicos no son motivos de rechazo del reporte: producen reintento o revisión nacional.
- Rechazar no borra el incidente ni el expediente de origen.
- La reapertura de un incidente resuelto mantiene el mismo ID y registra el vínculo con el evento de resolución anterior.
- La reapertura de un rechazado requiere revisión reforzada y un evento explícito; no se permite al usuario cambiarlo directamente.
- Los estados y eventos históricos no se sobrescriben; la vista actual se calcula desde eventos válidos o se actualiza transaccionalmente junto con ellos.

## 6. Matriz de pruebas funcionales

| ID | Escenario | Resultado esperado |
|---|---|---|
| F-01 | Usuario no autenticado intenta enviar | Rechazo; no se crea alerta |
| F-02 | Usuario autenticado envía con GPS preciso y mapping único verificado | `received` y derivación a `assigned` |
| F-03 | Georef no responde | Se guarda; `national_review` |
| F-04 | Georef devuelve municipio pero mapping de localidad no verificado | `national_review`; no asignación aproximada |
| F-05 | Coordenada de baja precisión o manual | Revisión nacional salvo regla validada expresamente |
| F-06 | No existe comunidad activa para la zona | `national_review`, `routing_outcome=no_active_community` |
| F-07 | Destino recibe y confirma evento válido | `community_received` |
| F-08 | Destino no confirma | Reintentos; luego `national_review`; alerta preservada |
| F-09 | Vecino pulsa enviar dos veces | Un solo `incident_id` y una sola alerta |
| F-10 | El emisor reintenta después de perder respuesta HTTP | Respuesta idempotente; no duplicación |
| F-11 | Admin reasigna alerta | Mismo ID, evento de auditoría y confirmación del nuevo destino |
| F-12 | Destino anterior envía confirmación tardía | No cambia el destino actual |
| F-13 | Admin local intenta derivar a otra comunidad | Denegado; debe solicitar gestión nacional |
| F-14 | Comunidad marca resuelto | `resolved` y auditoría |
| F-15 | Reapertura autorizada | Mismo ID y nuevo evento de estado |
| F-16 | Admin intenta eliminar auditoría | Denegado incluso para roles de administración de app |

## 7. Matriz de pruebas de seguridad y privacidad

| ID | Prueba | Resultado esperado |
|---|---|---|
| S-01 | Firma ES256 inválida | Rechazo sin persistencia de negocio |
| S-02 | Hash del cuerpo no coincide | Rechazo |
| S-03 | `iss` desconocido o clave revocada | Rechazo |
| S-04 | Audiencia o propósito incorrecto | Rechazo |
| S-05 | Token expirado o emitido fuera de ventana | Rechazo |
| S-06 | Repetición del mismo `jti` | Rechazo de replay |
| S-07 | Mismo `incident_id` con payload distinto | Conflicto; nunca sobrescribir expediente |
| S-08 | Dos entregas concurrentes del mismo incidente | Una fila lógica; ambas respuestas coherentes |
| S-09 | Vecino de comunidad A consulta alerta de B | Denegado |
| S-10 | Admin local intenta leer correo nacional | Denegado |
| S-11 | API pública solicita coordenadas exactas | Campo ausente; no solo oculto en interfaz |
| S-12 | Imagen con EXIF/GPS | Metadatos eliminados del derivado |
| S-13 | URL privada o referencia temporal en respuesta pública | No aparece |
| S-14 | Token de transferencia expirado, repetido o para otro destino | Rechazo |
| S-15 | Intento de escribir directamente evitando backend | Denegado por grants/RLS |
| S-16 | Logs y errores | No contienen email, token, coordenadas precisas ni URLs firmadas |
| S-17 | Reasignación concurrente a dos destinos | Una sola asignación vigente; conflicto auditado |
| S-18 | Destino revocado intenta confirmar | Rechazo |
| S-19 | Administrador intenta modificar auditoría append-only | Denegado |
| S-20 | Eliminación/retención | Expediente conforme a política; auditoría protegida |

## 8. Criterios de aceptación para una futura implementación

No se considera listo para producción hasta que:
- todas las pruebas F-01 a F-16 y S-01 a S-20 pasen en entorno aislado;
- haya pruebas automatizadas de concurrencia e idempotencia;
- la matriz RLS/Storage haya sido verificada con usuarios reales de prueba de cada ámbito;
- se haya probado recuperación de fallos y observabilidad del outbox;
- el mapa público se haya sometido a pruebas de filtración;
- estén aprobados aviso de privacidad, base jurídica, transferencias y retención;
- las correspondencias territoriales iniciales estén verificadas;
- exista rollback probado para cada migración.

## 9. Dependencias antes de implementar

- Aprobación legal del aviso, base jurídica y transferencias.
- Plazos de retención por comunidad y procedimiento de borrado.
- Proyecto Supabase nacional independiente confirmado y con capacidad autorizada.
- Contrato de confirmación de recepción/destino y eventos de estado firmado y versionado.
- Diseño físico de tablas, índices, triggers, RLS, Storage y funciones Edge.
- Plan de pruebas, staging y rollback.
- Autorización específica del usuario para ejecutar cambios productivos.

## 10. Estado

Este documento es una especificación. No implementa la máquina de estados ni ejecuta pruebas contra Supabase. No crea tablas, políticas, funciones, buckets, secretos, pantallas ni despliegues.
