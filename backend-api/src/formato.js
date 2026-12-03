const LOCALE = 'es-PE';
const formatoFecha = new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const formatoFechaLarga = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function desdeIso(fechaIso) {
  const [anio, mes, dia] = fechaIso.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia));
}

function capitalizar(texto) {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

export function formatearFecha(fechaIso) {
  return formatoFecha.format(desdeIso(fechaIso)).replace(/\./g, '');
}

export function formatearFechaLarga(fechaIso) {
  return capitalizar(formatoFechaLarga.format(desdeIso(fechaIso)));
}

export function codigo(prefijo, id) {
  return `${prefijo}-${String(id).padStart(4, '0')}`;
}

export function formatearTelefono(telefono) {
  return telefono.replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');
}

export function recortar(texto, maximo) {
  return texto.length <= maximo ? texto : `${texto.slice(0, maximo - 1)}…`;
}

export function serializarEspecialidad(fila) {
  return { id: fila.id_especialidad, nombre: fila.nombre, descripcion: fila.descripcion };
}

export function serializarPaciente(fila) {
  return {
    id: fila.id_paciente,
    nombre: `${fila.nombres} ${fila.apellidos}`,
    nombres: fila.nombres,
    apellidos: fila.apellidos,
    dni: fila.dni,
    telefono: formatearTelefono(fila.telefono),
    correo: fila.correo,
    fechaNacimiento: fila.fecha_nacimiento,
    sexo: fila.sexo,
    seguro: fila.seguro,
    alergias: fila.alergias,
    direccion: fila.direccion,
  };
}

export function serializarMedico(fila) {
  const especialidades = fila.especialidades ?? [];
  return {
    id: fila.id_medico,
    nombre: `${fila.titulo} ${fila.nombres} ${fila.apellidos}`,
    titulo: fila.titulo,
    nombres: fila.nombres,
    apellidos: fila.apellidos,
    cmp: fila.nro_colegiatura,
    rne: fila.rne,
    tarifa: fila.tarifa,
    consultorio: fila.consultorio,
    activo: fila.estado === 'activo',
    especialidadId: especialidades[0]?.id ?? null,
    especialidad: especialidades[0] ?? null,
    especialidades,
  };
}

export function estadoDePagoVisible(pagoEstado, reembolsoEstado) {
  if (reembolsoEstado === 'Aprobada') return 'Reembolsado';
  if (reembolsoEstado === 'Pendiente') return 'Reembolso pendiente';
  return pagoEstado;
}

export const SQL_ESPECIALIDADES_DEL_MEDICO = `
  (select coalesce(json_agg(json_build_object('id', e.id_especialidad, 'nombre', e.nombre, 'descripcion', e.descripcion)
                            order by e.id_especialidad), '[]'::json)
     from medico_especialidad mes join especialidad e on e.id_especialidad = mes.id_especialidad
    where mes.id_medico = %ID%)`;

export function especialidadesDe(columnaIdMedico) {
  return SQL_ESPECIALIDADES_DEL_MEDICO.replace('%ID%', columnaIdMedico);
}
