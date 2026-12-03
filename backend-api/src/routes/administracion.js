import { Router } from 'express';
import { exigirRol, manejar } from '../middleware/auth.js';
import * as consulta from '../services/citasConsulta.js';
import * as reembolsos from '../services/reembolsos.js';
import * as v from '../validacion.js';

export function crearRutasDeAdministracion() {
  const router = Router();

  router.get('/reembolsos', exigirRol('administrador'), manejar(async (req, res) => {
    res.json(await reembolsos.listarReembolsos(req.query));
  }));

  router.post('/reembolsos/:id/aprobar', exigirRol('administrador'), manejar(async (req, res) => {
    res.json(await reembolsos.aprobarReembolso(req.usuario, v.idDeRuta(req.params.id)));
  }));

  router.get('/pacientes/:id/historial', manejar(async (req, res) => {
    res.json(await consulta.listarHistorialDelPaciente(req.usuario, v.idDeRuta(req.params.id), req.query));
  }));

  return router;
}
