// Reglas de negocio puras del frontend.
// Estados de cita, de horario y de pago, plazos y reglas de reprogramación, cancelación y reembolso.
// No hace llamadas a la API: solo decide a partir de los datos que recibe.

import { combinarFechaHora, esFuturo, hoyISO } from './fechas.js';

export const ESTADOS_CITA = Object.freeze({
  PENDIENTE_PAGO: 'Pendiente de pago',
  CONFIRMADA: 'Confirmada',
  REPROGRAMADA: 'Reprogramada',
  ATENDIDA: 'Atendida',
  CANCELADA: 'Cancelada',
});

export const ESTADOS_ACTIVOS = Object.freeze([
  ESTADOS_CITA.PENDIENTE_PAGO,
  ESTADOS_CITA.CONFIRMADA,
  ESTADOS_CITA.REPROGRAMADA,
]);

export const ESTADOS_HORARIO = Object.freeze({
  DISPONIBLE: 'disponible',
  OCUPADO: 'ocupado',
  BLOQUEADO: 'bloqueado',
});

export const ESTADOS_PAGO = Object.freeze({
  PENDIENTE: 'Pendiente',
  PAGADO: 'Pagado',
  REEMBOLSO_PENDIENTE: 'Reembolso pendiente',
  REEMBOLSADO: 'Reembolsado',
});

export const HORAS_LIMITE_PAGO = 24;
export const MAXIMO_REPROGRAMACIONES = 1;
export const HORAS_MINIMAS_REEMBOLSO = 24;

export const ROLES = Object.freeze({
  paciente: { id: 'paciente', etiqueta: 'Paciente' },
  medico: { id: 'medico', etiqueta: 'Médico' },
  administrador: { id: 'administrador', etiqueta: 'Administrador' },
});

// Convierte un id numérico de la base de datos en un código legible como CIT-0007.
export function formatearCodigo(prefijo, id) {
  return `${prefijo}-${String(id).padStart(4, '0')}`;
}

// Código visible de una cita (CIT-0007).
export function codigoCita(id) {
  return formatearCodigo('CIT', id);
}

// Quita tildes y mayúsculas para comparar textos al buscar.
export function normalizarTexto(texto) {
  return String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// Indica si un horario del servidor se puede reservar ahora.
export function esHorarioReservable(horario) {
  if (!horario) return false;
  return horario.reservable ?? (horario.estado === ESTADOS_HORARIO.DISPONIBLE && esFuturo(horario.fecha, horario.hora));
}

// Resume cuántos horarios libres y totales tiene cada fecha de una lista de horarios.
export function disponibilidadPorFecha(horarios) {
  const hoy = hoyISO();
  const resumen = new Map();
  horarios
    .filter((horario) => horario.fecha >= hoy)
    .forEach((horario) => {
      const dia = resumen.get(horario.fecha) ?? { libres: 0, total: 0 };
      dia.total += 1;
      if (esHorarioReservable(horario)) dia.libres += 1;
      resumen.set(horario.fecha, dia);
    });
  return resumen;
}

// Devuelve la primera fecha con al menos un horario libre, o null si no hay.
export function proximaFechaDisponible(horarios) {
  for (const [fecha, dia] of disponibilidadPorFecha(horarios)) {
    if (dia.libres > 0) return fecha;
  }
  return null;
}

// Indica si la cita sigue en un estado que admite cambios.
export function esCitaActiva(cita) {
  return ESTADOS_ACTIVOS.includes(cita.estado);
}

// Indica si la fecha y hora de la cita aún no han pasado.
export function esCitaFutura(cita) {
  return esFuturo(cita.fecha, cita.hora);
}

// Indica si la cita tiene un pago por realizar (aún sin registrar en el servidor).
export function tienePagoPendiente(cita) {
  return cita.pago?.estado === ESTADOS_PAGO.PENDIENTE;
}

export function puedePagarCita(cita) {
  const limite = Date.parse(
    cita.pago?.fechaLimite ?? cita.fechaLimitePago
  );

  return [
    ESTADOS_CITA.PENDIENTE_PAGO,
    ESTADOS_CITA.REPROGRAMADA
  ].includes(cita.estado)
    && esCitaFutura(cita)
    && tienePagoPendiente(cita)
    && Number.isFinite(limite)
    && Date.now() < limite;
}

// Lista las reglas que debe cumplir una cita para poder reprogramarse.
export function validarReprogramacion(cita) {
  const usadas = cita.reprogramaciones ?? (cita.estado === ESTADOS_CITA.REPROGRAMADA ? MAXIMO_REPROGRAMACIONES : 0);
  return [
    { texto: 'La cita está activa', cumple: esCitaActiva(cita) },
    { texto: 'La fecha de la cita aún no ha pasado', cumple: esCitaFutura(cita) },
    { texto: 'La cita no fue reprogramada antes (solo se permite una vez)', cumple: usadas < MAXIMO_REPROGRAMACIONES },
  ];
}

// Indica si la cita cumple todas las reglas de reprogramación.
export function puedeReprogramarCita(cita) {
  return validarReprogramacion(cita).every((regla) => regla.cumple);
}

// Indica si la cita todavía se puede cancelar.
export function puedeCancelarCita(cita) {
  return esCitaActiva(cita) && esCitaFutura(cita);
}

// Indica si cancelar ahora genera reembolso (pago realizado y más de 24 h de anticipación).
export function corresponderReembolso(cita) {
  const horasRestantes = (combinarFechaHora(cita.fecha, cita.hora).getTime() - Date.now()) / 3600000;
  return cita.pago?.estado === ESTADOS_PAGO.PAGADO && horasRestantes > HORAS_MINIMAS_REEMBOLSO;
}

// Indica si el médico ya puede registrar el diagnóstico de la cita.
export function puedeRegistrarDiagnostico(cita) {
  return [ESTADOS_CITA.CONFIRMADA, ESTADOS_CITA.REPROGRAMADA].includes(cita.estado)
    && !cita.diagnostico
    && cita.pago?.estado === ESTADOS_PAGO.PAGADO
    && Number.isFinite(Date.parse(`${cita.fecha}T${cita.hora}:00-05:00`))
    && Date.parse(`${cita.fecha}T${cita.hora}:00-05:00`) <= Date.now();
}
