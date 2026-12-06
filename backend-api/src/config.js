// Configuración de la API.
// Lee las variables de entorno (.env), valida las obligatorias y las entrega como un objeto
// único: puerto, conexión a la base, secreto del JWT, orígenes permitidos para CORS y registro habilitado.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const carpetaApi = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(carpetaApi, '.env'), quiet: true });
dotenv.config({ path: path.join(carpetaApi, '..', '.env'), quiet: true });

const ORIGENES_LOCALES = ['http://localhost:5500', 'http://127.0.0.1:5500', 'http://localhost:3000'];
const LONGITUD_MINIMA_SECRETO = 32;

// Convierte un texto separado por comas en una lista.
function leerLista(valor) {
  return String(valor ?? '').split(',').map((elemento) => elemento.trim()).filter(Boolean);
}

// Lee y valida las variables de entorno.
export function leerConfiguracion(entorno = process.env) {
  const faltantes = [];
  const databaseUrl = entorno.DATABASE_URL?.trim();
  const jwtSecret = entorno.JWT_SECRET?.trim();
  const enProduccion = entorno.NODE_ENV === 'production';
  const origenes = leerLista(entorno.CORS_ORIGIN);

  if (!databaseUrl) faltantes.push('DATABASE_URL (cadena del Session pooler de Supabase)');
  if (!jwtSecret) faltantes.push(`JWT_SECRET (mínimo ${LONGITUD_MINIMA_SECRETO} caracteres)`);
  else if (jwtSecret.length < LONGITUD_MINIMA_SECRETO) faltantes.push(`JWT_SECRET es muy corto: usa al menos ${LONGITUD_MINIMA_SECRETO} caracteres`);
  if (enProduccion && !origenes.length) faltantes.push('CORS_ORIGIN (URL del frontend, separadas por comas)');

  if (faltantes.length) {
    throw new Error(`Configuración incompleta. Revisa las variables de entorno:\n - ${faltantes.join('\n - ')}`);
  }

  return Object.freeze({
    databaseUrl,
    jwtSecret,
    corsOrigins: origenes.length ? origenes : ORIGENES_LOCALES,
    port: Number(entorno.PORT) || 3000,
    registroHabilitado: String(entorno.REGISTRO_HABILITADO ?? 'false').toLowerCase() === 'true',
    enProduccion,
    zonaHoraria: 'America/Lima',
  });
}
