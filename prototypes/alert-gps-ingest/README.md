# Prototipo local ALERTA GPS — verificador y límite HTTP

**Solo laboratorio local. No desplegar. No conecta a Supabase, Vercel, Storage ni red de aplicación.**

## Requisitos

- Node.js 20 o superior.
- No requiere paquetes npm ni instalación de dependencias.
- Los pares de claves ES256 de las pruebas se generan efímeramente.
- No se guardan claves privadas ni datos reales.

## Ejecutar

Desde la raíz del repositorio:

```sh
node --test prototypes/alert-gps-ingest/*.test.mjs
```

## Qué cubre

- Verificación de JWS compacto ES256 en formato JOSE P1363.
- Resolución de emisor y `kid` contra un registro simulado en memoria.
- Audiencia, propósito, versión y ventana temporal.
- SHA-256 base64url sobre bytes exactos del cuerpo HTTP.
- Rechazo de replay en un conjunto en memoria.
- Validación estructural mínima del incidente y límite de dos adjuntos.
- Límite HTTP: solo POST, Content-Type JSON, cabecera Authorization acotada y cuerpo máximo de 256 KiB.
- Respuestas de error genéricas que no reflejan el contenido enviado.

## Límite importante del adaptador HTTP

`http-boundary.mjs` es una frontera de transporte de laboratorio. Si la solicitud supera la verificación criptográfica, responde deliberadamente **503 temporary_failure**: no confirma recepción porque no existe una reclamación durable de JTI, recibo ni persistencia transaccional conectada. No es un receptor productivo ni debe conectarse a clientes reales.

## Qué NO hace

- No persiste incidentes ni recibos en PostgreSQL.
- No ofrece transacciones reales ni protección concurrente/durable de JTI.
- No implementa outbox, enrutamiento territorial, administración ni mapa.
- No descarga, inspecciona, almacena ni publica fotografías.
- No sustituye validación legal, revisión de seguridad ni pruebas integrales.
- No debe copiarse directamente como Edge Function productiva.

El `Set` de JTI es solo un doble de prueba en memoria. En producción, consumo de JTI, recibo e incidente deben ser atómicos en la base de datos. Nunca se devuelve el payload ni las coordenadas.

## Alcance de las pruebas

Las pruebas del verificador y de la frontera HTTP se ejecutan en GitHub Actions sin conexión a Supabase ni servicios externos. Una suite aprobada solo valida esos casos locales; no demuestra seguridad integral, concurrencia, persistencia, inspección binaria de imágenes ni funcionamiento productivo. El resto de la integración sigue pendiente.


## Adaptador experimental Deno / Supabase Edge

Se añadieron `receiver.deno.ts`, `edge-handler.ts` y `edge-handler.test.ts` como prototipo independiente basado en Web Crypto y APIs web estándar (`Request`, `Response`, streams). El adaptador mantiene el límite de 256 KiB como valor provisional de laboratorio, valida el JWS ES256, los claims, el hash exacto del cuerpo y la estructura de payload.

La solicitud válida termina deliberadamente en **503 temporary_failure** con `Retry-After: 30`: no existe todavía reclamación durable de JTI, recibo ni transacción de persistencia. No aceptar incidentes ni usar clientes reales.

La suite Deno ejecuta este adaptador con una aserción sintética firmada por Node.js. Esto prueba la compatibilidad del código con Deno y la frontera HTTP simulada; **no** equivale a ejecutar Supabase Edge Runtime. La validación de paridad del runtime gestionado requiere una prueba local con Supabase CLI y Docker o entorno equivalente, sin enlazar ni desplegar a proyectos RACAM.

La implementación Deno copia los bytes a `ArrayBuffer` propio antes de pasarlos a Web Crypto para cumplir el contrato `BufferSource` de TypeScript/Deno 2, sin asumir que `Uint8Array.buffer` sea un `ArrayBuffer` y no un `SharedArrayBuffer`.

## Verificador experimental de grants entre comunidades

`transfer-grant.deno.ts` valida la firma ES256 compacta, la clave pública/kid, issuer, audiencia exacta del destino, propósito, contrato 1.0.0, ventana temporal máxima de 120 segundos, scopes permitidos y lista de hasta dos adjuntos. `transfer-grant.deno.test.ts` usa claves efímeras y prueba casos positivos y negativos, sin red ni secretos.

Ejecutar localmente:

```sh
deno test prototypes/alert-gps-ingest/transfer-grant.deno.test.ts
```

**Límite crítico:** el verificador solo demuestra integridad criptográfica y forma del grant. No consume JTI de forma durable, no consulta introspección nacional, no confirma que la asignación siga vigente y no descarga ni entrega datos. No debe conectarse a endpoints ni utilizarse como servicio productivo hasta implementar esas comprobaciones transaccionales y el contrato completo de transferencia.


## Orquestación experimental de autorización de transferencia

`transfer-authorization.deno.ts` agrega la secuencia fail-closed entre el verificador del grant, la prueba firmada del destino, la introspección nacional en línea y una operación de consumo atómico provista por el adaptador de persistencia. El resultado solo devuelve contexto de autorización mínimo; no devuelve descripción, coordenadas, identidad ni binarios.

