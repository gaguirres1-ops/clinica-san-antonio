// Autenticación y autorización.
// Firma y verifica el token JWT, comprueba que la cuenta siga activa y restringe rutas por rol.
// También incluye el envoltorio que pasa los errores asíncronos al manejador de errores.

import jwt from 'jsonwebtoken';
import { consultar } from '../db.js';
import { noAutenticado, sinPermiso } from '../errores.js';

const ALGORITMO = 'HS256';
export const DURACION_TOKEN = '8h';

// Firma el token JWT de un usuario.
export function firmarToken({ id, rol }, secreto) {
  return jwt.sign({ rol }, secreto, { subject: String(id), expiresIn: DURACION_TOKEN, algorithm: ALGORITMO });
}

// Crea el middleware que valida el token y la cuenta activa.
export function crearAutenticacion(secreto) {
  return async function autenticar(req, _res, siguiente) {
    try {
      const cabecera = req.get('authorization') ?? '';
      const [esquema, token] = cabecera.split(' ');
      if (esquema !== 'Bearer' || !token) throw noAutenticado();

      let carga;
      try {
        carga = jwt.verify(token, secreto, { algorithms: [ALGORITMO] });
      } catch {
        throw noAutenticado('Tu sesión expiró. Inicia sesión nuevamente.');
      }

      const id = Number(carga.sub);
      const { rows: [usuario] } = await consultar('select estado from usuario where id_usuario = $1', [id]);
      if (!usuario) throw noAutenticado('Tu sesión ya no es válida. Inicia sesión nuevamente.');
      if (usuario.estado !== 'activo') throw sinPermiso('Tu cuenta no está activa. Comunícate con administración.');

      req.usuario = { id, rol: carga.rol };
      siguiente();
    } catch (error) {
      siguiente(error);
    }
  };
}

// Crea un middleware que solo deja pasar a ciertos roles.
export function exigirRol(...roles) {
  return function verificarRol(req, _res, siguiente) {
    if (!roles.includes(req.usuario?.rol)) return siguiente(sinPermiso());
    return siguiente();
  };
}

export const manejar = (funcion) => (req, res, siguiente) => Promise.resolve(funcion(req, res)).catch(siguiente);
