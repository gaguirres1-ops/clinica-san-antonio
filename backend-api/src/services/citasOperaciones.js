import { randomBytes } from 'node:crypto';
import { transaccion } from '../db.js';
import { ErrorDeDominio, conflicto, errorDeValidacion, noEncontrado, sinPermiso } from '../errores.js';
import { codigo, formatearFecha, formatearFechaLarga, recortar } from '../formato.js';
import { SQL_AHORA_LIMA, SQL_HOY_LIMA, formatearMomento } from '../tiempo.js';
import * as v from '../validacion.js';
import { EJECUTOR_POOL, ESTADOS_ACTIVOS, obtenerCitaDetallada } from './citasConsulta.js';
import { notificar } from './notificaciones.js';

const METODOS_DE_PAGO = {
  tarjeta: 'Tarjeta de crédito',
  yape: 'Yape',
  plin: 'Plin',
};
const ETIQUETAS_DE_PAGO = Object.values(METODOS_DE_PAGO);
const INDICACIONES_POR_DEFECTO = 'Sin indicaciones adicionales.';
const OBSERVACIONES_POR_DEFECTO = 'Sin observaciones.';
const MAXIMO_TRATAMIENTOS = 20;
const INTENTOS_CODIGO_TRANSACCION = 5;

const SQL_INICIO_UTC = "((h.fecha + h.hora_inicio) at time zone 'America/Lima')";

// Convierte tarjeta, yape o plin en su etiqueta.
function resolverMetodoDePago(valor, { opcional = false } = {}) {
  if (valor === undefined || valor === null || valor === '') {
    if (opcional) return null;
    throw errorDeValidacion('Selecciona un método de pago.', 'metodoPago');
  }
  if (typeof valor === 'string' && METODOS_DE_PAGO[valor]) return METODOS_DE_PAGO[valor];
  if (ETIQUETAS_DE_PAGO.includes(valor)) return valor;
  throw errorDeValidacion('El método de pago no es válido.', 'metodoPago');
}

// Genera un código de transacción único.
async function generarCodigoDeTransaccion(cliente) {
  for (let intento = 0; intento < INTENTOS_CODIGO_TRANSACCION; intento += 1) {
    const candidato = `TX-${randomBytes(4).toString('hex').toUpperCase()}`;
    const { rows } = await cliente.query('select 1 from pago where codigo_transaccion = $1', [candidato]);
    if (!rows.length) return candidato;
  }
  throw new ErrorDeDominio('No se pudo generar el código de transacción. Inténtalo nuevamente.', 'transaccion-no-generada');
}

// Agrega un evento a la línea de tiempo de la cita.
async function registrarEvento(cliente, citaId, descripcion, actor) {
  await cliente.query(
    'insert into cita_evento (id_cita, descripcion, actor) values ($1, $2, $3)',
    [citaId, recortar(descripcion, 200), recortar(actor, 80)],
  );
}

// Obtiene el nombre completo de un usuario.
async function nombreDeUsuario(cliente, usuarioId) {
  const { rows: [fila] } = await cliente.query(
    `select case when m.id_medico is not null then m.titulo || ' ' else '' end || u.nombres || ' ' || u.apellidos as nombre
       from usuario u left join medico m on m.id_medico = u.id_usuario where u.id_usuario = $1`,
    [usuarioId],
  );
  return fila?.nombre ?? 'Usuario';
}

// Lee y bloquea la cita (FOR UPDATE) dentro de la transacción.
async function bloquearCita(cliente, citaId) {
  const { rows: [cita] } = await cliente.query(
    `select c.id_cita, c.id_paciente, c.id_medico, c.id_horario, c.estado, c.reprogramada,
            h.fecha, h.hora_inicio, to_char(h.hora_inicio, 'HH24:MI') as hora,
            (c.estado = any($2::text[])) as activa,
            ((h.fecha + h.hora_inicio) > ${SQL_AHORA_LIMA}) as futura,
            (${SQL_INICIO_UTC} - now() > interval '24 hours') as faltan_mas_de_24h,
            (h.fecha <= ${SQL_HOY_LIMA}) as llego_la_fecha,
            (c.fecha_limite_pago is not null and c.fecha_limite_pago < now()) as plazo_vencido,
            exists (select 1 from pago p where p.id_cita = c.id_cita) as tiene_pago,
            exists (select 1 from diagnostico d where d.id_cita = c.id_cita) as tiene_diagnostico
       from cita c join horario h on h.id_horario = c.id_horario
      where c.id_cita = $1
        for update of c`,
    [citaId, ESTADOS_ACTIVOS],
  );
  if (!cita) throw noEncontrado('No existe una cita con ese código.', 'cita-inexistente');
  return cita;
}

