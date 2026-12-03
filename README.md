# Clínica San Antonio

Sistema web de gestión de citas médicas con tres perfiles: **paciente**, **médico** y **administrador**.

## Estructura del repositorio

| Carpeta | Contenido |
|---|---|
| `frontend/` | Interfaz web (HTML, CSS y JavaScript sin dependencias). Consume la API con token JWT. |
| `backend-api/` | API REST activa en Node.js + Express. Se conecta a PostgreSQL en Supabase y se despliega en Render. |
| `database/` | Scripts SQL: `01_schema.sql` (tablas y restricciones), `02_seed.sql` (datos de ejemplo) y `03_pruebas_restricciones.sql` (pruebas de las restricciones). |

Archivos de la raíz: `render.yaml` (despliegue de la API en Render) y `vercel.json` (despliegue del frontend en Vercel).

## URLs de producción

- API (Render): <https://clinica-san-antonio-api.onrender.com> · comprobación: `/health`
- Frontend (Vercel): <https://clinica-san-antonio-frontend.vercel.app>; debe estar incluido en `CORS_ORIGIN` de Render.

El plan gratis de Render duerme tras unos 15 minutos sin uso: la primera respuesta puede tardar hasta un minuto.

## Ejecutar en local (Windows)

Requisitos: Node.js 20 o superior y una base PostgreSQL de Supabase ya cargada con los scripts de `database/`.

1. API:

   ```powershell
   cd backend-api
   copy .env.example .env      # completar DATABASE_URL y JWT_SECRET
   npm install
   npm run dev                 # http://localhost:3000
   ```

2. Frontend (en otra terminal, puerto 5500 para que coincida con `CORS_ORIGIN`):

   ```powershell
   cd frontend
   python -m http.server 5500  # o: npx http-server -p 5500
   ```

   Abrir <http://localhost:5500>. Sin sesión redirige a `login.html`. En local el frontend usa `http://localhost:3000`; en cualquier otro dominio usa la API de Render (`frontend/js/config.js`).

Pruebas de la API: `npm test` y `npm run smoke` dentro de `backend-api/` (crean datos temporales en la base). El contrato completo de los endpoints está en `backend-api/README.md`.

## Cuentas de demostración

Los usuarios (paciente, médico y administrador) están en `database/02_seed.sql`. Las contraseñas de demostración no se publican en el repositorio.
