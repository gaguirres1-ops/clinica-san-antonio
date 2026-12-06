// Servicio de catálogo.
// Entrega las especialidades y los médicos con sus especialidades, tarifa y consultorio.

import { consultar } from '../db.js';
import { noEncontrado } from '../errores.js';
import { especialidadesDe, serializarEspecialidad, serializarMedico } from '../formato.js';

// Lista las especialidades.
export async function listarEspecialidades() {
  const { rows } = await consultar('select id_especialidad, nombre, descripcion from especialidad order by id_especialidad');
  return rows.map(serializarEspecialidad);
}

const SQL_MEDICO = `
  select m.id_medico, m.nro_colegiatura, m.rne, m.titulo, m.tarifa, m.consultorio,
         u.nombres, u.apellidos, u.estado,
         ${especialidadesDe('m.id_medico')} as especialidades
    from medico m join usuario u on u.id_usuario = m.id_medico`;

// Lista los médicos (activos, o todos para el administrador).
export async function listarMedicos({ especialidadId = null, incluirInactivos = false } = {}) {
  const { rows } = await consultar(
    `${SQL_MEDICO}
      where ($1::int is null or exists (select 1 from medico_especialidad me where me.id_medico = m.id_medico and me.id_especialidad = $1))
        and ($2::boolean or u.estado = 'activo')
      order by u.apellidos, u.nombres`,
    [especialidadId, incluirInactivos],
  );
  return rows.map(serializarMedico);
}

// Devuelve un médico por id.
export async function obtenerMedico(id, { incluirInactivos = false } = {}) {
  const { rows: [fila] } = await consultar(`${SQL_MEDICO} where m.id_medico = $1`, [id]);
  if (!fila || (!incluirInactivos && fila.estado !== 'activo')) throw noEncontrado('No existe ese médico.', 'medico-inexistente');
  return serializarMedico(fila);
}
