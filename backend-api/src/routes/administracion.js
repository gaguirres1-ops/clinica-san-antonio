// Rutas de administración: reembolsos y el historial clínico de un paciente.
// Solo definen endpoints y delegan la lógica a los servicios.

import { Router } from 'express';
import { exigirRol, manejar } from '../middleware/auth.js';
import * as consulta from '../services/citasConsulta.js';
import * as reembolsos from '../services/reembolsos.js';
import * as v from '../validacion.js';

// Rutas de reembolsos (solo administrador).
export function crearRutasDeAdministracion() {
  const router = Router();

  // GET /reembolsos: lista las solicitudes de reembolso (administrador).
  router.get('/reembolsos', exigirRol('administrador'), manejar(async (req, res) => {
    res.json(await reembolsos.listarReembolsos(req.query));
  }));

  // POST /reembolsos/:id/aprobar: aprueba un reembolso (administrador).
  router.post('/reembolsos/:id/aprobar', exigirRol('administrador'), manejar(async (req, res) => {
    res.json(await reembolsos.aprobarReembolso(req.usuario, v.idDeRuta(req.params.id)));
  }));

  // GET /pacientes/:id/historial: diagnósticos previos de un paciente.
  router.get('/pacientes/:id/historial', manejar(async (req, res) => {
    res.json(await consulta.listarHistorialDelPaciente(req.usuario, v.idDeRuta(req.params.id), req.query));
  }));

  return router;
}
