// Rutas de la entidad Cita: consulta, reserva, pago, cancelación, reprogramación,
// reasignación de médico y diagnóstico. Cada endpoint indica qué roles pueden usarlo.

import { Router } from 'express';
import { exigirRol, manejar } from '../middleware/auth.js';
import * as consulta from '../services/citasConsulta.js';
import * as operaciones from '../services/citasOperaciones.js';
import * as v from '../validacion.js';

// Rutas de citas: consulta, reserva, pago, cancelación, reprogramación, reasignación y diagnóstico.
export function crearRutasDeCitas({ autenticar }) {
  const router = Router();
  router.use(autenticar);

  // GET /citas: lista las citas del usuario con filtros.
  router.get('/', manejar(async (req, res) => {
    res.json(await consulta.listarCitas(req.usuario, req.query));
  }));

  // POST /citas: reserva una cita (paciente).
  router.post('/', exigirRol('paciente'), manejar(async (req, res) => {
    res.status(201).json(await operaciones.reservarCita(req.usuario, req.body));
  }));

  // GET /citas/:id: detalle de una cita.
  router.get('/:id', manejar(async (req, res) => {
    res.json(await consulta.obtenerCitaVisible(req.usuario, v.idDeRuta(req.params.id)));
  }));

  // GET /citas/:id/eventos: línea de tiempo de la cita.
  router.get('/:id/eventos', manejar(async (req, res) => {
    res.json(await consulta.listarEventos(req.usuario, v.idDeRuta(req.params.id)));
  }));

  // GET /citas/:id/medicos-compatibles: médicos disponibles para reasignar (administrador).
  router.get('/:id/medicos-compatibles', exigirRol('administrador'), manejar(async (req, res) => {
    res.json(await consulta.listarMedicosCompatibles(v.idDeRuta(req.params.id)));
  }));

  // POST /citas/:id/pago: paga una cita pendiente (paciente).
  router.post('/:id/pago', exigirRol('paciente'), manejar(async (req, res) => {
    res.status(201).json(await operaciones.pagarCita(req.usuario, v.idDeRuta(req.params.id), req.body));
  }));

  // POST /citas/:id/cancelar: cancela la cita y genera reembolso si corresponde.
  router.post('/:id/cancelar', exigirRol('paciente', 'administrador'), manejar(async (req, res) => {
    res.json(await operaciones.cancelarCita(req.usuario, v.idDeRuta(req.params.id), req.body ?? {}));
  }));

  // POST /citas/:id/reprogramar: mueve la cita a otro horario (paciente).
  router.post('/:id/reprogramar', exigirRol('paciente'), manejar(async (req, res) => {
    res.json(await operaciones.reprogramarCita(req.usuario, v.idDeRuta(req.params.id), req.body));
  }));

  // POST /citas/:id/reasignar: cambia el médico de la cita (administrador).
  router.post('/:id/reasignar', exigirRol('administrador'), manejar(async (req, res) => {
    res.json(await operaciones.reasignarMedico(req.usuario, v.idDeRuta(req.params.id), req.body));
  }));

  // POST /citas/:id/diagnostico: registra el diagnóstico (médico de la cita).
  router.post('/:id/diagnostico', exigirRol('medico'), manejar(async (req, res) => {
    res.status(201).json(await operaciones.registrarDiagnostico(req.usuario, v.idDeRuta(req.params.id), req.body));
  }));

  router.post('/:id/diagnostico/enviar', exigirRol('medico'), manejar(async (req, res) => {
    res.json(await operaciones.enviarDiagnosticoPaciente(req.usuario, v.idDeRuta(req.params.id)));
  }));
  router.post('/:id/receta', exigirRol('medico'), manejar(async (req, res) => {
    res.status(201).json(await operaciones.registrarRecetaMedica(req.usuario, v.idDeRuta(req.params.id), req.body));
  }));
  return router;
}
