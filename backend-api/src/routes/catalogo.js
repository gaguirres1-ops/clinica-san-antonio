// Rutas públicas del catálogo: especialidades, médicos y la agenda de cada médico.
// Solo definen endpoints y delegan la lógica a los servicios.

import { Router } from 'express';
import { manejar } from '../middleware/auth.js';
import * as catalogo from '../services/catalogo.js';
import * as horarios from '../services/horarios.js';
import * as v from '../validacion.js';

// Rutas de especialidades, médicos y sus horarios.
export function crearRutasDeCatalogo() {
  const router = Router();

  // GET /especialidades: lista las especialidades.
  router.get('/especialidades', manejar(async (_req, res) => {
    res.json({ datos: await catalogo.listarEspecialidades() });
  }));

  // GET /medicos: lista los médicos activos.
  router.get('/medicos', manejar(async (req, res) => {
    const especialidadId = v.entero(req.query.especialidadId, { campo: 'especialidadId', etiqueta: 'La especialidad', opcional: true });
    const incluirInactivos = v.booleanoDeConsulta(req.query.incluirInactivos) && req.usuario.rol === 'administrador';
    res.json({ datos: await catalogo.listarMedicos({ especialidadId, incluirInactivos }) });
  }));

  // GET /medicos/:id: devuelve un médico.
  router.get('/medicos/:id', manejar(async (req, res) => {
    const incluirInactivos = req.usuario.rol === 'administrador';
    res.json(await catalogo.obtenerMedico(v.idDeRuta(req.params.id), { incluirInactivos }));
  }));

  // GET /medicos/:id/horarios: agenda del médico por rango de fechas.
  router.get('/medicos/:id/horarios', manejar(async (req, res) => {
    res.json(await horarios.listarHorarios(req.usuario, { ...req.query, medicoId: v.idDeRuta(req.params.id) }));
  }));

  return router;
}