// Bloquea los horarios involucrados para evitar dobles reservas.
async function bloquearHorarios(cliente, ids) {
  const { rows } = await cliente.query(
    `select h.id_horario, h.fecha, h.hora_inicio, to_char(h.hora_inicio, 'HH24:MI') as hora, h.estado,
            ((h.fecha + h.hora_inicio) > ${SQL_AHORA_LIMA}) as futuro, a.id_medico
       from horario h join agenda_medica a on a.id_agenda = h.id_agenda
      where h.id_horario = any($1::int[])
      order by h.id_horario
        for update of h`,
    [ids],
  );
  return new Map(rows.map((fila) => [fila.id_horario, fila]));
}

// Obtiene nombre, consultorio y estado de un médico.
async function datosDeMedico(cliente, medicoId) {
  const { rows: [fila] } = await cliente.query(
    `select m.id_medico, m.titulo || ' ' || u.nombres || ' ' || u.apellidos as nombre, m.consultorio, m.tarifa, u.estado,
            (select e.nombre from medico_especialidad me join especialidad e on e.id_especialidad = me.id_especialidad
              where me.id_medico = m.id_medico order by e.id_especialidad limit 1) as especialidad
       from medico m join usuario u on u.id_usuario = m.id_medico where m.id_medico = $1`,
    [medicoId],
  );
  return fila;
}

// Obtiene el nombre completo de un paciente.
async function nombreDePaciente(cliente, pacienteId) {
  const { rows: [fila] } = await cliente.query(
    'select u.nombres || \' \' || u.apellidos as nombre from usuario u where u.id_usuario = $1',
    [pacienteId],
  );
  return fila?.nombre ?? 'Paciente';
}

// Devuelve la cita detallada dentro de la transacción.
async function citaDetalladaEnTransaccion(cliente, citaId) {
  return obtenerCitaDetallada(cliente, citaId);
}

// Exige que el usuario sea el paciente de la cita.
function exigirPaciente(cita, usuario) {
  if (usuario.rol === 'paciente' && cita.id_paciente !== usuario.id) {
    throw sinPermiso('La cita no pertenece al perfil activo.');
  }
}

