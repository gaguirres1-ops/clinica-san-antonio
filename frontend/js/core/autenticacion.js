import * as storage from './storage.js';
import { hoyISO } from './fechas.js';
import { ErrorDeApi, eliminarToken, guardarToken, leerToken, solicitar } from './api.js';

const CLAVE_USUARIO = 'clinica-san-antonio:usuario';
const LONGITUD_DNI = 8;
const LONGITUD_MINIMA_CONTRASENA = 8;
const COLECCION_POR_ROL = { paciente: 'pacientes', medico: 'medicos', administrador: 'administradores' };
const ERROR_CUENTA_NO_RECONOCIDA = 'Tu cuenta es válida, pero este panel aún no la reconoce. Usa una cuenta de demostración.';

export class ErrorDeAcceso extends Error {
  constructor(mensaje, campo = null) {
    super(mensaje);
    this.name = 'ErrorDeAcceso';
    this.campo = campo;
  }
}

export function esDniValido(dni) {
  return /^\d+$/.test(dni) && dni.length === LONGITUD_DNI;
}

export function validarContrasena(contrasena) {
  if (contrasena.length < LONGITUD_MINIMA_CONTRASENA) return `Usa al menos ${LONGITUD_MINIMA_CONTRASENA} caracteres.`;
  if (!/[A-Za-z]/.test(contrasena) || !/\d/.test(contrasena)) return 'Combina letras y números.';
  return '';
}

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

function traducirError(error) {
  if (!(error instanceof ErrorDeApi)) return error;
  const camposDeEntrada = { dni: 'dni', contrasena: 'contrasena', correo: 'correo', telefono: 'telefono' };
  return new ErrorDeAcceso(error.message, camposDeEntrada[error.campo] ?? null);
}

// TEMPORAL: se elimina al migrar el frontend a la API
function abrirSesionLegada(usuario) {
  const registro = storage.buscar(COLECCION_POR_ROL[usuario.rol], (item) => item.dni === usuario.dni);
  if (!registro) throw new ErrorDeAcceso(ERROR_CUENTA_NO_RECONOCIDA);
  const sesion = { rol: usuario.rol, usuarios: { [usuario.rol]: registro.id } };
  storage.guardarSesion(sesion);
  return sesion;
}

export function usuarioAutenticado() {
  try {
    return JSON.parse(sessionStorage.getItem(CLAVE_USUARIO));
  } catch {
    return null;
  }
}

function recordarUsuario(usuario) {
  try {
    sessionStorage.setItem(CLAVE_USUARIO, JSON.stringify(usuario));
  } catch (error) {
    console.warn('No se pudo guardar el usuario en este navegador.', error);
  }
}

export function haySesionActiva() {
  return Boolean(leerToken()) && storage.haySesionGuardada();
}

function abrirSesion(respuesta) {
  guardarToken(respuesta.token);
  try {
    recordarUsuario(respuesta.usuario);
    return abrirSesionLegada(respuesta.usuario);
  } catch (error) {
    cerrarSesion();
    throw error;
  }
}

export async function iniciarSesion({ identificador, contrasena, grupo, alTardar }) {
  if (!esDniValido(identificador)) throw new ErrorDeAcceso(`El DNI debe tener ${LONGITUD_DNI} dígitos.`, 'identificador');
  if (!contrasena) throw new ErrorDeAcceso('Ingresa tu contraseña.', 'contrasena');
  try {
    const respuesta = await solicitar('POST', '/auth/login', { cuerpo: { dni: identificador, contrasena, grupo }, alTardar });
    return abrirSesion(respuesta);
  } catch (error) {
    throw traducirError(error);
  }
}

export async function registrarPaciente(datos, { alTardar } = {}) {
  const errores = validarDatosDeRegistro(datos);
  const [primerCampo] = Object.keys(errores);
  if (primerCampo) throw new ErrorDeAcceso(errores[primerCampo], primerCampo);
  try {
    const respuesta = await solicitar('POST', '/auth/registro', {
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
    });
    return abrirSesion(respuesta);
  } catch (error) {
    throw traducirError(error);
  }
}

export async function recuperarSesion({ alTardar } = {}) {
  if (!leerToken()) return null;
  try {
    const { usuario } = await solicitar('GET', '/auth/me', { alTardar });
    recordarUsuario(usuario);
    return abrirSesionLegada(usuario);
  } catch {
    cerrarSesion();
    return null;
  }
}

export function cerrarSesion() {
  eliminarToken();
  try {
    sessionStorage.removeItem(CLAVE_USUARIO);
  } catch (error) {
    console.warn('No se pudo borrar el usuario de este navegador.', error);
  }
  storage.cerrarSesionGuardada();
}
