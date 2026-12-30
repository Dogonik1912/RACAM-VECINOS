# ALERTA GPS M001 V2 — pruebas SQL aisladas

Este test se ejecuta contra un PostgreSQL 17 efímero creado por GitHub Actions.
No usa Supabase, Vercel, datos reales, buckets, secretos ni el proyecto Tafí.

Cobertura:
- aceptación inicial;
- reintento con JTI nueva y mismo incidente/hash;
- replay con JTI consumida;
- conflicto de idempotencia con hash distinto;
- aislamiento de mismo UUID entre emisores;
- emisor suspendido;
- ausencia de permisos directos de escritura para service_role;\n- concurrencia real de dos sesiones independientes (un accepted, un duplicate, un incidente/evento, dos recibos y dos JTIs);
- denegación a anon/authenticated y control de FK compuesta del recibo.

Límites:
- no prueba concurrencia sostenida de muchas sesiones ni carga distribuida;
- prueba rollback con un fallo inyectado en la inserción del evento, pero no ante fallos en cada instrucción;
- no prueba Data API/exposición de schemas en Supabase;
- no prueba propietario/roles efectivos del proyecto Supabase;
- no prueba Edge Function, firma JOSE, almacenamiento, adjuntos, mapa ni enrutamiento territorial.

La workflow es un smoke test de diseño, no una certificación de seguridad ni autorización para ejecutar M001 en producción.
