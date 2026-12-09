// Servicio de consulta de citas (solo lectura).
// Arma las consultas SQL con sus filtros, aplica la visibilidad por rol y convierte las filas en el JSON
// de una cita completa: paciente, médico, pago, diagnóstico y línea de tiempo de eventos.

import { consultar } from '../db.js';
import { errorDeValidacion, noEncontrado, sinPermiso } from '../errores.js';
import {
  especialidadesDe,
  estadoDePagoVisible,
  serializarMedico,
  serializarPaciente,
} from '../formato.js';
import { SQL_AHORA_LIMA, SQL_HOY_LIMA } from '../tiempo.js';
import * as v from '../validacion.js';

export const ESTADOS_ACTIVOS = ['Pendiente de pago', 'Confirmada', 'Reprogramada'];
export const EJECUTOR_POOL = { query: (texto, parametros) => consultar(texto, parametros) };

const ESTADOS_VALIDOS = ['Pendiente de pago', 'Confirmada', 'Reprogramada', 'Atendida', 'Cancelada'];

const SQL_DESDE = `
  from cita c
  join horario h on h.id_horario = c.id_horario
  join paciente pa on pa.id_paciente = c.id_paciente
  join usuario pu on pu.id_usuario = pa.id_paciente
  join medico me on me.id_medico = c.id_medico
  join usuario mu on mu.id_usuario = me.id_medico
  left join pago pg on pg.id_cita = c.id_cita
  left join solicitud_reembolso sr on sr.id_pago = pg.id_pago
  left join diagnostico d on d.id_cita = c.id_cita
  left join receta_medica rm on rm.id_diagnostico = d.id_diagnostico`;

const SQL_COLUMNAS = `
  select c.id_cita, c.id_paciente, c.id_medico, c.id_horario, c.motivo, c.fecha_registro, c.estado,
         c.fecha_limite_pago, c.reprogramada, c.fecha_cancelacion,
         h.fecha, to_char(h.hora_inicio, 'HH24:MI') as hora,
         (extract(epoch from (h.hora_fin - h.hora_inicio)) / 60)::int as duracion,
         pu.nombres as pac_nombres, pu.apellidos as pac_apellidos, pu.dni as pac_dni,
         pu.telefono as pac_telefono, pu.correo as pac_correo,
         pa.fecha_nacimiento, pa.sexo, pa.seguro, pa.alergias, pa.direccion,
         mu.nombres as med_nombres, mu.apellidos as med_apellidos, mu.estado as med_estado,
         me.titulo, me.nro_colegiatura, me.rne, me.tarifa, me.consultorio,
         ${especialidadesDe('c.id_medico')} as especialidades,
         pg.id_pago, pg.metodo_pago, pg.monto, pg.fecha_pago, pg.estado as pago_estado, pg.codigo_transaccion,
         sr.estado as reembolso_estado,
         d.id_diagnostico, d.descripcion as diag_descripcion, d.codigo_cie10, d.tratamiento, d.indicaciones,
         d.informacion_clinica, d.fecha_registro as diag_fecha,
         rm.id_receta, rm.fecha_registro as receta_fecha, rm.observaciones as receta_observaciones,
         (select coalesce(jsonb_agg(jsonb_build_object('medicamento', rd.medicamento, 'dosis', rd.dosis,
           'via', rd.via, 'frecuencia', rd.frecuencia, 'duracion', rd.duracion) order by rd.orden), '[]'::jsonb)
          from receta_detalle rd where rd.id_receta = rm.id_receta) as receta_medicamentos`;

// Recibe la fila de la consulta de citas con las columnas del diagnóstico.
// Devuelve el diagnóstico en el formato JSON de la API, o null si la cita aún no tiene uno.
function serializarDiagnostico(fila) {
  if (!fila.id_diagnostico) return null;
  return {
    id: fila.id_diagnostico,
    citaId: fila.id_cita,
    pacienteId: fila.id_paciente,
    medicoId: fila.id_medico,
    fecha: fila.fecha,
    diagnostico: fila.diag_descripcion,
    codigoCie10: fila.codigo_cie10,
    tratamiento: fila.tratamiento,
    indicaciones: fila.indicaciones,
    observaciones: fila.informacion_clinica,
    registradoEn: fila.diag_fecha,
  };
}