// Reserva una cita (con o sin pago) y notifica.
export async function reservarCita(usuario, cuerpo) {
  v.exigirObjeto(cuerpo);
  const horarioId = v.entero(cuerpo.horarioId, { campo: 'horarioId', etiqueta: 'El horario' });
  const motivo = v.texto(cuerpo.motivo, { campo: 'motivo', etiqueta: 'El motivo de consulta', maximo: 255 });
  const metodo = resolverMetodoDePago(cuerpo.metodoPago, { opcional: true });
  const pagarAhora = Boolean(metodo);

  const citaId = await transaccion(async (cliente) => {
    await cliente.query('select 1 from paciente where id_paciente = $1 for update', [usuario.id]);
    const horarios = await bloquearHorarios(cliente, [horarioId]);
    const horario = horarios.get(horarioId);
    if (!horario) throw noEncontrado('El horario seleccionado no existe.', 'horario-inexistente');
    if (horario.estado !== 'disponible' || !horario.futuro) {
      throw conflicto('El horario que elegiste acaba de ser reservado por otro paciente. Elige otro horario.', 'horario-no-disponible');
    }

    const medico = await datosDeMedico(cliente, horario.id_medico);
    if (!medico || medico.estado !== 'activo') {
      throw new ErrorDeDominio('El médico seleccionado ya no atiende citas.', 'medico-inactivo');
    }

    const { rows: [cruce] } = await cliente.query(
      `select c.id_cita from cita c join horario h2 on h2.id_horario = c.id_horario
        where c.id_paciente = $1 and c.estado = any($2::text[]) and h2.fecha = $3::date and h2.hora_inicio = $4::time
        limit 1`,
      [usuario.id, ESTADOS_ACTIVOS, horario.fecha, horario.hora],
    );
    if (cruce) {
      throw new ErrorDeDominio(
        `Ya tienes la cita ${codigo('CIT', cruce.id_cita)} el ${formatearFecha(horario.fecha)} a las ${horario.hora}.`,
        'cruce-de-horario',
      );
    }

    const { rows: [cita] } = await cliente.query(
      `insert into cita (id_paciente, id_medico, id_horario, motivo, estado, fecha_limite_pago)
       values ($1, $2, $3, $4, $5,
               case when $6::boolean then null
                    else greatest(now() + interval '30 minutes',
                                  least(now() + interval '24 hours',
                                        (($7::date + $8::time) at time zone 'America/Lima') - interval '60 minutes')) end)
       returning id_cita, fecha_limite_pago`,
      [usuario.id, horario.id_medico, horarioId, motivo, pagarAhora ? 'Confirmada' : 'Pendiente de pago',
        pagarAhora, horario.fecha, horario.hora],
    );
    await cliente.query("update horario set estado = 'ocupado' where id_horario = $1", [horarioId]);

    const paciente = await nombreDePaciente(cliente, usuario.id);
    await registrarEvento(cliente, cita.id_cita, 'Cita registrada desde el portal del paciente.', paciente);

    if (pagarAhora) {
      const transaccionPago = await generarCodigoDeTransaccion(cliente);
      await cliente.query(
        `insert into pago (id_cita, metodo_pago, monto, estado, codigo_transaccion)
         values ($1, $2, $3, 'Pagado', $4)`,
        [cita.id_cita, metodo, medico.tarifa, transaccionPago],
      );
      await registrarEvento(cliente, cita.id_cita, `Pago confirmado con ${metodo}. Estado: Confirmada.`, 'Caja virtual');
    }

    const cuando = `${formatearFechaLarga(horario.fecha)} a las ${horario.hora}`;
    await notificar(cliente, {
      destinatarioRol: 'paciente',
      destinatarioId: usuario.id,
      citaId: cita.id_cita,
      titulo: pagarAhora ? 'Cita confirmada' : 'Cita registrada · Pendiente de pago',
      mensaje: pagarAhora
        ? `Tu pago fue aprobado y tu cita con ${medico.nombre} el ${cuando} quedó confirmada.`
        : `Tu cita con ${medico.nombre} el ${cuando} fue registrada. Realiza el pago antes del ${formatearMomento(cita.fecha_limite_pago)}.`,
    });
    await notificar(cliente, {
      destinatarioRol: 'medico',
      destinatarioId: medico.id_medico,
      citaId: cita.id_cita,
      titulo: 'Nueva cita agendada',
      mensaje: `${paciente} reservó una cita para el ${cuando}.`,
    });
    await notificar(cliente, {
      destinatarioRol: 'administrador',
      citaId: cita.id_cita,
      titulo: pagarAhora ? 'Nueva reserva confirmada' : 'Nueva reserva pendiente de pago',
      mensaje: `${codigo('CIT', cita.id_cita)} · ${paciente} con ${medico.nombre} (${medico.especialidad ?? ''}).`,
    });
    return cita.id_cita;
  });

  return obtenerCitaDetallada(EJECUTOR_POOL, citaId);
}

