// Rutas de acceso: inicio de sesión, perfil del usuario autenticado y registro de pacientes.
// Solo definen endpoints y delegan la lógica a services/auth.js.

import { Router } from 'express';
import { manejar } from '../middleware/auth.js';
import * as servicio from '../services/auth.js';

// Rutas de login, perfil y registro.
export function crearRutasDeAuth({ autenticar, limitadorDeLogin, configuracion }) {
  const router = Router();

  // POST /auth/login: valida DNI y contraseña y devuelve el token JWT.
  router.post('/login', limitadorDeLogin, manejar(async (req, res) => {
    res.json(await servicio.iniciarSesion(req.body, configuracion.jwtSecret));
  }));

  // GET /auth/me: devuelve el perfil del token.
  router.get('/me', autenticar, manejar(async (req, res) => {
    res.json({ usuario: await servicio.obtenerPerfil(req.usuario.id) });
  }));

  // POST /auth/registro: crea un paciente (solo si el registro está habilitado).
  router.post('/registro', manejar(async (req, res) => {
    servicio.exigirRegistroHabilitado(configuracion.registroHabilitado);
    res.status(201).json(await servicio.registrarPaciente(req.body, configuracion.jwtSecret));
  }));

  return router;
}
