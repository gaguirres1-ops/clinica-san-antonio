# Clínica San Antonio

Sistema web de gestión de citas médicas para tres perfiles: paciente, médico y administrador. Permite reservar, pagar, reprogramar y cancelar citas, registrar diagnósticos y administrar las agendas de atención.

## Estructura

- `frontend/`: interfaz web. Se despliega en Vercel (`vercel.json`).
- `backend-api/`: API REST. Se despliega en Render (`render.yaml`).
- `database/`: scripts SQL de la base de datos.

## Tecnologías

- Frontend: HTML, CSS y JavaScript sin frameworks (módulos ES).
- Backend: Node.js 20 o superior con Express, autenticación con JWT.
- Base de datos: PostgreSQL (Supabase).

## Base de datos

Ejecutar en este orden sobre una base PostgreSQL vacía:

1. `database/01_schema.sql`: tablas y restricciones.
2. `database/02_seed.sql`: datos de ejemplo.

## Backend en local

```
cd backend-api
copy .env.example .env
npm install
npm start
```

Antes de iniciar, completar `DATABASE_URL` y `JWT_SECRET` en `.env`. La API queda en `http://localhost:3000` y responde en `/health`.

## Frontend en local

Servir la carpeta `frontend/` en el puerto 5500, por ejemplo con `python -m http.server 5500`, y abrir `http://localhost:5500`.