// Recibe la fila de la consulta de citas con las columnas del pago.
// Regla: si hay reembolso asociado, el estado visible del pago refleja ese reembolso.
// Devuelve el pago en formato JSON, o null si la cita no tiene pago registrado.
function serializarPago(fila) {
  if (!fila.id_pago) return null;
  return {
    id: fila.id_pago,
    citaId: fila.id_cita,
    monto: fila.monto,
    metodo: fila.metodo_pago,
    estado: estadoDePagoVisible(fila.pago_estado, fila.reembolso_estado),
    transaccion: fila.codigo_transaccion,
    fechaPago: fila.fecha_pago,
    fechaLimite: fila.fecha_limite_pago,
  };
}

// Recibe la fila de la consulta con cita, paciente, médico, pago y diagnóstico, más sus eventos.
// Devuelve la cita completa como la consume el frontend (objetos anidados paciente, medico, pago, diagnostico).
export function serializarCita(fila, eventos = []) {
  const medico = serializarMedico({
    id_medico: fila.id_medico,
    titulo: fila.titulo,
    nombres: fila.med_nombres,
    apellidos: fila.med_apellidos,
    nro_colegiatura: fila.nro_colegiatura,
    rne: fila.rne,
    tarifa: fila.tarifa,
    consultorio: fila.consultorio,
    estado: fila.med_estado,
    especialidades: fila.especialidades,
  });
  return {
    id: fila.id_cita,
    pacienteId: fila.id_paciente,
    medicoId: fila.id_medico,
    especialidadId: medico.especialidadId,
    horarioId: fila.id_horario,
    fecha: fila.fecha,
    hora: fila.hora,
    duracionMinutos: fila.duracion,
    consultorio: fila.consultorio,
    motivo: fila.motivo,
    estado: fila.estado,
    creadaEn: fila.fecha_registro,
    reprogramada: fila.reprogramada,
    reprogramaciones: fila.reprogramada ? 1 : 0,
    fechaLimitePago: fila.fecha_limite_pago,
    canceladaEn: fila.fecha_cancelacion,
    paciente: serializarPaciente({
      id_paciente: fila.id_paciente,
      nombres: fila.pac_nombres,
      apellidos: fila.pac_apellidos,
      dni: fila.pac_dni,
      telefono: fila.pac_telefono,
      correo: fila.pac_correo,
      fecha_nacimiento: fila.fecha_nacimiento,
      sexo: fila.sexo,
      seguro: fila.seguro,
      alergias: fila.alergias,
      direccion: fila.direccion,
    }),
    medico,
    pago: serializarPago(fila),
    diagnostico: serializarDiagnostico(fila),
    receta: fila.id_receta ? { id: fila.id_receta, fecha: fila.receta_fecha,
      observaciones: fila.receta_observaciones, medicamentos: fila.receta_medicamentos } : null,
    eventos,
  };
}

// Recibe un ejecutor de consultas y una lista de ids de cita.
// Devuelve un Map idCita -> eventos de la línea de tiempo, ordenados cronológicamente.
async function cargarEventos(ejecutor, idsDeCitas) {
  if (!idsDeCitas.length) return new Map();
  const { rows } = await ejecutor.query(
    `select id_cita, fecha, descripcion, actor
       from cita_evento where id_cita = any($1::int[]) order by fecha, id_evento`,
    [idsDeCitas],
  );
  const porCita = new Map();
  for (const fila of rows) {
    const lista = porCita.get(fila.id_cita) ?? [];
    lista.push({ fecha: fila.fecha, descripcion: fila.descripcion, actor: fila.actor });
    porCita.set(fila.id_cita, lista);
  }
  return porCita;
}

// Recibe la cita serializada y el usuario autenticado.
// Regla de visibilidad: el administrador ve todo, el paciente solo sus citas y el médico solo las suyas.
// Devuelve true o false.
export function puedeVerCita(cita, usuario) {
  if (usuario.rol === 'administrador') return true;
  if (usuario.rol === 'paciente') return cita.pacienteId === usuario.id;
  if (usuario.rol === 'medico') return cita.medicoId === usuario.id;
  return false;
}

// Recibe un ejecutor (pool o cliente de transacción) y el id de la cita.
// Devuelve la cita completa con eventos, o null si no existe.
export async function obtenerCitaDetallada(ejecutor, citaId) {
  const { rows: [fila] } = await ejecutor.query(`${SQL_COLUMNAS} ${SQL_DESDE} where c.id_cita = $1`, [citaId]);
  if (!fila) return null;
  const eventos = await cargarEventos(ejecutor, [citaId]);
  return serializarCita(fila, eventos.get(citaId) ?? []);
}

