// Errores de la API.
// ErrorHttp lleva el estado HTTP, un código estable y un mensaje para el usuario; ErrorDeDominio
// representa reglas de negocio incumplidas (422) y las funciones auxiliares crean 400, 401, 403, 404 y 409.

export class ErrorHttp extends Error {
  constructor(estado, codigo, mensaje, extra = {}) {
    super(mensaje);
    this.name = 'ErrorHttp';
    this.estado = estado;
    this.codigo = codigo;
    this.extra = extra;
  }
}

export class ErrorDeDominio extends ErrorHttp {
  constructor(mensaje, codigo = 'regla-de-negocio', estado = 422) {
    super(estado, codigo, mensaje);
    this.name = 'ErrorDeDominio';
  }
}

export const errorDeValidacion = (mensaje, campo = null) => new ErrorHttp(400, 'validacion', mensaje, campo ? { campo } : {});
export const noAutenticado = (mensaje = 'Inicia sesión para continuar.') => new ErrorHttp(401, 'no-autenticado', mensaje);
export const sinPermiso = (mensaje = 'No tienes permiso para realizar esta acción.') => new ErrorHttp(403, 'sin-permiso', mensaje);
export const noEncontrado = (mensaje = 'No se encontró el recurso solicitado.', codigo = 'no-encontrado') => new ErrorHttp(404, codigo, mensaje);
export const conflicto = (mensaje, codigo = 'conflicto') => new ErrorHttp(409, codigo, mensaje);