// Registra el pago de una cita pendiente y la confirma.
export async function pagarCita(usuario, citaId, cuerpo) {
  v.exigirObjeto(cuerpo);
  const metodo = resolverMetodoDePago(cuerpo.metodoPago);

  return transaccion(async (cliente) => {
    const cita = await bloquearCita(cliente, citaId);
    exigirPaciente(cita, usuario);
    const admitePago = cita.estado === 'Pendiente de pago' || cita.estado === 'Reprogramada';
    if (!admitePago || cita.tiene_pago) {
      throw new ErrorDeDominio('Esta cita ya no tiene un pago pendiente.', 'sin-pago-pendiente');
    }
    if (cita.plazo_vencido) {
      throw new ErrorDeDominio('El plazo de pago de esta cita venció. Reserva un nuevo horario.', 'plazo-de-pago-vencido');
    }

    const medico = await datosDeMedico(cliente, cita.id_medico);
    const transaccionPago = await generarCodigoDeTransaccion(cliente);
    await cliente.query(
      `insert into pago (id_cita, metodo_pago, monto, estado, codigo_transaccion)
       values ($1, $2, $3, 'Pagado', $4)`,
      [citaId, metodo, medico.tarifa, transaccionPago],
    );
    const estadoFinal = cita.estado === 'Pendiente de pago' ? 'Confirmada' : cita.estado;
    await cliente.query('update cita set estado = $2, fecha_limite_pago = null where id_cita = $1', [citaId, estadoFinal]);

    const paciente = await nombreDePaciente(cliente, cita.id_paciente);
    await registrarEvento(cliente, citaId, `Pago confirmado con ${metodo}. Estado: ${estadoFinal}.`, 'Caja virtual');
    await notificar(cliente, {
      destinatarioRol: 'paciente',
      destinatarioId: cita.id_paciente,
      citaId,
      titulo: 'Pago aprobado · Cita confirmada',
      mensaje: `Tu pago fue aprobado y tu cita con ${medico.nombre} el ${formatearFechaLarga(cita.fecha)} a las ${cita.hora} quedó confirmada.`,
    });
    await notificar(cliente, {
      destinatarioRol: 'administrador',
      citaId,
      titulo: 'Pago recibido',
      mensaje: `${codigo('CIT', citaId)} · ${paciente} pagó su cita. Estado: ${estadoFinal}.`,
    });
    return citaDetalladaEnTransaccion(cliente, citaId);
  });
}

// Cancela la cita, libera el horario y genera reembolso si corresponde.
export async function cancelarCita(usuario, citaId, cuerpo = {}) {
  v.exigirObjeto(cuerpo);
  const motivo = v.texto(cuerpo.motivo, { campo: 'motivo', etiqueta: 'El motivo', maximo: 120, opcional: true });

  return transaccion(async (cliente) => {
    const cita = await bloquearCita(cliente, citaId);
    exigirPaciente(cita, usuario);
    if (!cita.activa || !cita.futura) {
      throw new ErrorDeDominio('La cita ya no puede cancelarse.', 'cancelacion-no-permitida');
    }

    const { rows: [pago] } = await cliente.query(
      'select id_pago, monto, estado from pago where id_cita = $1 for update',
      [citaId],
    );
    const corresponde = Boolean(pago) && pago.estado === 'Pagado' && cita.faltan_mas_de_24h;

    await cliente.query(
      "update cita set estado = 'Cancelada', fecha_cancelacion = now(), fecha_limite_pago = null where id_cita = $1",
      [citaId],
    );
    await cliente.query("update horario set estado = 'disponible' where id_horario = $1", [cita.id_horario]);
    if (corresponde) {
      await cliente.query(
        "insert into solicitud_reembolso (id_pago, monto_reembolso, estado) values ($1, $2, 'Pendiente')",
        [pago.id_pago, pago.monto],
      );
    }

    const actor = await nombreDeUsuario(cliente, usuario.id);
    const base = corresponde
      ? 'Cita cancelada. Horario liberado y solicitud de reembolso generada en estado Pendiente.'
      : 'Cita cancelada. Horario liberado.';
    await registrarEvento(cliente, citaId, motivo ? `${base} Motivo: ${motivo}` : base, actor);

    const medico = await datosDeMedico(cliente, cita.id_medico);
    const paciente = await nombreDePaciente(cliente, cita.id_paciente);
    const fechaHora = `${formatearFecha(cita.fecha)} a las ${cita.hora}`;
    await notificar(cliente, {
      destinatarioRol: 'paciente',
      destinatarioId: cita.id_paciente,
      citaId,
      titulo: 'Cita cancelada',
      mensaje: `Tu cita con ${medico.nombre} del ${fechaHora} fue cancelada.${corresponde ? ' Se creó una solicitud de reembolso en estado Pendiente.' : ''}`,
    });
    await notificar(cliente, {
      destinatarioRol: 'medico',
      destinatarioId: cita.id_medico,
      citaId,
      titulo: 'Cita cancelada',
      mensaje: `La cita de ${paciente} del ${fechaHora} fue cancelada. Tu horario quedó libre.`,
    });
    await notificar(cliente, {
      destinatarioRol: 'administrador',
      citaId,
      titulo: 'Cita cancelada',
      mensaje: usuario.rol === 'paciente'
        ? `${paciente} canceló su cita de ${medico.especialidad ?? ''}. El horario fue liberado.`
        : `${codigo('CIT', citaId)} · ${paciente} · ${fechaHora}. El horario fue liberado.`,
    });

    const detalle = await citaDetalladaEnTransaccion(cliente, citaId);
    return { cita: detalle, reembolso: corresponde };
  });
}