// Recibe el usuario autenticado y el id de la cita.
// Regla: 404 si no existe y 403 si no le pertenece. Devuelve la cita detallada.
export async function obtenerCitaVisible(usuario, citaId) {
  const cita = await obtenerCitaDetallada(EJECUTOR_POOL, citaId);
  if (!cita) throw noEncontrado('No existe una cita con ese código.', 'cita-inexistente');
  if (!puedeVerCita(cita, usuario)) throw sinPermiso('La cita no pertenece al perfil activo.');
  return cita;
}

// Recibe el usuario y el id de la cita.
// Devuelve { datos } con los eventos de la cita, tras comprobar que puede verla.
export async function listarEventos(usuario, citaId) {
  const cita = await obtenerCitaVisible(usuario, citaId);
  return { datos: cita.eventos };
}

// Recibe el usuario autenticado y los parámetros de consulta de GET /citas.
// Regla: paciente y médico quedan limitados a sus propias citas; el resto de filtros
// (médico, paciente, estado, activas, futuras, rango de fechas, atendibles) se validan y se suman.
// Devuelve { condiciones, parametros } listos para armar el WHERE con parámetros numerados.
function construirFiltros(usuario, consulta) {
  // Se acumulan condiciones SQL con marcadores ? que luego se numeran como $1, $2...
  const condiciones = [];
  const parametros = [];
  const agregar = (sql, valor) => {
    parametros.push(valor);
    condiciones.push(sql.replace('?', `$${parametros.length}`));
  };

  // Restricción por rol: cada usuario solo consulta lo que le corresponde.
  if (usuario.rol === 'paciente') agregar('c.id_paciente = ?', usuario.id);
  if (usuario.rol === 'medico') agregar('c.id_medico = ?', usuario.id);

  // Filtros opcionales por médico y paciente.
  const medicoId = v.entero(consulta.medicoId, { campo: 'medicoId', etiqueta: 'El médico', opcional: true });
  const pacienteId = v.entero(consulta.pacienteId, { campo: 'pacienteId', etiqueta: 'El paciente', opcional: true });
  if (medicoId && usuario.rol === 'administrador') agregar('c.id_medico = ?', medicoId);
  if (pacienteId && usuario.rol !== 'paciente') agregar('c.id_paciente = ?', pacienteId);

  // Filtros por estado de la cita.
  const estado = v.opcionDeLista(consulta.estado, ESTADOS_VALIDOS, { campo: 'estado', etiqueta: 'El estado', opcional: true });
  if (estado) agregar('c.estado = ?', estado);
  if (v.booleanoDeConsulta(consulta.activas)) agregar('c.estado = any(?::text[])', ESTADOS_ACTIVOS);
  if (v.booleanoDeConsulta(consulta.futuras)) condiciones.push(`(h.fecha + h.hora_inicio) > ${SQL_AHORA_LIMA}`);

  // Filtros por rango de fechas.
  const desde = v.fechaIso(consulta.desde, { campo: 'desde', etiqueta: 'La fecha inicial', opcional: true });
  const hasta = v.fechaIso(consulta.hasta, { campo: 'hasta', etiqueta: 'La fecha final', opcional: true });
  if (desde) agregar('h.fecha >= ?::date', desde);
  if (hasta) agregar('h.fecha <= ?::date', hasta);

  // Citas por atender: confirmadas o reprogramadas, sin diagnóstico y con la fecha ya llegada.
  if (v.booleanoDeConsulta(consulta.atendibles)) {
    if (usuario.rol === 'paciente') throw errorDeValidacion('Solo el personal puede consultar las citas por atender.', 'atendibles');
    condiciones.push(`c.estado in ('Confirmada', 'Reprogramada') and d.id_diagnostico is null and (h.fecha + h.hora_inicio) <= ${SQL_AHORA_LIMA} and pg.estado = 'Pagado'`);
  }
  return { condiciones, parametros };
}

// Recibe el usuario y la consulta (filtros, orden, límite y desplazamiento).
// Devuelve { datos, total, limite, desplazamiento } con las citas de la página pedida.
export async function listarCitas(usuario, consulta) {
  // Validación de la paginación y armado del WHERE.
  const { limite, desplazamiento } = v.paginacion(consulta, { limitePorDefecto: 100, limiteMaximo: 200 });
  const { condiciones, parametros } = construirFiltros(usuario, consulta);
  const donde = condiciones.length ? `where ${condiciones.join(' and ')}` : '';
  const orden = consulta.orden === 'desc' ? 'desc' : 'asc';

  // Consulta SQL: total de coincidencias y luego la página solicitada.
  const { rows: [conteo] } = await consultar(`select count(*)::int as total ${SQL_DESDE} ${donde}`, parametros);
  const { rows } = await consultar(
    `${SQL_COLUMNAS} ${SQL_DESDE} ${donde}
      order by h.fecha ${orden}, h.hora_inicio ${orden}, c.id_cita ${orden}
      limit $${parametros.length + 1} offset $${parametros.length + 2}`,
    [...parametros, limite, desplazamiento],
  );
  // Se cargan los eventos de todas las citas de la página en una sola consulta.
  const eventos = await cargarEventos(EJECUTOR_POOL, rows.map((fila) => fila.id_cita));
  return {
    datos: rows.map((fila) => serializarCita(fila, eventos.get(fila.id_cita) ?? [])),
    total: conteo.total,
    limite,
    desplazamiento,
  };
}