La interfaz `claimAuthorizationAtomically` es un contrato obligatorio del adaptador: debe ejecutarse en una única transacción PostgreSQL, volver a comprobar la asignación/destino/versión vigentes y reclamar de forma única tanto el JTI del grant como el JTI de la prueba del destino. Si hay replay, reasignación concurrente, revocación, error de red o error de base de datos, se deniega la autorización. No se usa caché como fallback de introspección.

Las pruebas usan dependencias simuladas para comprobar orden, rechazo de introspección fuera de línea, versión/destino revocados o antiguos, sustitución de destino y fallos del claim atómico. **No prueban PostgreSQL real, durabilidad ni concurrencia entre procesos**. El adaptador de persistencia aún no existe; el receptor HTTP continúa respondiendo 503 y no entrega datos. CI específico: `.github/workflows/alert-gps-transfer-authorization.yml`.


## Persistencia transaccional experimental para grants de transferencia

El borrador `docs/sql-drafts/0003_alert_gps_transfer_authorization_REVISED_DRAFT.sql` define tablas privadas para asignación vigente, grants y consumo de JTIs, más la RPC `claim_transfer_authorization_v1`. La RPC bloquea la fila de asignación y la fila del grant, valida destino/versión/expiración/revocación y reclama los dos JTIs en una única sentencia. Si cualquiera está repetido, lanza una excepción para revertir ambos claims.

La prueba `tests/sql/alert-gps-transfer-authorization.test.sql` corre después del M001 draft en un PostgreSQL 17 efímero. Comprueba aceptación, replay sin claim parcial, versión antigua, asignación inactiva, grant revocado y grant expirado. CI: workflow M001 V2.

**Límites:** esto sigue siendo un borrador SQL aislado. No es migración, no fue ejecutado en Supabase remoto, no prueba aún carreras concurrentes de reasignación contra transferencia ni está conectado al endpoint Deno. La función consume los JTIs, pero el servicio debe seguir validando ES256 y consultar introspección online antes de invocarla. El receptor HTTP permanece 503.


## Adaptador experimental de recepción durable

`receive-alert-rpc.deno.ts` adapta el resultado criptográfico mínimo a la RPC transaccional `alert_gps_private.receive_alert_v1`. La frontera HTTP solo llama a esa operación si se inyecta `receiveDurably`; sin ella, ante error de transporte o respuesta desconocida conserva HTTP **503**. Solo devuelve aceptación después de recibir el código confirmado por la transacción (`accepted`); los reintentos idénticos se responden como `duplicate` y los conflictos/replays no se aceptan.

La llamada contiene exactamente emisor, `incident_id`, JTI, hash SHA-256 en formato `bytea` y categoría. No transmite descripción, coordenadas, territorio, identidad ni metadatos/rutas de adjuntos. El borrador SQL M001 persiste únicamente el hash, la categoría y los registros técnicos mínimos; el expediente privado sigue fuera de Nación.

**Bloqueos antes de usarlo:** el cliente Supabase de servidor invoca el shim `public.receive_alert_v1`, ejecutado solo por `service_role`; el shim es `SECURITY INVOKER` y delega en la función `SECURITY DEFINER` del schema privado, que no necesita exponerse en PostgREST. Hay que resolver de forma segura la disponibilidad de la RPC, configurar el registro de claves y emisores, probar la transacción real en staging aislado y revisar RLS/permisos. Este adaptador no construye el cliente ni lee secretos, y no está conectado a ningún proyecto Supabase. El smoke de Supabase Edge continúa comprobando 503 cuando no se inyecta persistencia. No ejecutar los borradores SQL en proyectos alojados.


## Registro de claves públicas por emisor

`issuer-key-registry-rpc.deno.ts` consume `public.get_alert_gps_issuer_keys_v1` para recuperar únicamente el registro público del emisor solicitado. La RPC es `SECURITY INVOKER`, usa `search_path` fijo, consulta tablas del esquema privado con permisos de lectura del backend y solo es ejecutable por `service_role`. No requiere exponer `alert_gps_private` en PostgREST. Devuelve JWK público P-256, estado de comunidad, vigencia y revocación; nunca material privado de claves. La carga rechaza campos inesperados, errores RPC y respuestas con emisores ajenos. El SQL y las pruebas siguen siendo borradores/CI aislado: no se aplicaron a Supabase remoto.


## Composición del runtime por emisor

`edge-runtime.deno.ts` compone la carga acotada de claves públicas del emisor con la frontera HTTP y la transacción durable. El claim `iss` se decodifica únicamente como pista para consultar una sola comunidad; no se considera autenticado hasta que `receiver.deno.ts` verifica la firma ES256, audiencia, propósito, vigencia, hash y estructura del evento. Si la consulta de claves falla, devuelve 503 y no intenta persistir. La escritura durable solo ocurre después de completar la verificación. El runtime aún es un componente de laboratorio: falta conectarlo al entrypoint real de Supabase Edge, configurar secretos y validar el SQL en un entorno aislado autorizado.


`alert-gps-runtime.deno.ts` une ambos adaptadores RPC en una sola fábrica: primero consulta el conjunto de claves públicas del emisor, después valida el JWS y el cuerpo, y solo entonces permite invocar la transacción atómica de recepción. Las pruebas comprueban que una firma inválida nunca alcanza la RPC de escritura. Sigue siendo un runtime de laboratorio sin cliente/secretos reales ni despliegue.
