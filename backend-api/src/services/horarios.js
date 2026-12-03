import { consultar, transaccion } from '../db.js';
import { ErrorDeDominio, errorDeValidacion, noEncontrado, sinPermiso } from '../errores.js';
import { formatearFecha } from '../formato.js';
import { SQL_AHORA_LIMA, aMinutos, diasEntre, hoyLima, sumarDias } from '../tiempo.js';
import * as v from '../validacion.js';
import { notificar } from './notificaciones.js';

const DURACION_POR_DEFECTO_MINUTOS = 30;
const HORA_MINIMA = '06:00';
const HORA_MAXIMA = '22:00';
const DIAS_POR_DEFECTO = 28;
const DIAS_MAXIMOS_CONSULTA = 92;
const LIMITE_HORARIOS = 2000;

// Convierte una fila de horario al JSON de la API.
function serializar(fila) {
  return {
    id: fila.id_horario,
    medicoId: fila.id_medico,
    fecha: fila.fecha,
    hora: fila.hora,
    duracionMinutos: fila.duracion,
    estado: fila.estado,
    reservable: fila.reservable,
    citaId: fila.id_cita_activa ?? null,
  };
}

// Lista la agenda de un médico en un rango de fechas.
export async function listarHorarios(solicitante, consulta) {
  const medicoId = v.entero(consulta.medicoId, { campo: 'medicoId', etiqueta: 'El médico' });
  const desde = v.fechaIso(consulta.desde, { campo: 'desde', etiqueta: 'La fecha inicial', opcional: true }) ?? hoyLima();
  const hasta = v.fechaIso(consulta.hasta, { campo: 'hasta', etiqueta: 'La fecha final', opcional: true }) ?? sumarDias(desde, DIAS_POR_DEFECTO - 1);
  if (hasta < desde) throw errorDeValidacion('La fecha final no puede ser anterior a la inicial.', 'hasta');
  if (diasEntre(desde, hasta) > DIAS_MAXIMOS_CONSULTA) {
    throw errorDeValidacion(`El rango de fechas admite hasta ${DIAS_MAXIMOS_CONSULTA} días.`, 'hasta');
  }
  const soloReservables = v.booleanoDeConsulta(consulta.soloDisponibles);
  const pacienteVisible = solicitante.rol === 'paciente' ? solicitante.id : null;

  const { rows: [medico] } = await consultar('select 1 as existe from agenda_medica where id_medico = $1', [medicoId]);
  if (!medico) throw noEncontrado('No existe ese médico.', 'medico-inexistente');

  const { rows } = await consultar(
    `select h.id_horario, a.id_medico, h.fecha, to_char(h.hora_inicio, 'HH24:MI') as hora,
            (extract(epoch from (h.hora_fin - h.hora_inicio)) / 60)::int as duracion, h.estado,
            (h.estado = 'disponible' and (h.fecha + h.hora_inicio) > ${SQL_AHORA_LIMA}) as reservable,
            (select c.id_cita from cita c
              where c.id_horario = h.id_horario
                and c.estado in ('Pendiente de pago', 'Confirmada', 'Reprogramada')
                and ($5::int is null or c.id_paciente = $5)
              limit 1) as id_cita_activa
       from horario h join agenda_medica a on a.id_agenda = h.id_agenda
      where a.id_medico = $1 and h.fecha between $2 and $3
        and (not $4::boolean or (h.estado = 'disponible' and (h.fecha + h.hora_inicio) > ${SQL_AHORA_LIMA}))
      order by h.fecha, h.hora_inicio
      limit ${LIMITE_HORARIOS}`,
    [medicoId, desde, hasta, soloReservables, pacienteVisible],
  );
  return { datos: rows.map(serializar), total: rows.length, desde, hasta };
}

// Determina de qué médico es la agenda a modificar.
async function resolverMedicoDeLaAgenda(solicitante, cuerpo) {
  if (solicitante.rol === 'medico') {
    if (cuerpo.medicoId !== undefined && Number(cuerpo.medicoId) !== solicitante.id) {
      throw sinPermiso('Solo puedes gestionar tu propia agenda.');
    }
    return solicitante.id;
  }
  return v.entero(cuerpo.medicoId, { campo: 'medicoId', etiqueta: 'El médico' });
}

// Obtiene la duración de los bloques de la agenda.
async function duracionDeLaAgenda(cliente, agendaId) {
  const { rows: [fila] } = await cliente.query(
    `select (extract(epoch from (hora_fin - hora_inicio)) / 60)::int as minutos, count(*) as cantidad
       from horario where id_agenda = $1
      group by 1 order by cantidad desc, minutos limit 1`,
    [agendaId],
  );
  return fila?.minutos ?? DURACION_POR_DEFECTO_MINUTOS;
}

