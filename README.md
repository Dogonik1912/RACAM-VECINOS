# RACAM VECINOS — Argentina Reporta

Aplicación independiente para registrar Partners, Vecinos y Radioaficionados.

## Funciones disponibles
- Registro de Partner con validación de CUIT (incluye dígito verificador).
- Registro de Vecinos / Radioaficionados con validación de DNI.
- Envío mediante Supabase Edge Function con validación del lado servidor y límite de 5 intentos por IP hash en una hora.
- Los registros se guardan con estado inicial `pending`.
- Las tablas tienen Row Level Security; no hay lectura pública de datos personales.
- Denuncia Policial Online permanece visible y deshabilitada; no crea ni transmite denuncias.

## Infraestructura
- Frontend: Vercel, proyecto `racam-vecinos`.
- Código: este repositorio.
- Base de datos: Supabase independiente `RACAM VECINOS`, región São Paulo (`sa-east-1`).
- Edge Function: `register`.

## Pendiente antes de apertura completa
- Acceso administrativo autenticado para revisar y gestionar solicitudes.
- Carga privada y controlada de documentación de Partners.
- Política de privacidad, retención y procedimiento para solicitudes de acceso/eliminación.
- Pruebas integrales de los envíos en producción con datos ficticios.
- No habilitar la sección de denuncias sin autorización expresa.

No utilizar datos personales reales en pruebas.
