# ALERTA GPS — plan de compatibilidad criptográfica Deno / Supabase Edge v1

Fecha: 30 de diciembre de 2026  
Estado: especificación de pruebas; no es implementación ni aprobación de producción.

## Objetivo

Cerrar la brecha entre el verificador de laboratorio actual (Node.js node:crypto) y el runtime Deno utilizado por Supabase Edge Functions. La compatibilidad no se presume por compartir Web Crypto: debe probarse en el runtime fijado que se vaya a desplegar.

Este documento no crea una Edge Function, no accede a Supabase y no habilita el receptor.

## Decisión de implementación

La futura adaptación Deno debe usar exclusivamente Web Crypto para importar la JWK pública EC P-256 y verificar ECDSA/SHA-256. Debe conservar el contrato JWS compacto ES256 y no aceptar claves entregadas por el solicitante.

- Importación esperada: crypto.subtle.importKey("jwk", publicJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]).
- Verificación esperada: crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, signature, signingInput).
- signingInput son los bytes ASCII exactos de encodedHeader + "." + encodedClaims.
- La firma ES256 JOSE del JWS compacto es exactamente 64 bytes: R de 32 bytes seguido de S de 32 bytes, sin envoltura ASN.1 DER.
- Antes de importar, validar allowlist exacta de miembros JWK crv,kty,x,y, kty=EC, crv=P-256, Base64url canónico y coordenadas de 32 bytes. Rechazar d, miembros adicionales y material remoto.
- La JWK debe resolverse por iss + kid dentro del registro confiable del emisor. Nunca buscar kid globalmente ni aceptar jku, x5u, jwk o x5c en el encabezado.
- Comparar SHA-256 del cuerpo HTTP crudo antes de parsear JSON; no reconstruir JSON para calcular el hash.

La implementación deberá confirmar empíricamente el formato de firma esperado por Web Crypto en la versión exacta de Deno/Supabase Edge. Si el runtime difiere, no introducir conversiones DER/P1363 improvisadas: agregar vectores explícitos y una conversión revisada y testeada, o detener la integración.

## Matriz mínima de aceptación en Deno

| Grupo | Caso | Resultado esperado |
|---|---|---|
| Firma | Vector ES256 P-256 válido generado fuera del runtime | Aceptar |
| Firma | Un bit de firma alterado | Rechazar |
| Firma | Firma DER en vez de JOSE 64 bytes | Rechazar |
| Firma | Firma de otra clave | Rechazar |
| JWK | Clave pública P-256 válida | Importar y verificar |
| JWK | Campo privado d | Rechazar antes de importar |
| JWK | Curva distinta, campo extra o coordenadas no canónicas | Rechazar |
| JWK | Punto fuera de la curva | Importación/verificación debe fallar |
| Registro | Mismo kid en dos emisores | Resolver solo dentro de iss |
| Ciclo de vida | Clave aún no vigente, expirada o revocada | Rechazar |
| Rotación | Dos claves válidas durante solapamiento | Aceptar ambas dentro de sus ventanas |
| Revocación | Clave retirada/revocada | Rechazar inmediatamente, incluso si está en caché |
| Claims | iss, aud, purpose, schema_version incorrectos o claims extra | Rechazar |
| Tiempo | exp <= iat, duración mayor a 120 s o reloj fuera de tolerancia | Rechazar |
| Replay | JTI repetida | Rechazar mediante almacenamiento durable/atómico; un Set local no basta |
| Hash | Cuerpo alterado, whitespace distinto o bytes UTF-8 distintos | Rechazar |
| HTTP | Método, content-type, autorización duplicada y límites de tamaño inválidos | Rechazar sin reflejar datos |
| Privacidad | Logs, errores y respuesta | No incluir JWS, PII, body, coordenadas ni referencias privadas |

## Vectores cruzados

1. Generar un par P-256 efímero y un request sintético en Node.js.
2. Guardar solo fixtures públicos sintéticos: JWK pública, encabezado, claims, bytes exactos del body, firma JOSE y resultado esperado. No incluir clave privada.
3. Verificar el mismo vector en Node.js y Deno; ambos deben aceptar/rechazar idénticamente.
4. Generar un segundo vector firmado desde Deno y verificarlo desde Node.js, para comprobar interoperabilidad bidireccional.
5. Incluir fixtures negativos para DER, firma alterada, JWK privada, kid cruzado, revocación y hash incorrecto.
6. No usar reportes reales, identidades, ubicaciones reales ni claves de RACAM.

## Pruebas de Edge Function separadas

Las pruebas de Web Crypto no demuestran el comportamiento de una Edge Function desplegada. Antes de considerar integración:

- fijar y registrar versión de Deno/runtime y dependencias;
- ejecutar la suite dentro de Deno local con las mismas APIs;
- probar el adaptador HTTP con body streaming y límites;
- probar lectura del registro de claves, vigencia y revocación;
- demostrar invalidación de caché o ausencia de caché para revocaciones;
- probar que ninguna RPC se invoca antes de validar firma, hash, claims, emisor, clave y payload;
- probar fallos de Auth/DB y respuestas temporales sin confirmar recepción;
- demostrar que la RPC no es invocable desde roles de cliente;
- verificar logs sin tokens ni contenido privado.