// Agrega un horario sin cruces ni fuera de jornada.
export async function agregarHorario(solicitante, cuerpo) {
  v.exigirObjeto(cuerpo);
  const fecha = v.fechaIso(cuerpo.fecha, { campo: 'fecha', etiqueta: 'La fecha' });
  const horaInicio = v.hora(cuerpo.horaInicio, { campo: 'horaInicio', etiqueta: 'La hora de inicio' });
  const medicoId = await resolverMedicoDeLaAgenda(solicitante, cuerpo);

  return transaccion(async (cliente) => {
    const { rows: [agenda] } = await cliente.query(
      'select id_agenda from agenda_medica where id_medico = $1 for update',
      [medicoId],
    );
    if (!agenda) throw noEncontrado('Ese médico no tiene una agenda registrada.', 'agenda-inexistente');

    const duracion = await duracionDeLaAgenda(cliente, agenda.id_agenda);
    if (horaInicio < HORA_MINIMA || aMinutos(horaInicio) + duracion > aMinutos(HORA_MAXIMA)) {
      throw new ErrorDeDominio(`El horario debe estar entre las ${HORA_MINIMA} y las ${HORA_MAXIMA}.`, 'horario-fuera-de-jornada');
    }
    const { rows: [tiempo] } = await cliente.query(
      `select (($1::date + $2::time) > ${SQL_AHORA_LIMA}) as futuro`,
      [fecha, horaInicio],
    );
    if (!tiempo.futuro) {
      throw new ErrorDeDominio('Elige una fecha y hora posteriores al momento actual.', 'horario-pasado');
    }

    const { rows: [horario] } = await cliente.query(
      `insert into horario (id_agenda, fecha, hora_inicio, hora_fin)
       values ($1, $2, $3::time, $3::time + make_interval(mins => $4))
       returning id_horario, $2::date as fecha, to_char(hora_inicio, 'HH24:MI') as hora, estado,
                 (extract(epoch from (hora_fin - hora_inicio)) / 60)::int as duracion`,
      [agenda.id_agenda, fecha, horaInicio, duracion],
    );
    if (solicitante.rol !== 'medico') {
      await notificar(cliente, {
        destinatarioRol: 'medico',
        destinatarioId: medicoId,
        titulo: 'Agenda actualizada',
        mensaje: `Se agregó un horario de atención el ${formatearFecha(fecha)} a las ${horaInicio}.`,
      });
    }
    return serializar({ ...horario, id_medico: medicoId, reservable: true, id_cita_activa: null });
  });
}

// Elimina un horario disponible sin historial.
export async function eliminarHorario(solicitante, horarioId) {
  return transaccion(async (cliente) => {
    const { rows: [horario] } = await cliente.query(
      `select h.id_horario, h.fecha, to_char(h.hora_inicio, 'HH24:MI') as hora, h.estado, a.id_medico,
              ((h.fecha + h.hora_inicio) > ${SQL_AHORA_LIMA}) as futuro,
              exists (select 1 from cita c where c.id_horario = h.id_horario) as con_citas
         from horario h join agenda_medica a on a.id_agenda = h.id_agenda
        where h.id_horario = $1
          for update of h`,
      [horarioId],
    );
    if (!horario) throw noEncontrado('No existe ese horario.', 'horario-inexistente');
    if (solicitante.rol === 'medico' && horario.id_medico !== solicitante.id) {
      throw sinPermiso('Solo puedes gestionar tu propia agenda.');
    }
    if (horario.estado !== 'disponible') throw new ErrorDeDominio('Solo puedes eliminar horarios disponibles.', 'horario-no-eliminable');
    if (!horario.futuro) throw new ErrorDeDominio('No se pueden eliminar horarios pasados.', 'horario-pasado');
    if (horario.con_citas) {
      throw new ErrorDeDominio('Este horario tiene citas anteriores en su historial y no puede eliminarse.', 'horario-con-historial');
    }

    await cliente.query('delete from horario where id_horario = $1', [horarioId]);
    if (solicitante.rol !== 'medico') {
      await notificar(cliente, {
        destinatarioRol: 'medico',
        destinatarioId: horario.id_medico,
        titulo: 'Agenda actualizada',
        mensaje: `Se eliminó el horario de atención del ${formatearFecha(horario.fecha)} a las ${horario.hora}.`,
      });
    }
    return { id: horario.id_horario, medicoId: horario.id_medico, fecha: horario.fecha, hora: horario.hora, eliminado: true };
  });
}
