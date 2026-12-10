// Servicio de operaciones sobre citas (escritura).
// Reservar, pagar, cancelar, reprogramar, reasignar médico y registrar diagnóstico. Cada operación corre en
// una transacción que bloquea las filas involucradas, valida las reglas de negocio, deja un evento en la
// línea de tiempo y notifica a los actores; si algo falla, no se guarda ningún cambio.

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

// Recibe el método de pago enviado por el cliente (clave corta o etiqueta completa).
// Regla: solo se aceptan tarjeta, Yape y Plin; si es obligatorio y falta, se rechaza.
// Devuelve la etiqueta oficial del método, o null cuando es opcional y no vino.
function resolverMetodoDePago(valor, { opcional = false } = {}) {
  if (valor === undefined || valor === null || valor === '') {
    if (opcional) return null;
    throw errorDeValidacion('Selecciona un método de pago.', 'metodoPago');
  }
  if (typeof valor === 'string' && METODOS_DE_PAGO[valor]) return METODOS_DE_PAGO[valor];
  if (ETIQUETAS_DE_PAGO.includes(valor)) return valor;
  throw errorDeValidacion('El método de pago no es válido.', 'metodoPago');
}

// Recibe el cliente de la transacción en curso.
// Regla: el código TX-XXXXXXXX no puede repetirse; se reintenta hasta 5 veces si choca.
// Devuelve el código libre o lanza error de dominio si no logra generarlo.
async function generarCodigoDeTransaccion(cliente) {
  for (let intento = 0; intento < INTENTOS_CODIGO_TRANSACCION; intento += 1) {
    const candidato = `TX-${randomBytes(4).toString('hex').toUpperCase()}`;
    const { rows } = await cliente.query('select 1 from pago where codigo_transaccion = $1', [candidato]);
    if (!rows.length) return candidato;
  }
  throw new ErrorDeDominio('No se pudo generar el código de transacción. Inténtalo nuevamente.', 'transaccion-no-generada');
}

// Recibe la cita, la descripción del hecho y quién lo realizó.
// Regla: cada cambio importante queda en la línea de tiempo (cita_evento) con texto acotado.
// No devuelve nada; solo inserta la fila.
async function registrarEvento(cliente, citaId, descripcion, actor) {
  await cliente.query(
    'insert into cita_evento (id_cita, descripcion, actor) values ($1, $2, $3)',
    [citaId, recortar(descripcion, 200), recortar(actor, 80)],
  );
}

// Recibe el id de un usuario cualquiera (paciente, médico o administrador).
// Regla: a los médicos se les antepone su título (Dr., Dra.).
// Devuelve el nombre para mostrar, o 'Usuario' si no existe.
async function nombreDeUsuario(cliente, usuarioId) {
  const { rows: [fila] } = await cliente.query(
    `select case when m.id_medico is not null then m.titulo || ' ' else '' end || u.nombres || ' ' || u.apellidos as nombre
       from usuario u left join medico m on m.id_medico = u.id_usuario where u.id_usuario = $1`,
    [usuarioId],
  );
  return fila?.nombre ?? 'Usuario';
}

// Recibe el id de la cita dentro de una transacción.
// Regla: bloquea la fila con FOR UPDATE para que dos operaciones no modifiquen la misma cita a la vez,
// y calcula en SQL las banderas de negocio (activa, futura, más de 24 h, plazo vencido, con pago o diagnóstico).
// Devuelve la fila de la cita o lanza 404 si no existe.
async function bloquearCita(cliente, citaId) {
  const { rows: [cita] } = await cliente.query(
    `select c.id_cita, c.id_paciente, c.id_medico, c.id_horario, c.estado, c.reprogramada,
            h.fecha, h.hora_inicio, to_char(h.hora_inicio, 'HH24:MI') as hora,
            (c.estado = any($2::text[])) as activa,
            ((h.fecha + h.hora_inicio) > ${SQL_AHORA_LIMA}) as futura,
            (${SQL_INICIO_UTC} - now() > interval '24 hours') as faltan_mas_de_24h,
            (h.fecha <= ${SQL_HOY_LIMA}) as llego_la_fecha,
            (c.fecha_limite_pago is not null and c.fecha_limite_pago <= now()) as plazo_vencido,
            exists (select 1 from pago p where p.id_cita = c.id_cita) as tiene_pago,
            exists (select 1 from pago p where p.id_cita = c.id_cita and p.estado = 'Pagado') as pago_confirmado,
            exists (select 1 from diagnostico d where d.id_cita = c.id_cita) as tiene_diagnostico
       from cita c join horario h on h.id_horario = c.id_horario
      where c.id_cita = $1
        for update of c`,
    [citaId, ESTADOS_ACTIVOS],
  );
  if (!cita) throw noEncontrado('No existe una cita con ese código.', 'cita-inexistente');
  return cita;
}