// Indica si dos médicos comparten especialidad.
async function comparteEspecialidad(cliente, medicoA, medicoB) {
  const { rows } = await cliente.query(
    `select 1 from medico_especialidad a join medico_especialidad b on b.id_especialidad = a.id_especialidad
      where a.id_medico = $1 and b.id_medico = $2 limit 1`,
    [medicoA, medicoB],
  );
  return rows.length > 0;
}

// Mueve la cita a otro horario (una sola vez).
export async function reprogramarCita(usuario, citaId, cuerpo) {
  v.exigirObjeto(cuerpo);
  const horarioId = v.entero(cuerpo.horarioId, { campo: 'horarioId', etiqueta: 'El horario' });

  return transaccion(async (cliente) => {
    const cita = await bloquearCita(cliente, citaId);
    exigirPaciente(cita, usuario);
    if (!cita.activa || !cita.futura || cita.reprogramada) {
      throw new ErrorDeDominio('La cita ya no puede reprogramarse.', 'reprogramacion-no-permitida');
    }

    const horarios = await bloquearHorarios(cliente, [cita.id_horario, horarioId]);
    const nuevo = horarios.get(horarioId);
    if (!nuevo) throw new ErrorDeDominio('El horario elegido no es válido para esta cita.', 'horario-invalido');
    const mismaEspecialidad = await comparteEspecialidad(cliente, cita.id_medico, nuevo.id_medico);
    if (!mismaEspecialidad || nuevo.fecha <= cita.fecha) {
      throw new ErrorDeDominio('El horario elegido no es válido para esta cita.', 'horario-invalido');
    }
    if (nuevo.estado !== 'disponible' || !nuevo.futuro) {
      throw conflicto('Este horario acaba de ser ocupado. Selecciona otra opción para continuar.', 'horario-no-disponible');
    }

    const destino = await datosDeMedico(cliente, nuevo.id_medico);
    if (destino.estado !== 'activo') throw new ErrorDeDominio('El médico seleccionado ya no atiende citas.', 'medico-inactivo');

    const { rows: [cruce] } = await cliente.query(
      `select c.id_cita from cita c join horario h2 on h2.id_horario = c.id_horario
        where c.id_paciente = $1 and c.estado = any($2::text[]) and c.id_cita <> $3
          and h2.fecha = $4::date and h2.hora_inicio = $5::time limit 1`,
      [cita.id_paciente, ESTADOS_ACTIVOS, citaId, nuevo.fecha, nuevo.hora],
    );
    if (cruce) {
      throw new ErrorDeDominio(
        `Ya tienes la cita ${codigo('CIT', cruce.id_cita)} el ${formatearFecha(nuevo.fecha)} a las ${nuevo.hora}.`,
        'cruce-de-horario',
      );
    }

    const medicoAnterior = await datosDeMedico(cliente, cita.id_medico);
    await cliente.query("update horario set estado = 'disponible' where id_horario = $1", [cita.id_horario]);
    await cliente.query("update horario set estado = 'ocupado' where id_horario = $1", [horarioId]);
    await cliente.query(
      `update cita
          set id_medico = $2, id_horario = $3, estado = 'Reprogramada', reprogramada = true,
              fecha_limite_pago = case when exists (select 1 from pago p where p.id_cita = cita.id_cita) then null
                else greatest(now() + interval '30 minutes',
                              (($4::date + $5::time) at time zone 'America/Lima') - interval '24 hours') end
        where id_cita = $1`,
      [citaId, nuevo.id_medico, horarioId, nuevo.fecha, nuevo.hora],
    );

    const paciente = await nombreDePaciente(cliente, cita.id_paciente);
    const fechaAnterior = `${formatearFecha(cita.fecha)} a las ${cita.hora}`;
    const fechaNueva = `${formatearFecha(nuevo.fecha)} a las ${nuevo.hora}`;
    await registrarEvento(
      cliente,
      citaId,
      `Cita reprogramada del ${fechaAnterior} a ${fechaNueva}. Se liberó el horario anterior y se reservó el nuevo.`,
      paciente,
    );
    await notificar(cliente, {
      destinatarioRol: 'paciente',
      destinatarioId: cita.id_paciente,
      citaId,
      titulo: 'Cita reprogramada',
      mensaje: `Tu cita fue reprogramada con ${destino.nombre} para el ${fechaNueva}.`,
    });
    await notificar(cliente, {
      destinatarioRol: 'medico',
      destinatarioId: destino.id_medico,
      citaId,
      titulo: 'Cita reprogramada',
      mensaje: `${paciente} reprogramó su cita para el ${fechaNueva}.`,
    });
    if (medicoAnterior.id_medico !== destino.id_medico) {
      await notificar(cliente, {
        destinatarioRol: 'medico',
        destinatarioId: medicoAnterior.id_medico,
        citaId,
        titulo: 'Cita reprogramada',
        mensaje: `${paciente} movió su cita del ${fechaAnterior} a otro médico. Tu horario quedó libre.`,
      });
    }
    return citaDetalladaEnTransaccion(cliente, citaId);
  });
}

