import { Router } from 'express';
import { manejar } from '../middleware/auth.js';
import * as servicio from '../services/auth.js';

export function crearRutasDeAuth({ autenticar, limitadorDeLogin, configuracion }) {
  const router = Router();

  router.post('/login', limitadorDeLogin, manejar(async (req, res) => {
    res.json(await servicio.iniciarSesion(req.body, configuracion.jwtSecret));
  }));

  router.get('/me', autenticar, manejar(async (req, res) => {
    res.json({ usuario: await servicio.obtenerPerfil(req.usuario.id) });
  }));

  router.post('/registro', manejar(async (req, res) => {
    servicio.exigirRegistroHabilitado(configuracion.registroHabilitado);
    res.status(201).json(await servicio.registrarPaciente(req.body, configuracion.jwtSecret));
  }));

  return router;
}
