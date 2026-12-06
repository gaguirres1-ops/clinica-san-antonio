// Servicio de reembolsos.
// Lista las solicitudes que se generan al cancelar una cita pagada con más de 24 horas de anticipación
// y permite al administrador aprobarlas.

import { consultar, transaccion } from '../db.js';
import { ErrorDeDominio, noEncontrado } from '../errores.js';
import { codigo } from '../formato.js';
import * as v from '../validacion.js';
import { notificar } from './notificaciones.js';

const ESTADOS = ['Pendiente', 'Aprobada'];

// Convierte la solicitud de reembolso al JSON de la API.
function serializar(fila) {
  return {
    id: fila.id_solicitud,
    pagoId: fila.id_pago,
    citaId: fila.id_cita,
    pacienteId: fila.id_paciente,
    paciente: fila.paciente,
    monto: fila.monto_reembolso,
    estado: fila.estado,
    fechaSolicitud: fila.fecha_solicitud,
  };
}

// Lista las solicitudes de reembolso.
export async function listarReembolsos(consulta) {
  const estado = v.opcionDeLista(consulta.estado, ESTADOS, { campo: 'estado', etiqueta: 'El estado', opcional: true });
  const { limite, desplazamiento } = v.paginacion(consulta, { limitePorDefecto: 50, limiteMaximo: 200 });
  const { rows } = await consultar(
    `select s.id_solicitud, s.id_pago, p.id_cita, c.id_paciente, u.nombres || ' ' || u.apellidos as paciente,
            s.monto_reembolso, s.estado, s.fecha_solicitud
       from solicitud_reembolso s
       join pago p on p.id_pago = s.id_pago
       join cita c on c.id_cita = p.id_cita
       join usuario u on u.id_usuario = c.id_paciente
      where ($1::text is null or s.estado = $1)
      order by s.fecha_solicitud desc, s.id_solicitud desc
      limit $2 offset $3`,
    [estado, limite, desplazamiento],
  );
  return { datos: rows.map(serializar), limite, desplazamiento };
}

// Aprueba un reembolso y cancela el pago.
export async function aprobarReembolso(usuario, solicitudId) {
  return transaccion(async (cliente) => {
    const { rows: [solicitud] } = await cliente.query(
      `select s.id_solicitud, s.id_pago, s.estado, s.monto_reembolso, p.id_cita, c.id_paciente
         from solicitud_reembolso s join pago p on p.id_pago = s.id_pago join cita c on c.id_cita = p.id_cita
        where s.id_solicitud = $1
          for update of s`,
      [solicitudId],
    );
    if (!solicitud) throw noEncontrado('No existe esa solicitud de reembolso.', 'solicitud-inexistente');
    if (solicitud.estado !== 'Pendiente') {
      throw new ErrorDeDominio('La solicitud de reembolso ya fue procesada.', 'reembolso-ya-procesado');
    }

    await cliente.query("update solicitud_reembolso set estado = 'Aprobada' where id_solicitud = $1", [solicitudId]);
    await cliente.query("update pago set estado = 'Cancelado' where id_pago = $1", [solicitud.id_pago]);
    const { rows: [administrador] } = await cliente.query(
      'select nombres || \' \' || apellidos as nombre from usuario where id_usuario = $1',
      [usuario.id],
    );
    await cliente.query(
      'insert into cita_evento (id_cita, descripcion, actor) values ($1, $2, $3)',
      [solicitud.id_cita, 'Reembolso aprobado. El pago quedó cancelado.', administrador.nombre],
    );
    await notificar(cliente, {
      destinatarioRol: 'paciente',
      destinatarioId: solicitud.id_paciente,
      citaId: solicitud.id_cita,
      titulo: 'Reembolso aprobado',
      mensaje: `Aprobamos el reembolso de tu cita ${codigo('CIT', solicitud.id_cita)}.`,
    });
    return { id: solicitudId, estado: 'Aprobada', citaId: solicitud.id_cita };
  });
}