// Cambia el médico de la cita conservando fecha y hora.
export async function reasignarMedico(usuario, citaId, cuerpo) {
  v.exigirObjeto(cuerpo);
  const medicoDestinoId = v.entero(cuerpo.medicoId, { campo: 'medicoId', etiqueta: 'El médico' });

  return transaccion(async (cliente) => {
    const cita = await bloquearCita(cliente, citaId);
    if (!cita.activa || !cita.futura) throw new ErrorDeDominio('La cita ya no admite reasignación.', 'cita-no-reasignable');

    const destino = await datosDeMedico(cliente, medicoDestinoId);
    const compatible = destino
      && destino.estado === 'activo'
      && destino.id_medico !== cita.id_medico
      && await comparteEspecialidad(cliente, cita.id_medico, destino.id_medico);
    if (!compatible) throw new ErrorDeDominio('El médico elegido no es compatible con esta cita.', 'medico-incompatible');

    const { rows: [equivalente] } = await cliente.query(
      `select h.id_horario from horario h join agenda_medica a on a.id_agenda = h.id_agenda
        where a.id_medico = $1 and h.fecha = $2::date and h.hora_inicio = $3::time`,
      [medicoDestinoId, cita.fecha, cita.hora],
    );
    if (!equivalente) throw new ErrorDeDominio('El médico elegido no tiene ese horario.', 'horario-inexistente');

    const horarios = await bloquearHorarios(cliente, [cita.id_horario, equivalente.id_horario]);
    const horarioDestino = horarios.get(equivalente.id_horario);
    if (horarioDestino.estado !== 'disponible' || !horarioDestino.futuro) {
      throw conflicto('El horario seleccionado ya no está disponible.', 'horario-no-disponible');
    }

    const saliente = await datosDeMedico(cliente, cita.id_medico);
    await cliente.query("update horario set estado = 'disponible' where id_horario = $1", [cita.id_horario]);
    await cliente.query("update horario set estado = 'ocupado' where id_horario = $1", [equivalente.id_horario]);
    await cliente.query(
      'update cita set id_medico = $2, id_horario = $3 where id_cita = $1',
      [citaId, medicoDestinoId, equivalente.id_horario],
    );

    const actor = await nombreDeUsuario(cliente, usuario.id);
    await registrarEvento(cliente, citaId, `Médico reasignado de ${saliente.nombre} a ${destino.nombre}.`, actor);

    const paciente = await nombreDePaciente(cliente, cita.id_paciente);
    const fechaHora = `${formatearFecha(cita.fecha)} a las ${cita.hora}`;
    await notificar(cliente, {
      destinatarioRol: 'paciente',
      destinatarioId: cita.id_paciente,
      citaId,
      titulo: 'Cambio de médico',
      mensaje: `Tu cita del ${fechaHora} ahora será atendida por ${destino.nombre}.`,
    });
    await notificar(cliente, {
      destinatarioRol: 'medico',
      destinatarioId: saliente.id_medico,
      citaId,
      titulo: 'Cita reasignada',
      mensaje: `La cita del ${fechaHora} fue transferida a ${destino.nombre}. Tu horario quedó libre.`,
    });
    await notificar(cliente, {
      destinatarioRol: 'medico',
      destinatarioId: destino.id_medico,
      citaId,
      titulo: 'Nueva cita asignada',
      mensaje: `Se te asignó la cita de ${paciente} del ${fechaHora}.`,
    });

    return {
      cita: await citaDetalladaEnTransaccion(cliente, citaId),
      medicoSaliente: { id: saliente.id_medico, nombre: saliente.nombre },
      medicoDestino: { id: destino.id_medico, nombre: destino.nombre },
    };
  });
}