// Recibe una lista de ids de horario.
// Regla: se bloquean siempre ordenados por id para evitar interbloqueos entre transacciones simultáneas.
// Devuelve un Map id_horario -> fila (estado, fecha, hora, médico dueño de la agenda).
async function bloquearHorarios(cliente, ids) {
  const { rows } = await cliente.query(
    `select h.id_horario, h.fecha, h.hora_inicio, to_char(h.hora_inicio, 'HH24:MI') as hora, h.estado,
            ((h.fecha + h.hora_inicio) > ${SQL_AHORA_LIMA}) as futuro,
            (${SQL_INICIO_UTC} - now() > interval '24 hours') as admite_plazo_pago,
            a.id_medico
       from horario h join agenda_medica a on a.id_agenda = h.id_agenda
      where h.id_horario = any($1::int[])
      order by h.id_horario
        for update of h`,
    [ids],
  );
  return new Map(rows.map((fila) => [fila.id_horario, fila]));
}

// Recibe el id de un médico.
// Devuelve su nombre con título, consultorio, tarifa, estado y primera especialidad (undefined si no existe).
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

// Recibe el id de un paciente.
// Devuelve su nombre completo, o 'Paciente' si no se encuentra.
async function nombreDePaciente(cliente, pacienteId) {
  const { rows: [fila] } = await cliente.query(
    'select u.nombres || \' \' || u.apellidos as nombre from usuario u where u.id_usuario = $1',
    [pacienteId],
  );
  return fila?.nombre ?? 'Paciente';
}

// Recibe la cita y devuelve su detalle completo leyendo con la misma conexión de la transacción,
// así la respuesta refleja los cambios aún no confirmados.
async function citaDetalladaEnTransaccion(cliente, citaId) {
  return obtenerCitaDetallada(cliente, citaId);
}

// Recibe la cita bloqueada y el usuario autenticado.
// Regla: un paciente solo puede operar sobre sus propias citas; administrador y médico pasan.
// Lanza 403 si la cita es de otro paciente.
function exigirPaciente(cita, usuario) {
  if (usuario.rol === 'paciente' && cita.id_paciente !== usuario.id) {
    throw sinPermiso('La cita no pertenece al perfil activo.');
  }
}

