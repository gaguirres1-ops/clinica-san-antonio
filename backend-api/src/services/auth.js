// Servicio de autenticación.
// Contiene el inicio de sesión por DNI y contraseña, la consulta del perfil y el registro de pacientes.
// Las contraseñas se guardan con bcrypt y la sesión se entrega como un token JWT.

import bcrypt from 'bcryptjs';
import { consultar, transaccion } from '../db.js';
import { ErrorHttp, conflicto, errorDeValidacion, noAutenticado, noEncontrado, sinPermiso } from '../errores.js';
import { firmarToken } from '../middleware/auth.js';
import { hoyLima } from '../tiempo.js';
import * as v from '../validacion.js';

const COSTO_BCRYPT = 10;
const MENSAJE_CREDENCIALES = 'Las credenciales no son correctas.';
const HASH_DE_RELLENO = bcrypt.hashSync('relleno-para-igualar-tiempos', COSTO_BCRYPT);
const GRUPOS = ['paciente', 'medico', 'administrador', 'personal'];

// Recibe el tipo de acceso elegido en el login y el rol real de la cuenta.
// Regla: 'personal' admite médicos y administradores; los demás deben coincidir exactamente.
// Devuelve true o false.
function grupoAdmiteRol(grupo, rol) {
  if (grupo === 'personal') return rol === 'medico' || rol === 'administrador';
  return grupo === rol;
}

const SQL_USUARIO = `
  select u.id_usuario, u.nombres, u.apellidos, u.dni, u.correo, u.telefono, u.contrasena, u.estado,
         case when a.id_administrador is not null then 'administrador'
              when m.id_medico is not null then 'medico'
              when p.id_paciente is not null then 'paciente' end as rol,
         a.cargo, m.titulo,
         (select e.nombre from medico_especialidad me join especialidad e on e.id_especialidad = me.id_especialidad
           where me.id_medico = u.id_usuario order by e.id_especialidad limit 1) as especialidad
    from usuario u
    left join administrador a on a.id_administrador = u.id_usuario
    left join medico m on m.id_medico = u.id_usuario
    left join paciente p on p.id_paciente = u.id_usuario`;

// Recibe la fila de usuario con su rol ya calculado por SQL.
// Devuelve los datos de sesión que ve el frontend (id, rol, nombre, DNI, correo y un detalle según el rol),
// sin incluir nunca la contraseña.
export function serializarUsuario(fila) {
  const nombre = fila.rol === 'medico'
    ? `${fila.titulo} ${fila.nombres} ${fila.apellidos}`
    : `${fila.nombres} ${fila.apellidos}`;
  const detalles = {
    paciente: `DNI ${fila.dni}`,
    medico: fila.especialidad ?? 'Médico',
    administrador: fila.cargo,
  };
  return {
    id: fila.id_usuario,
    rol: fila.rol,
    nombre,
    dni: fila.dni,
    correo: fila.correo,
    detalle: detalles[fila.rol] ?? '',
  };
}

// Recibe el cuerpo { dni, contrasena, grupo } y el secreto con que se firma el token.
// Reglas: ante cualquier fallo de credenciales se responde el mismo mensaje (no revela si el DNI existe),
// el tipo de acceso debe coincidir con el rol y la cuenta debe estar activa.
// Devuelve { token, usuario }.
export async function iniciarSesion(cuerpo, secreto) {
  v.exigirObjeto(cuerpo);
  // Validación de los datos de entrada.
  const dni = v.dni(cuerpo.dni);
  if (typeof cuerpo.contrasena !== 'string' || !cuerpo.contrasena) throw errorDeValidacion('Ingresa tu contraseña.', 'contrasena');
  if (cuerpo.contrasena.length > 200) throw new ErrorHttp(401, 'credenciales-invalidas', MENSAJE_CREDENCIALES);
  const grupo = v.opcionDeLista(cuerpo.grupo ?? 'paciente', GRUPOS, { campo: 'grupo', etiqueta: 'El tipo de usuario' });

  // Consulta SQL del usuario por DNI; se compara siempre contra un hash (aunque no exista) para no revelar si el DNI está registrado por el tiempo de respuesta.
  const { rows: [fila] } = await consultar(`${SQL_USUARIO} where u.dni = $1`, [dni]);
  const contrasenaCorrecta = await bcrypt.compare(cuerpo.contrasena, fila?.contrasena ?? HASH_DE_RELLENO);
  if (!fila || !contrasenaCorrecta || !grupoAdmiteRol(grupo, fila.rol)) {
    throw new ErrorHttp(401, 'credenciales-invalidas', MENSAJE_CREDENCIALES);
  }
  // La cuenta debe estar activa.
  if (fila.estado !== 'activo') {
    throw new ErrorHttp(403, 'cuenta-inactiva', 'Tu cuenta no está activa. Comunícate con administración.');
  }
  // Se firma el token y se devuelve junto al usuario.
  const usuario = serializarUsuario(fila);
  return { token: firmarToken(usuario, secreto), usuario };
}

