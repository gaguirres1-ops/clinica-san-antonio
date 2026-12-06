// Validación de la entrada.
// Cada función revisa un dato recibido (texto, entero, fecha, hora, DNI, teléfono, correo, contraseña,
// opciones y paginación), lo normaliza y lanza un error 400 con el campo afectado si no es válido.

import { errorDeValidacion } from './errores.js';

const PATRON_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const PATRON_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const PATRON_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAXIMO_ENTERO = 2_147_483_647;

export const LONGITUD_MINIMA_CONTRASENA = 8;
export const LONGITUD_MAXIMA_CONTRASENA = 64;

// Exige que el cuerpo sea un objeto JSON.
export function exigirObjeto(cuerpo) {
  if (cuerpo === null || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) {
    throw errorDeValidacion('El cuerpo de la solicitud debe ser un objeto JSON.');
  }
  return cuerpo;
}

// Valida un texto (obligatorio, mínimo y máximo).
export function texto(valor, { campo, etiqueta = campo, minimo = 1, maximo, opcional = false }) {
  if (valor === undefined || valor === null || (typeof valor === 'string' && valor.trim() === '')) {
    if (opcional) return null;
    throw errorDeValidacion(`${etiqueta} es obligatorio.`, campo);
  }
  if (typeof valor !== 'string') throw errorDeValidacion(`${etiqueta} debe ser texto.`, campo);
  const limpio = valor.trim();
  if (limpio.length < minimo) throw errorDeValidacion(`${etiqueta} debe tener al menos ${minimo} caracteres.`, campo);
  if (maximo && limpio.length > maximo) throw errorDeValidacion(`${etiqueta} admite hasta ${maximo} caracteres.`, campo);
  return limpio;
}

// Valida un número entero.
export function entero(valor, { campo, etiqueta = campo, opcional = false }) {
  if (valor === undefined || valor === null || valor === '') {
    if (opcional) return null;
    throw errorDeValidacion(`${etiqueta} es obligatorio.`, campo);
  }
  const numero = typeof valor === 'number' ? valor : Number(valor);
  if (!Number.isInteger(numero) || numero < 1 || numero > MAXIMO_ENTERO) {
    throw errorDeValidacion(`${etiqueta} no es válido.`, campo);
  }
  return numero;
}

// Valida el id numérico de la ruta.
export function idDeRuta(valor, campo = 'id') {
  return entero(valor, { campo, etiqueta: 'El identificador' });
}

// Valida una fecha AAAA-MM-DD.
export function fechaIso(valor, { campo, etiqueta = campo, opcional = false }) {
  if (valor === undefined || valor === null || valor === '') {
    if (opcional) return null;
    throw errorDeValidacion(`${etiqueta} es obligatoria.`, campo);
  }
  if (typeof valor !== 'string' || !PATRON_FECHA.test(valor)) {
    throw errorDeValidacion(`${etiqueta} debe tener el formato AAAA-MM-DD.`, campo);
  }
  const [anio, mes, dia] = valor.split('-').map(Number);
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  if (fecha.getUTCFullYear() !== anio || fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) {
    throw errorDeValidacion(`${etiqueta} no es una fecha válida.`, campo);
  }
  return valor;
}

// Valida una hora HH:MM.
export function hora(valor, { campo, etiqueta = campo }) {
  if (typeof valor !== 'string' || !PATRON_HORA.test(valor)) {
    throw errorDeValidacion(`${etiqueta} debe tener el formato HH:MM.`, campo);
  }
  return valor;
}

// Valida un DNI de 8 dígitos.
export function dni(valor, campo = 'dni') {
  const limpio = typeof valor === 'string' ? valor.trim() : '';
  if (!/^\d{8}$/.test(limpio)) throw errorDeValidacion('El DNI debe tener 8 dígitos.', campo);
  return limpio;
}

// Valida un celular de 9 dígitos que empieza con 9.
export function telefono(valor, campo = 'telefono') {
  const limpio = typeof valor === 'string' ? valor.replace(/\s/g, '') : '';
  if (!/^9\d{8}$/.test(limpio)) throw errorDeValidacion('Ingresa un celular de 9 dígitos que empiece con 9.', campo);
  return limpio;
}

// Valida un correo electrónico.
export function correo(valor, campo = 'correo') {
  const limpio = texto(valor, { campo, etiqueta: 'El correo', maximo: 80 }).toLowerCase();
  if (!PATRON_CORREO.test(limpio)) throw errorDeValidacion('Ingresa un correo válido.', campo);
  return limpio;
}

// Valida una contraseña nueva (8+ caracteres, letras y números).
export function contrasenaNueva(valor, campo = 'contrasena') {
  if (typeof valor !== 'string' || valor.length < LONGITUD_MINIMA_CONTRASENA) {
    throw errorDeValidacion(`Usa al menos ${LONGITUD_MINIMA_CONTRASENA} caracteres.`, campo);
  }
  if (valor.length > LONGITUD_MAXIMA_CONTRASENA) {
    throw errorDeValidacion(`La contraseña admite hasta ${LONGITUD_MAXIMA_CONTRASENA} caracteres.`, campo);
  }
  if (!/[A-Za-z]/.test(valor) || !/\d/.test(valor)) {
    throw errorDeValidacion('Combina letras y números.', campo);
  }
  return valor;
}

// Valida que el valor sea una de las opciones permitidas.
export function opcionDeLista(valor, opciones, { campo, etiqueta = campo, opcional = false }) {
  if (valor === undefined || valor === null || valor === '') {
    if (opcional) return null;
    throw errorDeValidacion(`${etiqueta} es obligatorio.`, campo);
  }
  if (!opciones.includes(valor)) throw errorDeValidacion(`${etiqueta} no es válido.`, campo);
  return valor;
}

// Convierte un parámetro de consulta en booleano.
export function booleanoDeConsulta(valor) {
  return valor === 'true' || valor === '1';
}

// Lee límite y desplazamiento de la consulta.
export function paginacion(consulta, { limitePorDefecto = 50, limiteMaximo = 200 } = {}) {
  const limite = consulta.limite === undefined ? limitePorDefecto : entero(consulta.limite, { campo: 'limite', etiqueta: 'El límite' });
  const desplazamiento = consulta.desplazamiento === undefined ? 0 : Number(consulta.desplazamiento);
  if (!Number.isInteger(desplazamiento) || desplazamiento < 0) {
    throw errorDeValidacion('El desplazamiento no es válido.', 'desplazamiento');
  }
  return { limite: Math.min(limite, limiteMaximo), desplazamiento };
}