## Separación entre criptografía y persistencia

Una firma válida no equivale a un reporte recibido. La recepción solo puede confirmarse después de una transacción durable y atómica que consuma JTI, aplique idempotencia por emisor + incident_id, registre recibo/incidente y cree el evento/outbox correspondiente. El prototipo actual con Set en memoria no satisface esa condición.

## Criterios de salida

La brecha Deno se considera cerrada solo si:

1. Todos los vectores cruzados pasan en Node.js y en la versión Deno fijada.
2. La suite HTTP de Edge pasa en runtime Deno.
3. Rotación y revocación se prueban contra el origen de claves real del entorno aislado, incluyendo caché.
4. Se demuestra la frontera de autorización entre Edge Function y RPC.
5. La revisión independiente acepta el diff y los resultados reproducibles.

Esto no autoriza producción. Persisten los bloqueos separados: entorno Supabase aislado, aceptación del rol M001 real, backups restaurables, aprobación legal/privacidad, almacenamiento privado y autorización explícita para migraciones/despliegue.

## Estado actual

- El verificador existente usa Node.js node:crypto; sus pruebas locales no son pruebas Deno.
- El receptor HTTP de laboratorio responde 503 temporary_failure incluso ante request criptográficamente válido porque no tiene persistencia durable.
- No se creó ni desplegó Edge Function.
- No se ejecutó SQL ni se modificó Supabase, Vercel o RACAM VECINOS — Tafí del Valle.

## Resultado de laboratorio Deno 2 y compatibilidad cruzada

Fecha de ejecución: 2026-12-30. Runtime instalado por CI: Deno 2.9.10.

- Suite Web Crypto: 5 pruebas aprobadas inicialmente (ES256 P-256, firma JOSE de 64 bytes, importación de JWK pública, rechazo de alteraciones y validación estricta de claves).
- Se agregaron vectores efímeros generados en cada ejecución para probar interoperabilidad bidireccional:
  - Node.js firma un JWS ES256 y Deno Web Crypto verifica la firma y reproduce SHA-256 del cuerpo.
  - Deno Web Crypto firma un JWS ES256 y el verificador Node.js existente valida firma, claims, hash y estructura del payload.
- Resultado final del workflow: SUCCESS. Ejecución GitHub Actions: 52842383410.
- Las claves son efímeras y los cuerpos son datos sintéticos; los vectores se guardan solo en `/tmp` durante el job. No se usan secretos, Supabase, Vercel, Storage ni datos reales.
- Se normaliza la JWK pública a los cuatro campos criptográficos `kty`, `crv`, `x`, `y` para el registro del verificador Node; los metadatos opcionales de exportación Web Crypto se aceptan solo en la prueba Deno bajo allowlist explícita.

### Alcance de esta aprobación

La prueba demuestra interoperabilidad criptográfica de laboratorio entre Node.js y Web Crypto de Deno 2 para el perfil ES256/P-256 y el formato JOSE P1363, además de verificación del hash del cuerpo en ambos sentidos. **No** demuestra todavía ejecución dentro del runtime gestionado de Supabase Edge, compatibilidad con su adaptador HTTP real, persistencia atómica de JTI/recibos/incidentes, permisos/RLS, manejo de adjuntos, ni seguridad operacional. No habilita despliegue ni ejecución de migraciones. La rama continúa separada de `main`.


## Adaptador HTTP Deno Edge — resultado de laboratorio

Ejecución GitHub Actions: 52843664598 — **SUCCESS** (Deno 2.9.10).

- 6/6 pruebas Web Crypto y verificación Node.js → Deno aprobadas.
- 5/5 pruebas del adaptador HTTP Deno aprobadas.
- El adaptador usa APIs estándar `Request`, `Response`, streams y `crypto.subtle`; los bytes se copian a `ArrayBuffer` propio para satisfacer el tipo `BufferSource` de Deno 2.
- La suite ejercita método HTTP, Content-Type, autorización ausente/combinada, límite de cuerpo y una aserción sintética firmada por Node.js.
- La solicitud sintética válida es verificada criptográficamente y el adaptador responde 503 `temporary_failure` con `Retry-After: 30`, confirmando que no finge persistencia.

**Alcance:** esta ejecución se realizó con Deno 2.9.10 en GitHub Actions. No ejecutó el contenedor/Edge Runtime de Supabase, ni la CLI de Supabase, ni conectó a un proyecto RACAM. El adaptador sigue siendo laboratorio: el registro JTI es efímero, no hay transacción de base de datos, recibos, adjuntos ni enrutamiento. No habilita despliegue.


## Segunda ronda de aceptación del receptor Deno (2026-12-30)