// Recibe el id del usuario que viene en el token.
// Devuelve su perfil actual o 401 si la cuenta ya no existe.
export async function obtenerPerfil(usuarioId) {
  const { rows: [fila] } = await consultar(`${SQL_USUARIO} where u.id_usuario = $1`, [usuarioId]);
  if (!fila) throw noAutenticado('Tu sesión ya no es válida. Inicia sesión nuevamente.');
  return serializarUsuario(fila);
}

// Recibe el cuerpo del formulario de registro.
// Regla: valida cada campo (DNI, nombres, fecha de nacimiento, sexo, teléfono, correo, contraseña y su confirmación).
// Devuelve los datos limpios o lanza error de validación.
function validarRegistro(cuerpo) {
  v.exigirObjeto(cuerpo);
  const hoy = hoyLima();
  const fechaNacimiento = v.fechaIso(cuerpo.fechaNacimiento, { campo: 'fechaNacimiento', etiqueta: 'La fecha de nacimiento' });
  if (fechaNacimiento > hoy || fechaNacimiento < '1900-01-01') {
    throw errorDeValidacion('Ingresa una fecha de nacimiento válida.', 'fechaNacimiento');
  }
  const contrasena = v.contrasenaNueva(cuerpo.contrasena);
  if (cuerpo.confirmacion !== undefined && cuerpo.confirmacion !== contrasena) {
    throw errorDeValidacion('Las contraseñas no coinciden.', 'confirmacion');
  }
  return {
    dni: v.dni(cuerpo.dni),
    nombres: v.texto(cuerpo.nombres, { campo: 'nombres', etiqueta: 'Los nombres', minimo: 2, maximo: 50 }),
    apellidos: v.texto(cuerpo.apellidos, { campo: 'apellidos', etiqueta: 'Los apellidos', minimo: 2, maximo: 50 }),
    fechaNacimiento,
    sexo: v.opcionDeLista(cuerpo.sexo, ['F', 'M'], { campo: 'sexo', etiqueta: 'El sexo' }),
    telefono: v.telefono(cuerpo.telefono),
    correo: v.correo(cuerpo.correo),
    direccion: v.texto(cuerpo.direccion, { campo: 'direccion', etiqueta: 'La dirección', maximo: 100, opcional: true }),
    contrasena,
  };
}

// Recibe el cuerpo de registro y el secreto del token.
// Reglas: el DNI y el correo no pueden estar registrados; el usuario y su ficha de paciente se crean juntos.
// Devuelve { token, usuario } para entrar directamente.
export async function registrarPaciente(cuerpo, secreto) {
  const datos = validarRegistro(cuerpo);
  // La contraseña nunca se guarda en claro: se almacena su hash bcrypt.
  const hash = await bcrypt.hash(datos.contrasena, COSTO_BCRYPT);

  // Transacción: el usuario y su ficha de paciente se crean juntos o no se crea ninguno.
  const idUsuario = await transaccion(async (cliente) => {
    // Verificación de duplicados por DNI y correo.
    const { rows: existentes } = await cliente.query(
      'select dni, correo from usuario where dni = $1 or lower(correo) = $2',
      [datos.dni, datos.correo],
    );
    if (existentes.some((fila) => fila.dni === datos.dni)) {
      throw conflicto('Este DNI ya tiene una cuenta. Inicia sesión.', 'dni-duplicado');
    }
    if (existentes.length) throw conflicto('Este correo ya está registrado.', 'correo-duplicado');

    // Inserción del usuario y luego de la ficha de paciente.
    const { rows: [usuario] } = await cliente.query(
      `insert into usuario (nombres, apellidos, dni, telefono, correo, contrasena)
       values ($1, $2, $3, $4, $5, $6) returning id_usuario`,
      [datos.nombres, datos.apellidos, datos.dni, datos.telefono, datos.correo, hash],
    );
    await cliente.query(
      'insert into paciente (id_paciente, fecha_nacimiento, direccion, sexo) values ($1, $2, $3, $4)',
      [usuario.id_usuario, datos.fechaNacimiento, datos.direccion, datos.sexo],
    );
    return usuario.id_usuario;
  });

  // Se lee la cuenta recién creada para devolver la sesión.
  const { rows: [fila] } = await consultar(`${SQL_USUARIO} where u.id_usuario = $1`, [idUsuario]);
  if (!fila) throw noEncontrado('No se pudo recuperar la cuenta creada.');
  const usuario = serializarUsuario(fila);
  return { token: firmarToken(usuario, secreto), usuario };
}

// Recibe la bandera de configuración del registro.
// Lanza 403 si el registro de pacientes está deshabilitado.
export function exigirRegistroHabilitado(habilitado) {
  if (!habilitado) throw sinPermiso('El registro de nuevos pacientes no está habilitado.');
}
