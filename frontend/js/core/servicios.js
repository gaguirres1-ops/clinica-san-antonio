// Capa de acceso a datos del frontend.
// Cada función corresponde a un endpoint de la API (catálogo, horarios, citas, pagos, diagnóstico, notificaciones).
// Guarda en memoria el catálogo y completa el pago pendiente que el servidor no almacena hasta que se paga.

import { solicitar } from './api.js';
import { ESTADOS_CITA, ESTADOS_PAGO } from './dominio.js';
import { aISO, sumarDias } from './fechas.js';

const LIMITE_CITAS = 200;
const DIAS_AGENDA_RESERVA = 90;

const cacheCatalogo = { especialidades: null, medicos: null };

// Arma la cadena de consulta (?a=1&b=2) omitiendo valores vacíos.
function consulta(parametros) {
  const texto = new URLSearchParams(
    Object.entries(parametros).filter(([, valor]) => valor !== undefined && valor !== null && valor !== ''),
  ).toString();
  return texto ? `?${texto}` : '';
}

// Completa el pago pendiente que el servidor no guarda hasta que el paciente paga.
function normalizarCita(cita) {
  const sinPago = !cita.pago && cita.fechaLimitePago;
  const porPagar = [ESTADOS_CITA.PENDIENTE_PAGO, ESTADOS_CITA.REPROGRAMADA].includes(cita.estado);
  if (sinPago && porPagar) {
    cita.pago = {
      id: null,
      citaId: cita.id,
      monto: cita.medico?.tarifa ?? 0,
      metodo: null,
      estado: ESTADOS_PAGO.PENDIENTE,
      transaccion: null,
      fechaPago: null,
      fechaLimite: cita.fechaLimitePago,
    };
  }
  return cita;
}

// Obtiene las especialidades (se guardan en memoria durante la sesión).
export async function listarEspecialidades() {
  cacheCatalogo.especialidades ??= solicitar('GET', '/especialidades').then((respuesta) => respuesta.datos);
  return cacheCatalogo.especialidades;
}

// Obtiene los médicos; el administrador también ve los inactivos.
export async function listarMedicos({ incluirInactivos = false } = {}) {
  const clave = incluirInactivos ? 'todos' : 'activos';
  cacheCatalogo.medicos ??= {};
  cacheCatalogo.medicos[clave] ??= solicitar('GET', `/medicos${consulta({ incluirInactivos })}`).then((respuesta) => respuesta.datos);
  return cacheCatalogo.medicos[clave];
}

// Busca un médico por id en la lista de médicos del servidor.
export async function obtenerMedico(id) {
  const medicos = await listarMedicos({ incluirInactivos: true });
  return medicos.find((medico) => medico.id === Number(id)) ?? null;
}

// Lista la agenda de un médico entre dos fechas (por defecto los próximos 90 días).
export async function listarHorarios(medicoId, { desde, hasta, soloDisponibles = false } = {}) {
  const inicio = desde ?? aISO(new Date());
  const fin = hasta ?? sumarDias(inicio, DIAS_AGENDA_RESERVA);
  const respuesta = await solicitar('GET', `/medicos/${medicoId}/horarios${consulta({ desde: inicio, hasta: fin, soloDisponibles })}`);
  return respuesta.datos;
}

// Lista las citas visibles para el usuario autenticado, con filtros opcionales.
export async function listarCitas(filtros = {}) {
  const respuesta = await solicitar('GET', `/citas${consulta({ limite: LIMITE_CITAS, ...filtros })}`);
  return respuesta.datos.map(normalizarCita);
}

// Lista las citas que el médico ya puede atender.
export function listarCitasPorAtender() {
  return listarCitas({ atendibles: true });
}

// Obtiene el detalle completo de una cita (paciente, médico, pago, diagnóstico y eventos).
export async function obtenerCita(id) {
  return normalizarCita(await solicitar('GET', `/citas/${id}`));
}

// Registra una cita nueva; con metodoPago nace Confirmada y sin él queda Pendiente de pago.
export async function reservarCita({ horarioId, motivo, metodoPago }) {
  return normalizarCita(await solicitar('POST', '/citas', { cuerpo: { horarioId, motivo, ...(metodoPago ? { metodoPago } : {}) } }));
}

// Paga una cita pendiente con el método elegido.
export async function pagarCita(citaId, metodoPago) {
  return normalizarCita(await solicitar('POST', `/citas/${citaId}/pago`, { cuerpo: { metodoPago } }));
}

// Cancela una cita y devuelve si se generó solicitud de reembolso.
export async function cancelarCita(citaId, motivo = '') {
  const respuesta = await solicitar('POST', `/citas/${citaId}/cancelar`, { cuerpo: motivo ? { motivo } : {} });
  return { cita: normalizarCita(respuesta.cita), reembolso: Boolean(respuesta.reembolso) };
}

// Mueve la cita a otro horario (solo una vez, misma especialidad).
export async function reprogramarCita(citaId, horarioId) {
  return normalizarCita(await solicitar('POST', `/citas/${citaId}/reprogramar`, { cuerpo: { horarioId } }));
}

// Lista los médicos de la misma especialidad con el horario de la cita libre.
export async function listarMedicosCompatibles(citaId) {
  const respuesta = await solicitar('GET', `/citas/${citaId}/medicos-compatibles`);
  return respuesta.datos;
}

// Cambia el médico de una cita conservando fecha y hora (solo administrador).
export async function reasignarMedico(citaId, medicoId) {
  const respuesta = await solicitar('POST', `/citas/${citaId}/reasignar`, { cuerpo: { medicoId } });
  return { ...respuesta, cita: normalizarCita(respuesta.cita) };
}

// Guarda el diagnóstico de una cita y la marca como Atendida.
export async function registrarDiagnostico(citaId, { diagnostico, codigoCie10, tratamientos, observaciones }) {
  return normalizarCita(await solicitar('POST', `/citas/${citaId}/diagnostico`, {
    cuerpo: { diagnostico, codigoCie10: codigoCie10 || undefined, tratamientos, observaciones: observaciones || undefined },
  }));
}

// Lista los diagnósticos previos de un paciente, del más reciente al más antiguo.
export async function listarHistorialDePaciente(pacienteId, limite = 5) {
  const respuesta = await solicitar('GET', `/pacientes/${pacienteId}/historial${consulta({ limite })}`);
  return respuesta.datos;
}

// Agrega un horario de atención a la agenda de un médico.
export function agregarHorario({ medicoId, fecha, horaInicio }) {
  return solicitar('POST', '/horarios', { cuerpo: { medicoId, fecha, horaInicio } });
}

// Elimina un horario disponible de la agenda.
export function eliminarHorario(horarioId) {
  return solicitar('DELETE', `/horarios/${horarioId}`);
}

// Lista las notificaciones del usuario con el total sin leer.
export function listarNotificaciones() {
  return solicitar('GET', '/notificaciones?limite=20');
}

// Marca una notificación como leída.
export function marcarNotificacionLeida(id) {
  return solicitar('PATCH', `/notificaciones/${id}/leida`);
}

// Marca todas las notificaciones del usuario como leídas.
export function marcarNotificacionesLeidas() {
  return solicitar('POST', '/notificaciones/leer-todas');
}


export function enviarDiagnosticoPaciente(citaId) {
  return solicitar('POST', `/citas/${citaId}/diagnostico/enviar`, { cuerpo: {} }).then(normalizarCita);
}
export function registrarRecetaMedica(citaId, datos) {
  return solicitar('POST', `/citas/${citaId}/receta`, { cuerpo: datos }).then(normalizarCita);
}
