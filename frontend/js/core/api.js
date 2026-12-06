// Cliente HTTP de la API.
// Envía las solicitudes con el token JWT, traduce las respuestas de error a ErrorDeApi y guarda el token
// y el usuario en sessionStorage. Si el servidor responde 401, cierra la sesión y vuelve al login.

import { API_URL } from '../config.js';

const CLAVE_TOKEN = 'clinica-san-antonio:token';
const CLAVE_USUARIO = 'clinica-san-antonio:usuario';
const TIEMPO_ESPERA_MS = 75_000;
const RETRASO_AVISO_MS = 2_500;
const RUTAS_SIN_CIERRE_POR_401 = ['/auth/login', '/auth/registro'];
const PAGINA_DE_ACCESO = 'login.html';

const MENSAJE_SIN_CONFIGURAR = 'El servidor no está configurado. Define API_URL_PRODUCCION en js/config.js.';
const MENSAJE_SIN_CONEXION = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo nuevamente.';
const MENSAJE_NO_DISPONIBLE = 'El servidor no está disponible en este momento. Inténtalo nuevamente en un minuto.';
const MENSAJE_TIEMPO_AGOTADO = 'El servidor tardó demasiado en responder. Inténtalo nuevamente en un minuto.';

// Error que devuelve el servidor, con mensaje en español, código y estado HTTP.
export class ErrorDeApi extends Error {
  constructor(mensaje, { codigo = 'error', estado = 0, campo = null } = {}) {
    super(mensaje);
    this.name = 'ErrorDeApi';
    this.codigo = codigo;
    this.estado = estado;
    this.campo = campo;
  }
}

// Lee el token JWT guardado en esta pestaña.
export function leerToken() {
  try {
    return sessionStorage.getItem(CLAVE_TOKEN);
  } catch {
    return null;
  }
}

// Guarda el token JWT de la sesión (se borra al cerrar la pestaña).
export function guardarToken(token) {
  try {
    sessionStorage.setItem(CLAVE_TOKEN, token);
  } catch (error) {
    console.warn('No se pudo guardar la sesión en este navegador.', error);
  }
}

// Borra el token y el usuario de la sesión.
export function eliminarToken() {
  try {
    sessionStorage.removeItem(CLAVE_TOKEN);
    sessionStorage.removeItem(CLAVE_USUARIO);
  } catch (error) {
    console.warn('No se pudo borrar la sesión de este navegador.', error);
  }
}

// Lee el usuario autenticado guardado en la sesión.
export function leerUsuario() {
  try {
    return JSON.parse(sessionStorage.getItem(CLAVE_USUARIO));
  } catch {
    return null;
  }
}

// Guarda el usuario autenticado para mostrarlo en el encabezado.
export function guardarUsuario(usuario) {
  try {
    sessionStorage.setItem(CLAVE_USUARIO, JSON.stringify(usuario));
  } catch (error) {
    console.warn('No se pudo guardar el usuario en este navegador.', error);
  }
}

// Cierra la sesión y vuelve al login cuando el servidor responde 401.
function cerrarSesionPorExpiracion() {
  eliminarToken();
  if (!location.pathname.endsWith(PAGINA_DE_ACCESO)) location.replace(PAGINA_DE_ACCESO);
}

// Lee el cuerpo JSON de una respuesta (null si está vacío o no es JSON).
async function leerCuerpo(respuesta) {
  const texto = await respuesta.text();
  try {
    return texto ? JSON.parse(texto) : null;
  } catch {
    return null;
  }
}

// Convierte una respuesta de error en un ErrorDeApi con mensaje legible.
function crearErrorDeRespuesta(respuesta, cuerpo) {
  if (!cuerpo?.mensaje) {
    return new ErrorDeApi(MENSAJE_NO_DISPONIBLE, { codigo: 'servidor-no-disponible', estado: respuesta.status });
  }
  return new ErrorDeApi(cuerpo.mensaje, { codigo: cuerpo.codigo, estado: respuesta.status, campo: cuerpo.campo ?? null });
}

// Llama a la API con el token JWT; lanza ErrorDeApi si falla o no hay conexión.
export async function solicitar(metodo, ruta, { cuerpo, alTardar } = {}) {
  if (!API_URL) throw new ErrorDeApi(MENSAJE_SIN_CONFIGURAR, { codigo: 'sin-configuracion' });

  const controlador = new AbortController();
  const limite = setTimeout(() => controlador.abort(), TIEMPO_ESPERA_MS);
  const aviso = alTardar ? setTimeout(() => alTardar(true), RETRASO_AVISO_MS) : null;
  const token = leerToken();

  try {
    const respuesta = await fetch(`${API_URL}${ruta}`, {
      method: metodo,
      headers: {
        ...(cuerpo === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      signal: controlador.signal,
    });
    const datos = await leerCuerpo(respuesta);
    if (respuesta.ok) return datos;
    if (respuesta.status === 401 && !RUTAS_SIN_CIERRE_POR_401.includes(ruta)) cerrarSesionPorExpiracion();
    throw crearErrorDeRespuesta(respuesta, datos);
  } catch (error) {
    if (error instanceof ErrorDeApi) throw error;
    const mensaje = error.name === 'AbortError' ? MENSAJE_TIEMPO_AGOTADO : MENSAJE_SIN_CONEXION;
    throw new ErrorDeApi(mensaje, { codigo: 'sin-conexion' });
  } finally {
    clearTimeout(limite);
    if (aviso) {
      clearTimeout(aviso);
      alTardar(false);
    }
  }
}