Commit probado: `7406b70c379eaed41673bf05cefb68c526c9b9a7`.
Workflow: `52844751233` — SUCCESS en GitHub Actions con Deno 2.9.10.

Resultados:
- 6 pruebas Web Crypto / formato ES256, incluida verificación de vector Node.js.
- 5 pruebas del adaptador HTTP: método, Content-Type, autorización ausente/mezclada, límite streaming y respuesta 503 deliberada ante request válido sin persistencia.
- 6 pruebas del receptor Deno: verificación válida, repetición JTI dentro del conjunto suministrado, alteración del cuerpo/hash, revocación de clave, emisor inactivo, cuerpo sobredimensionado y aserciones malformadas.
- Firma Deno verificada por el receptor Node.js.
- Todas las etapas del job y limpieza finalizaron SUCCESS.

Se corrigió un error de tipado en el test de revocación, tipando explícitamente el registro de claves como mapa mutable. La implementación del receptor no necesitó cambiar para ese arreglo.

### Límite de lo demostrado

La suite ejecuta el código bajo Deno 2.9.10 en GitHub Actions, usando APIs web estándar y objetos `Request` / `Response`. No es todavía una prueba dentro de la imagen/servidor gestionado de Supabase Edge Runtime ni dentro de una función desplegada. Tampoco hay persistencia transaccional, replay protection durable, autenticación de usuario final, adjuntos, routing territorial ni mapa público conectados. El 503 deliberado continúa siendo obligatorio para requests válidos hasta que la recepción atómica esté implementada y revisada.


## Supabase Edge Runtime local — primera aceptación de integración (2026-12-30)

Commit probado: `5731b32e5a7cd456014f3f62ea9a4ed2108d015c`.  
Workflow: [52845773987](https://github.com/Dogonik1912/RACAM-VECINOS/actions/runs/52845773987) — **SUCCESS**.  
Job: `163590581899`. Imagen Edge Runtime descargada: `public.ecr.aws/supabase/edge-runtime:v1.83.0`.

Resultado observado en los logs:
- Se creó un proyecto Supabase local descartable y no vinculado.
- Se inició correctamente el stack local completo.
- La función `alert-gps-ingest` recibió una solicitud sintética firmada con JWS ES256.
- La función verificó la solicitud dentro del contenedor Supabase Edge Runtime y respondió exactamente HTTP 503 con `{"code":"temporary_failure"}`, que es la respuesta deliberada mientras no exista persistencia transaccional.
- La etapa de apagado detuvo correctamente el stack local.
- La ejecución completa y la limpieza finalizaron SUCCESS.

La configuración de prueba elimina el `config.jsonc` generado por la CLI porque tenía precedencia sobre `config.toml`; de ese modo se aplicó la configuración explícita de la función para esta prueba aislada.

### Alcance y límites

**Se confirma compatibilidad de ejecución del receptor/adaptador probado con el Supabase Edge Runtime local de la imagen indicada**, incluyendo verificación de una solicitud sintética válida y respuesta HTTP esperada. Esto cierra la incertidumbre previa sobre ejecutar solo bajo Deno estándar.

No demuestra comportamiento en una función desplegada/gestionada en la nube, persistencia atómica, protección durable contra replay, permisos/RLS, integración con Auth o Storage, procesamiento de adjuntos, routing territorial ni mapa público. No se usaron credenciales ni datos reales, no se vinculó el proyecto RACAM, no se ejecutó SQL, no se desplegó y no se modificó `main`. El receptor continúa sin confirmar recepción: 503 sigue siendo la respuesta correcta hasta implementar y revisar la transacción durable.


## Ampliación de pruebas negativas del receptor Deno (2026-12-30)

Commit probado: `85fe727ab3f04b902d1c07ae4133d884f739271f`.  
Workflow: [52846490828](https://github.com/Dogonik1912/RACAM-VECINOS/actions/runs/52846490828) — **SUCCESS** con Deno 2.9.10.

Se añadieron casos que firman solicitudes sintéticas válidas criptográficamente y verifican el rechazo de:
- Tres adjuntos aunque firma y hash sean correctos (máximo permitido: dos).
- Campos adicionales no incluidos en el contrato y marcas temporales inválidas.
- Claves fuera de las ventanas `notBefore` / `notAfter`.
- Firma ES256 alterada.

La clave privada de prueba se genera aleatoriamente en cada ejecución y solo se escribe en un fixture temporal de `/tmp` para firmar los casos negativos; no se incorpora al repositorio ni se publica como artefacto. No es una clave RACAM. El receptor solo utiliza la JWK pública.

Las suites Web Crypto (6), frontera HTTP (5), controles del receptor (10), firma Deno y verificación cruzada finalizaron SUCCESS. Un intento intermedio falló por un error de sintaxis en el helper Base64url de los tests; se corrigió y la ejecución final completa pasó.

Este resultado amplía la cobertura del prototipo. No cambia el límite operativo: no hay persistencia durable ni recepción confirmada; HTTP 503 sigue siendo obligatorio.
