// Servicio de notificaciones.
// Crea avisos para pacientes, médicos o administradores dentro de la transacción que los origina,
// los lista por usuario y los marca como leídos.

import { consultar, transaccion } from '../db.js';
import { ErrorDeDominio, noEncontrado } from '../errores.js';
import { recortar } from '../formato.js';

const TABLA_POR_ROL = {
  paciente: { tabla: 'paciente', columna: 'id_paciente' },
  medico: { tabla: 'medico', columna: 'id_medico' },
  administrador: { tabla: 'administrador', columna: 'id_administrador' },
};

// Obtiene los usuarios que recibirán la notificación.
async function resolverDestinatarios(cliente, destinatarioRol, destinatarioId) {
  if (destinatarioId) return [destinatarioId];
  const origen = TABLA_POR_ROL[destinatarioRol];
  if (!origen) throw new ErrorDeDominio('Rol de destinatario no válido.', 'destinatario-invalido');
  const { rows } = await cliente.query(`select ${origen.columna} as id from ${origen.tabla}`);
  return rows.map((fila) => fila.id);
}

// Crea una notificación para uno o varios destinatarios.
export async function notificar(cliente, { destinatarioRol, destinatarioId = null, titulo, mensaje, citaId = null }) {
  const destinatarios = await resolverDestinatarios(cliente, destinatarioRol, destinatarioId);
  if (!destinatarios.length) return null;

  const { rows: [notificacion] } = await cliente.query(
    'insert into notificacion (id_cita, tipo, mensaje) values ($1, $2, $3) returning id_notificacion',
    [citaId, recortar(titulo, 40), recortar(mensaje, 255)],
  );
  await cliente.query(
    'insert into destinatario_notificacion (id_notificacion, id_usuario) select $1, unnest($2::int[])',
    [notificacion.id_notificacion, destinatarios],
  );
  return notificacion.id_notificacion;
}

// Convierte la notificación al JSON de la API.
function serializar(fila) {
  return {
    id: fila.id_notificacion,
    titulo: fila.tipo,
    mensaje: fila.mensaje,
    citaId: fila.id_cita,
    fecha: fila.fecha_envio,
    leida: fila.leida,
    fechaLectura: fila.fecha_lectura,
  };
}

// Lista las notificaciones del usuario.
export async function listarNotificaciones(usuarioId, { limite, desplazamiento, soloNoLeidas = false }) {
  const filtro = soloNoLeidas ? 'and not d.leida' : '';
  const { rows } = await consultar(
    `select n.id_notificacion, n.id_cita, n.tipo, n.mensaje, n.fecha_envio, d.leida, d.fecha_lectura
       from destinatario_notificacion d
       join notificacion n on n.id_notificacion = d.id_notificacion
      where d.id_usuario = $1 ${filtro}
      order by n.fecha_envio desc, n.id_notificacion desc
      limit $2 offset $3`,
    [usuarioId, limite, desplazamiento],
  );
  const { rows: [conteo] } = await consultar(
    `select count(*)::int as total, count(*) filter (where not leida)::int as no_leidas
       from destinatario_notificacion where id_usuario = $1`,
    [usuarioId],
  );
  return { datos: rows.map(serializar), total: conteo.total, noLeidas: conteo.no_leidas, limite, desplazamiento };
}

// Marca una notificación como leída.
export async function marcarLeida(usuarioId, notificacionId) {
  const { rows: [fila] } = await consultar(
    `update destinatario_notificacion
        set leida = true, fecha_lectura = coalesce(fecha_lectura, now())
      where id_notificacion = $1 and id_usuario = $2
      returning id_notificacion`,
    [notificacionId, usuarioId],
  );
  if (!fila) throw noEncontrado('No existe esa notificación.', 'notificacion-inexistente');
  const { rows: [notificacion] } = await consultar(
    `select n.id_notificacion, n.id_cita, n.tipo, n.mensaje, n.fecha_envio, d.leida, d.fecha_lectura
       from destinatario_notificacion d join notificacion n using (id_notificacion)
      where d.id_notificacion = $1 and d.id_usuario = $2`,
    [notificacionId, usuarioId],
  );
  return serializar(notificacion);
}

// Marca todas las notificaciones como leídas.
export async function marcarTodasLeidas(usuarioId) {
  return transaccion(async (cliente) => {
    const { rowCount } = await cliente.query(
      'update destinatario_notificacion set leida = true, fecha_lectura = now() where id_usuario = $1 and not leida',
      [usuarioId],
    );
    return { marcadas: rowCount };
  });
}
