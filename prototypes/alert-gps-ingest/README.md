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

**Ejecución local realizada:** Node.js v22.16.0, `node --test receiver.test.mjs`, 7 pruebas aprobadas y 0 fallidas. Se detectó y corrigió un error en la importación de la clave pública JWK para la verificación ES256; el test de firma válida y el resto de la suite pasaron después de la corrección. La prueba se ejecutó sin red, sin Supabase y con un par ES256 efímero generado durante el test.

Este resultado cubre únicamente las siete pruebas unitarias incluidas. No demuestra seguridad integral, concurrencia, persistencia transaccional ni funcionamiento productivo.