// Recibe el paciente autenticado y el cuerpo { horarioId, motivo, metodoPago? }.
// Reglas: el horario debe estar disponible y en el futuro, el médico activo y el paciente no puede
// tener otra cita activa a la misma fecha y hora. Con método de pago nace Confirmada; sin él queda
// Pendiente de pago con un plazo límite. Todo ocurre en una sola transacción.
// Devuelve la cita con su detalle completo.
export async function reservarCita(usuario, cuerpo) {
  v.exigirObjeto(cuerpo);
  // Validación de los datos de entrada antes de abrir la transacción.
  const horarioId = v.entero(cuerpo.horarioId, { campo: 'horarioId', etiqueta: 'El horario' });
  const motivo = v.texto(cuerpo.motivo, { campo: 'motivo', etiqueta: 'El motivo de consulta', maximo: 255 });
  const metodo = resolverMetodoDePago(cuerpo.metodoPago, { opcional: true });
  const pagarAhora = Boolean(metodo);

  // Transacción: reserva, pago y notificaciones se confirman juntos o no se guarda nada.
  const citaId = await transaccion(async (cliente) => {
    // Se bloquea al paciente para serializar sus reservas simultáneas y evitar cruces.
    await cliente.query('select 1 from paciente where id_paciente = $1 for update', [usuario.id]);
    // Bloqueo del horario y verificación de que sigue libre y es futuro.
    const horarios = await bloquearHorarios(cliente, [horarioId]);
    const horario = horarios.get(horarioId);
    if (!horario) throw noEncontrado('El horario seleccionado no existe.', 'horario-inexistente');
    if (horario.estado !== 'disponible' || !horario.futuro) {
      throw conflicto('El horario que elegiste acaba de ser reservado por otro paciente. Elige otro horario.', 'horario-no-disponible');
    }

    if (!horario.admite_plazo_pago) {
      throw new ErrorDeDominio(
       'Debes reservar la cita con más de 24 horas de anticipación.',
        'plazo-insuficiente'
       );
    }

    // El médico dueño del horario debe seguir activo.
    const medico = await datosDeMedico(cliente, horario.id_medico);
    if (!medico || medico.estado !== 'activo') {
      throw new ErrorDeDominio('El médico seleccionado ya no atiende citas.', 'medico-inactivo');
    }

    // Verificación de cruce: el paciente no puede tener dos citas activas a la misma hora.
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

    // Inserción de la cita; el plazo de pago vence 24 horas antes de la atención.
    const { rows: [cita] } = await cliente.query(
      `insert into cita (id_paciente, id_medico, id_horario, motivo, estado, fecha_limite_pago)
       values ($1, $2, $3, $4, $5,
                case when $6::boolean then null
                      else (($7::date + $8::time) at time zone 'America/Lima')
                          - interval '24 hours'
                        end)
       returning id_cita, fecha_limite_pago`,
      [usuario.id, horario.id_medico, horarioId, motivo, pagarAhora ? 'Confirmada' : 'Pendiente de pago',
        pagarAhora, horario.fecha, horario.hora],
    );
    await cliente.query("update horario set estado = 'ocupado' where id_horario = $1", [horarioId]);

    // Línea de tiempo y, si corresponde, registro del pago inmediato.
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

    // Notificaciones a paciente, médico y administrador.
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

  // Con la transacción ya confirmada se lee el detalle final con el pool.
  return obtenerCitaDetallada(EJECUTOR_POOL, citaId);
}

// Recibe el paciente autenticado, el id de la cita y el cuerpo { metodoPago }.
// Reglas: solo se paga una cita Pendiente de pago o Reprogramada sin pago previo y dentro del plazo.
// Registra el pago, confirma la cita y notifica al paciente y al administrador.
// Devuelve la cita actualizada.
export async function pagarCita(usuario, citaId, cuerpo) {
  v.exigirObjeto(cuerpo);
  const metodo = resolverMetodoDePago(cuerpo.metodoPago);

  return transaccion(async (cliente) => {
    // Se bloquea la cita y se comprueba que pertenece al paciente y admite pago.
    const cita = await bloquearCita(cliente, citaId);
    exigirPaciente(cita, usuario);
    const admitePago = cita.estado === 'Pendiente de pago' || cita.estado === 'Reprogramada';
    if (!admitePago || cita.tiene_pago) {
      throw new ErrorDeDominio('Esta cita ya no tiene un pago pendiente.', 'sin-pago-pendiente');
    }
    if (!cita.futura || cita.plazo_vencido) {
      throw new ErrorDeDominio(
      'El plazo de pago de esta cita venció. Reserva un nuevo horario.',
        'plazo-de-pago-vencido'
      );
    }

    // Registro del pago con su código de transacción y confirmación de la cita.
    const medico = await datosDeMedico(cliente, cita.id_medico);
    const transaccionPago = await generarCodigoDeTransaccion(cliente);
    await cliente.query(
      `insert into pago (id_cita, metodo_pago, monto, estado, codigo_transaccion)
       values ($1, $2, $3, 'Pagado', $4)`,
      [citaId, metodo, medico.tarifa, transaccionPago],
    );
    const estadoFinal = cita.estado === 'Pendiente de pago' ? 'Confirmada' : cita.estado;
    await cliente.query('update cita set estado = $2, fecha_limite_pago = null where id_cita = $1', [citaId, estadoFinal]);

    // Evento en la línea de tiempo y notificaciones.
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

// Recibe el usuario, el id de la cita y un motivo opcional.
// Reglas: solo se cancelan citas activas y futuras; el horario vuelve a quedar disponible y se genera una
// solicitud de reembolso únicamente si la cita estaba pagada y faltan más de 24 horas.
// Devuelve { cita, reembolso } donde reembolso indica si se creó la solicitud.
export async function cancelarCita(usuario, citaId, cuerpo = {}) {
  v.exigirObjeto(cuerpo);
  const motivo = v.texto(cuerpo.motivo, { campo: 'motivo', etiqueta: 'El motivo', maximo: 120, opcional: true });

  return transaccion(async (cliente) => {
    // Se bloquea la cita y se valida que aún pueda cancelarse.
    const cita = await bloquearCita(cliente, citaId);
    exigirPaciente(cita, usuario);
    if (!cita.activa || !cita.futura) {
      throw new ErrorDeDominio('La cita ya no puede cancelarse.', 'cancelacion-no-permitida');
    }

    // Consulta del pago asociado para decidir si hay reembolso (pagado y con más de 24 h de anticipación).
    const { rows: [pago] } = await cliente.query(
      'select id_pago, monto, estado from pago where id_cita = $1 for update',
      [citaId],
    );
    const corresponde = Boolean(pago) && pago.estado === 'Pagado' && cita.faltan_mas_de_24h;

    await cliente.query(
      "update cita set estado = 'Cancelada', fecha_cancelacion = now(), fecha_limite_pago = null where id_cita = $1",
      [citaId],
    );
    // Liberación del horario para que otro paciente pueda reservarlo.
    await cliente.query("update horario set estado = 'disponible' where id_horario = $1", [cita.id_horario]);
    if (corresponde) {
      await cliente.query(
        "insert into solicitud_reembolso (id_pago, monto_reembolso, estado) values ($1, $2, 'Pendiente')",
        [pago.id_pago, pago.monto],
      );
    }

    // Registro en la línea de tiempo y notificaciones a los tres actores.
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

// Recibe los ids de dos médicos.
// Devuelve true si tienen al menos una especialidad en común.
async function comparteEspecialidad(cliente, medicoA, medicoB) {
  const { rows } = await cliente.query(
    `select 1 from medico_especialidad a join medico_especialidad b on b.id_especialidad = a.id_especialidad
      where a.id_medico = $1 and b.id_medico = $2 limit 1`,
    [medicoA, medicoB],
  );
  return rows.length > 0;
}

// Recibe el paciente, el id de la cita y el cuerpo { horarioId } con el nuevo horario.
// Reglas: la cita debe estar activa, futura y sin reprogramaciones previas; el nuevo horario debe ser de la
// misma especialidad, de una fecha posterior, estar disponible y no cruzarse con otra cita del paciente.
// Libera el horario anterior, ocupa el nuevo y deja la cita en estado Reprogramada.
// Devuelve la cita actualizada.
export async function reprogramarCita(usuario, citaId, cuerpo) {
  v.exigirObjeto(cuerpo);
  const horarioId = v.entero(cuerpo.horarioId, { campo: 'horarioId', etiqueta: 'El horario' });

  return transaccion(async (cliente) => {
    // Se bloquea la cita y se valida que pueda reprogramarse (una sola vez).
    const cita = await bloquearCita(cliente, citaId);
    exigirPaciente(cita, usuario);
    if (
      !cita.activa ||
      !cita.futura ||
      cita.reprogramada ||
      (!cita.tiene_pago && cita.plazo_vencido)
      ) {
        throw new ErrorDeDominio(
          'La cita ya no puede reprogramarse.',
          'reprogramacion-no-permitida'
          );
      }

    // Bloqueo del horario actual y del nuevo; el nuevo debe ser de la misma especialidad y de fecha posterior.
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

    if (!cita.tiene_pago && !nuevo.admite_plazo_pago) {
      throw new ErrorDeDominio(
      'El nuevo horario debe permitir pagar con más de 24 horas de anticipación.',
      'plazo-insuficiente'
      );
    }

    // El médico del nuevo horario debe estar activo.
    const destino = await datosDeMedico(cliente, nuevo.id_medico);
    if (destino.estado !== 'activo') throw new ErrorDeDominio('El médico seleccionado ya no atiende citas.', 'medico-inactivo');

    // Verificación de cruce con otras citas del paciente (se excluye la propia).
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

    // Intercambio de horarios y actualización de la cita; si no hay pago se fija un nuevo plazo.
    const medicoAnterior = await datosDeMedico(cliente, cita.id_medico);
    await cliente.query("update horario set estado = 'disponible' where id_horario = $1", [cita.id_horario]);
    await cliente.query("update horario set estado = 'ocupado' where id_horario = $1", [horarioId]);
    await cliente.query(
      `update cita
          set id_medico = $2, id_horario = $3, estado = 'Reprogramada', reprogramada = true,
              fecha_limite_pago = case when exists (select 1 from pago p where p.id_cita = cita.id_cita) then null
                else (($4::date + $5::time) at time zone 'America/Lima')
                      - interval '24 hours' end
        where id_cita = $1`,
      [citaId, nuevo.id_medico, horarioId, nuevo.fecha, nuevo.hora],
    );

    // Línea de tiempo y notificaciones (también al médico anterior si cambió).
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

// Recibe el administrador, el id de la cita y el cuerpo { medicoId } del médico de destino.
// Reglas: el nuevo médico debe estar activo, ser distinto, compartir especialidad y tener libre el mismo
// día y hora. La fecha y hora de la cita no cambian.
// Devuelve { cita, medicoSaliente, medicoDestino }.
export async function reasignarMedico(usuario, citaId, cuerpo) {
  v.exigirObjeto(cuerpo);
  const medicoDestinoId = v.entero(cuerpo.medicoId, { campo: 'medicoId', etiqueta: 'El médico' });

  return transaccion(async (cliente) => {
    // Se bloquea la cita y se comprueba que siga activa y futura.
    const cita = await bloquearCita(cliente, citaId);
    if (!cita.activa || !cita.futura) throw new ErrorDeDominio('La cita ya no admite reasignación.', 'cita-no-reasignable');

    // El médico de destino debe estar activo, ser otro y compartir especialidad.
    const destino = await datosDeMedico(cliente, medicoDestinoId);
    const compatible = destino
      && destino.estado === 'activo'
      && destino.id_medico !== cita.id_medico
      && await comparteEspecialidad(cliente, cita.id_medico, destino.id_medico);
    if (!compatible) throw new ErrorDeDominio('El médico elegido no es compatible con esta cita.', 'medico-incompatible');

    // Búsqueda del horario del médico de destino en la misma fecha y hora.
    const { rows: [equivalente] } = await cliente.query(
      `select h.id_horario from horario h join agenda_medica a on a.id_agenda = h.id_agenda
        where a.id_medico = $1 and h.fecha = $2::date and h.hora_inicio = $3::time`,
      [medicoDestinoId, cita.fecha, cita.hora],
    );
    if (!equivalente) throw new ErrorDeDominio('El médico elegido no tiene ese horario.', 'horario-inexistente');

    // Bloqueo de ambos horarios y verificación de que el destino está libre.
    const horarios = await bloquearHorarios(cliente, [cita.id_horario, equivalente.id_horario]);
    const horarioDestino = horarios.get(equivalente.id_horario);
    if (horarioDestino.estado !== 'disponible' || !horarioDestino.futuro) {
      throw conflicto('El horario seleccionado ya no está disponible.', 'horario-no-disponible');
    }

    // Intercambio de horarios y cambio de médico en la cita.
    const saliente = await datosDeMedico(cliente, cita.id_medico);
    await cliente.query("update horario set estado = 'disponible' where id_horario = $1", [cita.id_horario]);
    await cliente.query("update horario set estado = 'ocupado' where id_horario = $1", [equivalente.id_horario]);
    await cliente.query(
      'update cita set id_medico = $2, id_horario = $3 where id_cita = $1',
      [citaId, medicoDestinoId, equivalente.id_horario],
    );

    // Línea de tiempo y notificaciones a paciente y ambos médicos.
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

// Recibe la lista de { tratamiento, indicaciones } enviada por el médico.
// Regla: se descartan filas vacías, debe quedar al menos una y cada indicación necesita su tratamiento.
// Devuelve la lista limpia o lanza error de validación.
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

// Recibe el médico autenticado, el id de la cita y el cuerpo con diagnóstico, CIE-10, tratamientos y observaciones.
// Reglas: solo el médico de la cita puede registrarlo, la cita debe estar Confirmada o Reprogramada,
// sin diagnóstico previo, con pago confirmado y desde la hora de inicio. Guarda en el historial clínico.
// Devuelve la cita en estado Atendida.
export async function registrarDiagnostico(usuario, citaId, cuerpo) {
  v.exigirObjeto(cuerpo);
  // Validación de los textos y armado de tratamientos e indicaciones (máximo 500 caracteres cada uno).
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

  // Transacción: diagnóstico, cambio de estado y notificación se guardan juntos.
  return transaccion(async (cliente) => {
    // Solo el médico de la cita puede diagnosticar, y únicamente si ya llegó la fecha.
    const cita = await bloquearCita(cliente, citaId);
    if (cita.id_medico !== usuario.id) throw sinPermiso('Solo el médico de la cita puede registrar el diagnóstico.');
    const atendible = ['Confirmada', 'Reprogramada'].includes(cita.estado) && !cita.tiene_diagnostico && !cita.futura && cita.pago_confirmado;
    if (!atendible) throw new ErrorDeDominio('La cita ya no está disponible para registrar un diagnóstico.', 'cita-no-atendible');

    await cliente.query(
      // Se asegura que el paciente tenga historial clínico (se crea en su primera atención).
      'insert into historial_clinico (id_paciente) values ($1) on conflict (id_paciente) do nothing',
      [cita.id_paciente],
    );
    const { rows: [historial] } = await cliente.query(
      'select id_historial from historial_clinico where id_paciente = $1',
      [cita.id_paciente],
    );
    // x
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


// La cita se bloquea también para serializar las acciones posteriores al diagnóstico.
async function exigirAtencionRegistrada(cliente, usuario, citaId) {
  const cita = await bloquearCita(cliente, citaId);
  if (usuario.rol !== 'medico' || cita.id_medico !== usuario.id) {
    throw sinPermiso('Solo el médico de la cita puede realizar esta operación.');
  }
  if (cita.estado !== 'Atendida' || !cita.tiene_diagnostico) {
    throw conflicto('Primero registra el diagnóstico de esta cita.');
  }
  return cita;
}
const EVENTO_ENVIO_DIAGNOSTICO = 'Diagnóstico enviado al paciente.';
export async function enviarDiagnosticoPaciente(usuario, citaId) {
  return transaccion(async (cliente) => {
    const cita = await exigirAtencionRegistrada(cliente, usuario, citaId);
    const { rows } = await cliente.query(
      'select 1 from cita_evento where id_cita = $1 and descripcion = $2',
      [citaId, EVENTO_ENVIO_DIAGNOSTICO]);
    if (!rows.length) {
      await notificar(cliente, {
        destinatarioRol: 'paciente', destinatarioId: cita.id_paciente, citaId,
        titulo: 'Diagnóstico enviado',
        mensaje: 'Tu médico compartió el diagnóstico. Consúltalo en el detalle de tu cita.'
      });
      await registrarEvento(cliente, citaId, EVENTO_ENVIO_DIAGNOSTICO, await nombreDeUsuario(cliente, usuario.id));
    }
    return citaDetalladaEnTransaccion(cliente, citaId);
  });
}

export async function registrarRecetaMedica(usuario, citaId, cuerpo) {
  v.exigirObjeto(cuerpo);
  if (!Array.isArray(cuerpo.medicamentos) || cuerpo.medicamentos.length < 1 || cuerpo.medicamentos.length > 20) {
    throw errorDeValidacion('Agrega entre 1 y 20 medicamentos.', 'medicamentos');
  }
  const campos = { medicamento: 150, dosis: 100, via: 80, frecuencia: 100, duracion: 100 };
  const medicamentos = cuerpo.medicamentos.map((fila) => {
    v.exigirObjeto(fila);
    return Object.fromEntries(Object.entries(campos).map(([campo, maximo]) =>
      [campo, v.texto(fila[campo], { campo, maximo })]));
  });
  const observaciones = v.texto(cuerpo.observaciones, { campo: 'observaciones', maximo: 500, opcional: true }) ?? '';
  return transaccion(async (cliente) => {
    const cita = await exigirAtencionRegistrada(cliente, usuario, citaId);
    const { rows: [diagnostico] } = await cliente.query('select id_diagnostico from diagnostico where id_cita = $1', [citaId]);
    const { rows: [receta] } = await cliente.query(
      `insert into receta_medica (id_diagnostico, observaciones) values ($1, $2)
       on conflict (id_diagnostico) do nothing returning id_receta`, [diagnostico.id_diagnostico, observaciones]);
    if (!receta) throw conflicto('Esta cita ya tiene una receta médica registrada.');
    for (const [i, m] of medicamentos.entries()) {
      await cliente.query(`insert into receta_detalle (id_receta, orden, medicamento, dosis, via, frecuencia, duracion)
        values ($1,$2,$3,$4,$5,$6,$7)`, [receta.id_receta, i+1, m.medicamento, m.dosis, m.via, m.frecuencia, m.duracion]);
    }
    await registrarEvento(cliente, citaId, 'Receta médica registrada.', await nombreDeUsuario(cliente, usuario.id));
    await notificar(cliente, { destinatarioRol: 'paciente', destinatarioId: cita.id_paciente, citaId,
      titulo: 'Receta médica disponible', mensaje: 'Consulta la receta médica en el detalle de tu cita.' });
    return citaDetalladaEnTransaccion(cliente, citaId);
  });
}
