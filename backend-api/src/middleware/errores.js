// Manejo de errores y registro de solicitudes.
// Traduce cualquier error (de negocio, de base de datos o inesperado) a una respuesta { codigo, mensaje }
// sin exponer detalles internos, y registra cada petición sin datos personales.

import { ErrorHttp } from '../errores.js';

const MENSAJES_POR_RESTRICCION = {
  uq_cita_activa_por_horario: { estado: 409, codigo: 'horario-no-disponible', mensaje: 'Este horario acaba de ser ocupado. Selecciona otra opción para continuar.' },
  usuario_dni_key: { estado: 409, codigo: 'dni-duplicado', mensaje: 'Este DNI ya tiene una cuenta. Inicia sesión.' },
  usuario_correo_key: { estado: 409, codigo: 'correo-duplicado', mensaje: 'Este correo ya está registrado.' },
  ex_horario_sin_cruce: { estado: 422, codigo: 'horario-cruzado', mensaje: 'Ese espacio ya tiene un horario registrado. Elige uno sin registrar.' },
  pago_codigo_transaccion_key: { estado: 409, codigo: 'transaccion-duplicada', mensaje: 'No se pudo generar el código de transacción. Inténtalo nuevamente.' },
  pago_id_cita_key: { estado: 409, codigo: 'pago-duplicado', mensaje: 'Esta cita ya tiene un pago registrado.' },
};

const POR_CODIGO_POSTGRES = {
  '23505': { estado: 409, codigo: 'duplicado', mensaje: 'Ya existe un registro con esos datos.' },
  '23514': { estado: 422, codigo: 'restriccion-incumplida', mensaje: 'Los datos no cumplen una regla del sistema.' },
  '23P01': { estado: 422, codigo: 'horario-cruzado', mensaje: 'Ese espacio ya tiene un horario registrado. Elige uno sin registrar.' },
  '23503': { estado: 422, codigo: 'referencia-invalida', mensaje: 'La operación hace referencia a un dato que no existe o que aún se usa.' },
  '23502': { estado: 400, codigo: 'validacion', mensaje: 'Falta un dato obligatorio.' },
  '22001': { estado: 400, codigo: 'validacion', mensaje: 'Un dato supera la longitud permitida.' },
  '22003': { estado: 400, codigo: 'validacion', mensaje: 'Un número está fuera del rango permitido.' },
  '22007': { estado: 400, codigo: 'validacion', mensaje: 'Una fecha no es válida.' },
  '22P02': { estado: 400, codigo: 'validacion', mensaje: 'Un dato no tiene el formato esperado.' },
};

// Responde 404 a rutas que no existen.
export function rutaNoEncontrada(req, _res, siguiente) {
  siguiente(new ErrorHttp(404, 'ruta-inexistente', 'La ruta solicitada no existe.'));
}

// Traduce errores técnicos a respuestas con código y mensaje.
function traducir(error) {
  if (error instanceof ErrorHttp) {
    return { estado: error.estado, cuerpo: { codigo: error.codigo, mensaje: error.message, ...error.extra } };
  }
  if (error.type === 'entity.parse.failed') {
    return { estado: 400, cuerpo: { codigo: 'json-invalido', mensaje: 'El cuerpo de la solicitud no es un JSON válido.' } };
  }
  if (error.type === 'entity.too.large') {
    return { estado: 413, cuerpo: { codigo: 'cuerpo-demasiado-grande', mensaje: 'La solicitud es demasiado grande.' } };
  }
  const porRestriccion = MENSAJES_POR_RESTRICCION[error.constraint];
  const regla = porRestriccion ?? POR_CODIGO_POSTGRES[error.code];
  if (regla) return { estado: regla.estado, cuerpo: { codigo: regla.codigo, mensaje: regla.mensaje } };
  return null;
}

// Crea el manejador final de errores.
export function crearManejadorDeErrores({ silencioso = false } = {}) {
  return function manejarError(error, req, res, _siguiente) {
    const traducido = traducir(error);
    if (traducido) {
      return res.status(traducido.estado).json(traducido.cuerpo);
    }
    if (!silencioso) {
      const detalle = error.code
        ? `pg=${error.code}${error.constraint ? ` restriccion=${error.constraint}` : ''}${error.table ? ` tabla=${error.table}` : ''}`
        : `${error.name}: ${error.message}`;
      console.error(`[error] ${req.method} ${req.path} -> ${detalle}`);
    }
    return res.status(500).json({ codigo: 'error-interno', mensaje: 'Ocurrió un error inesperado. Inténtalo nuevamente en unos minutos.' });
  };
}

// Registra cada solicitud sin datos personales.
export function registrarSolicitudes(req, res, siguiente) {
  const inicio = process.hrtime.bigint();
  res.on('finish', () => {
    const milisegundos = Number(process.hrtime.bigint() - inicio) / 1e6;
    console.log(`[http] ${req.method} ${req.path} ${res.statusCode} ${milisegundos.toFixed(0)}ms`);
  });
  siguiente();
}