// Recibe el id de una cita.
// Regla: médicos activos, distintos del actual, con alguna especialidad en común y con libre el mismo día y hora.
// Devuelve { datos } con cada médico y el id del horario equivalente.
export async function listarMedicosCompatibles(citaId) {
  // Se toma la cita para conocer su médico, fecha y hora.
  const cita = await obtenerCitaDetallada(EJECUTOR_POOL, citaId);
  if (!cita) throw noEncontrado('No existe una cita con ese código.', 'cita-inexistente');
  // Consulta SQL: médicos compatibles con el mismo horario libre.
  const { rows } = await consultar(
    `select m.id_medico, m.nro_colegiatura, m.rne, m.titulo, m.tarifa, m.consultorio, u.nombres, u.apellidos, u.estado,
            ${especialidadesDe('m.id_medico')} as especialidades, hd.id_horario as horario_id
       from medico m
       join usuario u on u.id_usuario = m.id_medico
       join agenda_medica a on a.id_medico = m.id_medico
       join horario hd on hd.id_agenda = a.id_agenda and hd.fecha = $2::date and hd.hora_inicio = $3::time
      where m.id_medico <> $1 and u.estado = 'activo'
        and hd.estado = 'disponible' and (hd.fecha + hd.hora_inicio) > ${SQL_AHORA_LIMA}
        and exists (select 1 from medico_especialidad ma
                      join medico_especialidad mb on mb.id_especialidad = ma.id_especialidad
                     where ma.id_medico = m.id_medico and mb.id_medico = $1)
      order by u.apellidos, u.nombres`,
    [cita.medicoId, cita.fecha, cita.hora],
  );
  return { datos: rows.map((fila) => ({ ...serializarMedico(fila), horarioId: fila.horario_id })) };
}

// Recibe el usuario, el id del paciente y la paginación.
// Regla: el paciente solo ve su historial; el médico solo el de pacientes que ha atendido o tiene en agenda.
// Devuelve { datos, limite, desplazamiento } con los diagnósticos del más reciente al más antiguo.
export async function listarHistorialDelPaciente(usuario, pacienteId, consulta) {
  // Control de acceso: el paciente solo ve su historial y el médico el de sus pacientes.
  if (usuario.rol === 'paciente' && usuario.id !== pacienteId) throw sinPermiso();
  if (usuario.rol === 'medico') {
    const { rows: [relacion] } = await consultar(
      'select 1 as existe from cita where id_paciente = $1 and id_medico = $2 limit 1',
      [pacienteId, usuario.id],
    );
    if (!relacion) throw sinPermiso('Solo puedes consultar el historial de tus pacientes.');
  }
  // Consulta SQL del historial, del diagnóstico más reciente al más antiguo.
  const { limite, desplazamiento } = v.paginacion(consulta, { limitePorDefecto: 20, limiteMaximo: 100 });
  const { rows } = await consultar(
    `select d.id_diagnostico, d.id_cita, c.id_paciente, c.id_medico, h.fecha, d.descripcion, d.codigo_cie10,
            d.tratamiento, d.indicaciones, d.informacion_clinica, d.fecha_registro
       from diagnostico d
       join cita c on c.id_cita = d.id_cita
       join horario h on h.id_horario = c.id_horario
      where c.id_paciente = $1
      order by h.fecha desc, d.id_diagnostico desc
      limit $2 offset $3`,
    [pacienteId, limite, desplazamiento],
  );
  return {
    datos: rows.map((fila) => ({
      id: fila.id_diagnostico,
      pacienteId: fila.id_paciente,
      medicoId: fila.id_medico,
      citaId: fila.id_cita,
      fecha: fila.fecha,
      diagnostico: fila.descripcion,
      codigoCie10: fila.codigo_cie10,
      tratamiento: fila.tratamiento,
      indicaciones: fila.indicaciones,
      observaciones: fila.informacion_clinica,
      registradoEn: fila.fecha_registro,
    })),
    limite,
    desplazamiento,
  };
}
