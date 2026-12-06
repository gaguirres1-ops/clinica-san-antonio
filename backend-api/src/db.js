// Acceso a PostgreSQL (Supabase).
// Mantiene un pool de conexiones y ofrece dos operaciones: consultar (una consulta suelta) y
// transaccion (varias consultas que se confirman juntas o se revierten completas).

import pg from 'pg';

pg.types.setTypeParser(1082, (valor) => valor);
pg.types.setTypeParser(1083, (valor) => valor);
pg.types.setTypeParser(1700, (valor) => Number.parseFloat(valor));

const LIMITE_CONEXIONES = 10;
const TIEMPO_INACTIVIDAD_MS = 30_000;
const TIEMPO_CONEXION_MS = 15_000;

let pool = null;

// Crea el pool de conexiones a PostgreSQL.
export function iniciarPool(databaseUrl) {
  if (pool) return pool;
  pool = new pg.Pool({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: false },
    max: LIMITE_CONEXIONES,
    idleTimeoutMillis: TIEMPO_INACTIVIDAD_MS,
    connectionTimeoutMillis: TIEMPO_CONEXION_MS,
  });
  pool.on('error', (error) => {
    console.error('[db] Error en una conexión inactiva del pool:', error.code ?? error.message);
  });
  return pool;
}

// Devuelve el pool activo.
function obtenerPool() {
  if (!pool) throw new Error('El pool de conexiones no está iniciado.');
  return pool;
}

// Ejecuta una consulta parametrizada.
export function consultar(texto, parametros = []) {
  return obtenerPool().query(texto, parametros);
}

// Ejecuta varias consultas en una transacción (confirma o revierte).
export async function transaccion(operacion) {
  const cliente = await obtenerPool().connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await operacion(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (error) {
    try {
      await cliente.query('ROLLBACK');
    } catch (errorRollback) {
      console.error('[db] No se pudo revertir la transacción:', errorRollback.code ?? errorRollback.message);
    }
    throw error;
  } finally {
    cliente.release();
  }
}

// Cierra las conexiones al terminar.
export async function cerrarPool() {
  if (!pool) return;
  const actual = pool;
  pool = null;
  await actual.end();
}
