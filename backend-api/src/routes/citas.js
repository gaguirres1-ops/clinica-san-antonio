import { Router } from 'express';
import { exigirRol, manejar } from '../middleware/auth.js';
import * as consulta from '../services/citasConsulta.js';
import * as operaciones from '../services/citasOperaciones.js';
import * as v from '../validacion.js';

export function crearRutasDeCitas({ autenticar }) {
  const router = Router();
  router.use(autenticar);

  router.get('/', manejar(async (req, res) => {
    res.json(await consulta.listarCitas(req.usuario, req.query));
  }));

  router.post('/', exigirRol('paciente'), manejar(async (req, res) => {
    res.status(201).json(await operaciones.reservarCita(req.usuario, req.body));
  }));

  router.get('/:id', manejar(async (req, res) => {
    res.json(await consulta.obtenerCitaVisible(req.usuario, v.idDeRuta(req.params.id)));
  }));

  router.get('/:id/eventos', manejar(async (req, res) => {
    res.json(await consulta.listarEventos(req.usuario, v.idDeRuta(req.params.id)));
  }));

  router.get('/:id/medicos-compatibles', exigirRol('administrador'), manejar(async (req, res) => {
    res.json(await consulta.listarMedicosCompatibles(v.idDeRuta(req.params.id)));
  }));

  router.post('/:id/pago', exigirRol('paciente'), manejar(async (req, res) => {
    res.status(201).json(await operaciones.pagarCita(req.usuario, v.idDeRuta(req.params.id), req.body));
  }));

  router.post('/:id/cancelar', exigirRol('paciente', 'administrador'), manejar(async (req, res) => {
    res.json(await operaciones.cancelarCita(req.usuario, v.idDeRuta(req.params.id), req.body ?? {}));
  }));

  router.post('/:id/reprogramar', exigirRol('paciente'), manejar(async (req, res) => {
    res.json(await operaciones.reprogramarCita(req.usuario, v.idDeRuta(req.params.id), req.body));
  }));

  router.post('/:id/reasignar', exigirRol('administrador'), manejar(async (req, res) => {
    res.json(await operaciones.reasignarMedico(req.usuario, v.idDeRuta(req.params.id), req.body));
  }));

  router.post('/:id/diagnostico', exigirRol('medico'), manejar(async (req, res) => {
    res.status(201).json(await operaciones.registrarDiagnostico(req.usuario, v.idDeRuta(req.params.id), req.body));
  }));

  return router;
}
