// Reglas y operaciones de sesión del lado del cliente.
// Valida DNI, contraseña y datos de registro; inicia sesión, registra pacientes, recupera la sesión guardada
// y la cierra. Las usa acceso.js (login.html) y main.js (portal).

import { hoyISO } from './fechas.js';
import { ErrorDeApi, eliminarToken, guardarToken, guardarUsuario, leerToken, leerUsuario, solicitar } from './api.js';

const LONGITUD_DNI = 8;
const LONGITUD_MINIMA_CONTRASENA = 8;

export class ErrorDeAcceso extends Error {
  constructor(mensaje, campo = null) {
    super(mensaje);
    this.name = 'ErrorDeAcceso';
    this.campo = campo;
  }
}

// Comprueba que el DNI tenga exactamente 8 dígitos.
export function esDniValido(dni) {
  return /^\d+$/.test(dni) && dni.length === LONGITUD_DNI;
}

// Devuelve el mensaje de error de una contraseña débil, o vacío si es válida.
export function validarContrasena(contrasena) {
  if (contrasena.length < LONGITUD_MINIMA_CONTRASENA) return `Usa al menos ${LONGITUD_MINIMA_CONTRASENA} caracteres.`;
  if (!/[A-Za-z]/.test(contrasena) || !/\d/.test(contrasena)) return 'Combina letras y números.';
  return '';
}

// Valida el formulario de registro y devuelve un objeto con los errores por campo.
export function validarDatosDeRegistro(datos) {
  const errores = {};
  if (!esDniValido(datos.dni)) errores.dni = `El DNI debe tener ${LONGITUD_DNI} dígitos.`;
  if (datos.nombres.length < 2) errores.nombres = 'Ingresa tus nombres.';
  if (datos.apellidos.length < 2) errores.apellidos = 'Ingresa tus apellidos.';
  if (!datos.fechaNacimiento || datos.fechaNacimiento > hoyISO()) {
    errores.fechaNacimiento = 'Ingresa una fecha de nacimiento válida.';
  }
  if (!datos.sexo) errores.sexo = 'Selecciona una opción.';
  if (!/^9\d{8}$/.test(datos.telefono.replace(/\s/g, ''))) errores.telefono = 'Ingresa un celular de 9 dígitos que empiece con 9.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.correo)) errores.correo = 'Ingresa un correo válido.';
  const errorContrasena = validarContrasena(datos.contrasena);
  if (errorContrasena) errores.contrasena = errorContrasena;
  else if (datos.contrasena !== datos.confirmacion) errores.confirmacion = 'Las contraseñas no coinciden.';
  return errores;
}

// Convierte un error de la API en un error de acceso asociado al campo del formulario.
function traducirError(error) {
  if (!(error instanceof ErrorDeApi)) return error;
  const camposDeEntrada = { dni: 'dni', contrasena: 'contrasena', correo: 'correo', telefono: 'telefono' };
  return new ErrorDeAcceso(error.message, camposDeEntrada[error.campo] ?? null);
}

// Guarda el token y el usuario que devolvió el servidor.
function abrirSesion({ token, usuario }) {
  guardarToken(token);
  guardarUsuario(usuario);
  return usuario;
}

// Devuelve el usuario autenticado de esta pestaña (null si no hay sesión).
export function usuarioAutenticado() {
  return leerToken() ? leerUsuario() : null;
}

// Indica si hay token y usuario guardados.
export function haySesionActiva() {
  return Boolean(usuarioAutenticado());
}

// Inicia sesión contra POST /auth/login con DNI, contraseña y tipo de usuario.
export async function iniciarSesion({ identificador, contrasena, grupo, alTardar }) {
  if (!esDniValido(identificador)) throw new ErrorDeAcceso(`El DNI debe tener ${LONGITUD_DNI} dígitos.`, 'identificador');
  if (!contrasena) throw new ErrorDeAcceso('Ingresa tu contraseña.', 'contrasena');
  try {
    return abrirSesion(await solicitar('POST', '/auth/login', { cuerpo: { dni: identificador, contrasena, grupo }, alTardar }));
  } catch (error) {
    throw traducirError(error);
  }
}

// Crea una cuenta de paciente con POST /auth/registro y abre sesión.
export async function registrarPaciente(datos, { alTardar } = {}) {
  const errores = validarDatosDeRegistro(datos);
  const [primerCampo] = Object.keys(errores);
  if (primerCampo) throw new ErrorDeAcceso(errores[primerCampo], primerCampo);
  try {
    return abrirSesion(await solicitar('POST', '/auth/registro', {
      cuerpo: {
        dni: datos.dni,
        nombres: datos.nombres,
        apellidos: datos.apellidos,
        fechaNacimiento: datos.fechaNacimiento,
        sexo: datos.sexo,
        telefono: datos.telefono.replace(/\s/g, ''),
        correo: datos.correo.toLowerCase(),
        contrasena: datos.contrasena,
        confirmacion: datos.confirmacion,
      },
      alTardar,
    }));
  } catch (error) {
    throw traducirError(error);
  }
}

// Confirma el token guardado con GET /auth/me y renueva los datos del usuario.
export async function recuperarSesion({ alTardar } = {}) {
  if (!leerToken()) return null;
  try {
    const { usuario } = await solicitar('GET', '/auth/me', { alTardar });
    guardarUsuario(usuario);
    return usuario;
  } catch {
    cerrarSesion();
    return null;
  }
}

// Borra el token y el usuario de la sesión.
export function cerrarSesion() {
  eliminarToken();
}
