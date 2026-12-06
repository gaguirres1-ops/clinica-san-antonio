// Rutas de la entidad Notificación: listar las del usuario y marcarlas como leídas.

import { Router } from 'express';
import { manejar } from '../middleware/auth.js';
import * as servicio from '../services/notificaciones.js';
import * as v from '../validacion.js';

// Rutas de notificaciones del usuario.
export function crearRutasDeNotificaciones({ autenticar }) {
  const router = Router();
  router.use(autenticar);

  // GET /notificaciones: lista las notificaciones del usuario.
  router.get('/', manejar(async (req, res) => {
    const paginas = v.paginacion(req.query, { limitePorDefecto: 50, limiteMaximo: 100 });
    res.json(await servicio.listarNotificaciones(req.usuario.id, {
      ...paginas,
      soloNoLeidas: v.booleanoDeConsulta(req.query.soloNoLeidas),
    }));
  }));

  // POST /notificaciones/leer-todas: marca todas como leídas.
  router.post('/leer-todas', manejar(async (req, res) => {
    res.json(await servicio.marcarTodasLeidas(req.usuario.id));
  }));

  // PATCH /notificaciones/:id/leida: marca una como leída.
  router.patch('/:id/leida', manejar(async (req, res) => {
    res.json(await servicio.marcarLeida(req.usuario.id, v.idDeRuta(req.params.id)));
  }));

  return router;
}
