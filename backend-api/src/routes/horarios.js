// Rutas de la entidad Horario: consultar, agregar y eliminar horarios de atención de un médico.

import { Router } from 'express';
import { exigirRol, manejar } from '../middleware/auth.js';
import * as servicio from '../services/horarios.js';
import * as v from '../validacion.js';

// Rutas para consultar, agregar y eliminar horarios de atención.
export function crearRutasDeHorarios({ autenticar }) {
  const router = Router();
  router.use(autenticar);

  // GET /horarios: agenda de un médico (el médico ve la suya).
  router.get('/', manejar(async (req, res) => {
    const consulta = req.usuario.rol === 'medico' && req.query.medicoId === undefined
      ? { ...req.query, medicoId: req.usuario.id }
      : req.query;
    res.json(await servicio.listarHorarios(req.usuario, consulta));
  }));

  // POST /horarios: agrega un horario de atención.
  router.post('/', exigirRol('medico', 'administrador'), manejar(async (req, res) => {
    res.status(201).json(await servicio.agregarHorario(req.usuario, req.body));
  }));

  // DELETE /horarios/:id: elimina un horario disponible.
  router.delete('/:id', exigirRol('medico', 'administrador'), manejar(async (req, res) => {
    res.json(await servicio.eliminarHorario(req.usuario, v.idDeRuta(req.params.id)));
  }));

  return router;
}