// Valida y limpia la lista de tratamientos.
function normalizarTratamientos(valor) {
  if (!Array.isArray(valor) || valor.length > MAXIMO_TRATAMIENTOS) {
    throw errorDeValidacion('Indica al menos un tratamiento (medicamento o recomendación).', 'tratamientos');
  }
  const filas = valor
    .map((fila) => ({
      tratamiento: typeof fila?.tratamiento === 'string' ? fila.tratamiento.trim() : '',
      indicaciones: typeof fila?.indicaciones === 'string' ? fila.indicaciones.trim() : '',
    }))
    .filter((fila) => fila.tratamiento || fila.indicaciones);
  if (!filas.length) throw errorDeValidacion('Indica al menos un tratamiento (medicamento o recomendación).', 'tratamientos');
  if (filas.some((fila) => !fila.tratamiento)) throw errorDeValidacion('Cada indicación debe tener su tratamiento.', 'tratamientos');
  return filas;
}

// Guarda el diagnóstico y marca la cita como Atendida.
export async function registrarDiagnostico(usuario, citaId, cuerpo) {
  v.exigirObjeto(cuerpo);
  const diagnostico = v.texto(cuerpo.diagnostico, { campo: 'diagnostico', etiqueta: 'El diagnóstico', minimo: 3, maximo: 500 });
  const codigoCie10 = v.texto(cuerpo.codigoCie10, { campo: 'codigoCie10', etiqueta: 'El código CIE-10', maximo: 10, opcional: true }) ?? '';
  const observaciones = v.texto(cuerpo.observaciones, { campo: 'observaciones', etiqueta: 'Las observaciones', maximo: 500, opcional: true }) ?? OBSERVACIONES_POR_DEFECTO;
  const tratamientos = normalizarTratamientos(cuerpo.tratamientos);
  const tratamiento = tratamientos.map((fila) => fila.tratamiento).join('; ');
  const indicaciones = tratamientos
    .filter((fila) => fila.indicaciones)
    .map((fila) => `${fila.tratamiento}: ${fila.indicaciones}`)
    .join('. ') || INDICACIONES_POR_DEFECTO;
  if (tratamiento.length > 500) throw errorDeValidacion('Los tratamientos superan los 500 caracteres.', 'tratamientos');
  if (indicaciones.length > 500) throw errorDeValidacion('Las indicaciones superan los 500 caracteres.', 'tratamientos');

  return transaccion(async (cliente) => {
    const cita = await bloquearCita(cliente, citaId);
    if (cita.id_medico !== usuario.id) throw sinPermiso('Solo el médico de la cita puede registrar el diagnóstico.');
    const atendible = ['Confirmada', 'Reprogramada'].includes(cita.estado) && !cita.tiene_diagnostico && cita.llego_la_fecha;
    if (!atendible) throw new ErrorDeDominio('La cita ya no está disponible para registrar un diagnóstico.', 'cita-no-atendible');

    await cliente.query(
      'insert into historial_clinico (id_paciente) values ($1) on conflict (id_paciente) do nothing',
      [cita.id_paciente],
    );
    const { rows: [historial] } = await cliente.query(
      'select id_historial from historial_clinico where id_paciente = $1',
      [cita.id_paciente],
    );
    await cliente.query(
      `insert into diagnostico (id_cita, id_historial, descripcion, codigo_cie10, tratamiento, indicaciones, informacion_clinica)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [citaId, historial.id_historial, diagnostico, codigoCie10, tratamiento, indicaciones, observaciones],
    );
    await cliente.query("update cita set estado = 'Atendida' where id_cita = $1", [citaId]);

    const medico = await nombreDeUsuario(cliente, usuario.id);
    await registrarEvento(cliente, citaId, 'Atención registrada con diagnóstico.', medico);
    await notificar(cliente, {
      destinatarioRol: 'paciente',
      destinatarioId: cita.id_paciente,
      citaId,
      titulo: 'Diagnóstico disponible',
      mensaje: `${medico} registró el diagnóstico de tu atención.`,
    });
    return citaDetalladaEnTransaccion(cliente, citaId);
  });
}
