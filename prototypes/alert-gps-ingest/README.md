# Prototipo local ALERTA GPS — verificador de aserción

**Solo laboratorio local. No desplegar. No conecta a Supabase, Vercel, Storage ni red.**

## Requisitos

- Node.js 20 o superior.
- No requiere paquetes npm ni instalación de dependencias.
- Los pares de claves ES256 se generan efímeramente durante los tests.
- No se guardan claves privadas ni datos reales.

## Ejecutar

Desde esta carpeta:

```sh
node --test receiver.test.mjs
```

## Qué cubre

- Verificación de JWS compacto ES256 en formato JOSE P1363.
- Resolución de emisor y `kid` contra un registro simulado en memoria.
- Audiencia, propósito, versión y ventana temporal.
- SHA-256 base64url sobre bytes exactos del cuerpo HTTP.
- Rechazo de replay en un conjunto en memoria.
- Validación estructural mínima del incidente y límite de dos adjuntos.

## Qué NO hace

- No recibe solicitudes HTTP.
- No guarda incidentes ni recibos en PostgreSQL.
- No ofrece transacciones reales ni protección concurrente/durable de JTI.
- No implementa outbox, enrutamiento territorial, administración ni mapa.
- No descarga, inspecciona, almacena ni publica fotografías.
- No sustituye validación legal, revisión de seguridad ni pruebas de integración.
- No debe copiarse directamente como Edge Function productiva.

El `Set` de JTI es solo un doble de prueba en memoria. En producción, consumo de JTI, recibo e incidente deben ser atómicos en la base de datos. El código devuelve únicamente identificadores y estado técnico; nunca devuelve el payload ni coordenadas.

## Estado de verificación

**Ejecución verificada en GitHub Actions:** Node.js v22.23.5, `node --test prototypes/alert-gps-ingest/receiver.test.mjs`, **17 pruebas aprobadas y 0 fallidas** (incluye aislamiento de `kid` entre comunidades y rotación con solapamiento/revocación).. La suite se ejecuta en un job independiente, sin conexión a Supabase, sin red de aplicación y con pares ES256 efímeros generados durante los tests.

La suite cubre únicamente el verificador local y sus validaciones criptográficas/estructurales. No demuestra seguridad integral, concurrencia, persistencia transaccional, inspección binaria de imágenes ni funcionamiento productivo. El resto de la integración sigue pendiente.
