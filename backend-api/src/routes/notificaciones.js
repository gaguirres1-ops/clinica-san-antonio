import { Router } from 'express';
import { manejar } from '../middleware/auth.js';
import * as servicio from '../services/notificaciones.js';
import * as v from '../validacion.js';

export function crearRutasDeNotificaciones({ autenticar }) {
  const router = Router();
  router.use(autenticar);

  router.get('/', manejar(async (req, res) => {
    const paginas = v.paginacion(req.query, { limitePorDefecto: 50, limiteMaximo: 100 });
    res.json(await servicio.listarNotificaciones(req.usuario.id, {
      ...paginas,
      soloNoLeidas: v.booleanoDeConsulta(req.query.soloNoLeidas),
    }));
  }));

  router.post('/leer-todas', manejar(async (req, res) => {
    res.json(await servicio.marcarTodasLeidas(req.usuario.id));
  }));

  router.patch('/:id/leida', manejar(async (req, res) => {
    res.json(await servicio.marcarLeida(req.usuario.id, v.idDeRuta(req.params.id)));
  }));

  return router;
}
