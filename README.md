# RACAM VECINOS — Argentina Reporta

Aplicación independiente para registrar Partners, Vecinos y Radioaficionados.

## Funciones actuales
- Registro de Partner con validación de CUIT.
- Registro de Vecinos / Radioaficionados con validación de DNI.
- Los registros se guardan en Supabase con estado inicial `pending`.
- La información personal no se expone públicamente: las tablas tienen Row Level Security y no permiten lectura anónima.
- Denuncia Policial Online permanece visible y deshabilitada; no crea ni transmite denuncias.

## Infraestructura
- Frontend: Vercel, proyecto `racam-vecinos`.
- Código: este repositorio.
- Base de datos: proyecto Supabase independiente `RACAM VECINOS`, región São Paulo (`sa-east-1`).

## Pendiente antes de apertura pública completa
- Crear acceso administrativo autenticado para revisar y gestionar solicitudes.
- Configurar carga privada y controlada de documentación de Partners.
- Añadir protección anti-spam y política de privacidad / retención de datos.
- Probar el flujo completo con registros ficticios y revisar permisos.
- No se debe habilitar la sección de denuncias sin autorización expresa.

No se deben usar datos personales reales en pruebas.
