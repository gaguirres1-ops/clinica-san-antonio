// Punto de entrada de la API.
// Lee la configuración, abre el pool de PostgreSQL, levanta Express en el puerto indicado y
// cierra todo de forma ordenada al recibir SIGTERM (por ejemplo, cuando Render reinicia el servicio).

import { crearApp } from './app.js';
import { leerConfiguracion } from './config.js';
import { cerrarPool, iniciarPool } from './db.js';

const TIEMPO_MAXIMO_CIERRE_MS = 10_000;

let configuracion;
try {
  configuracion = leerConfiguracion();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

iniciarPool(configuracion.databaseUrl);
const app = crearApp(configuracion);
const servidor = app.listen(configuracion.port, '0.0.0.0', () => {
  console.log(`[api] Clínica San Antonio escuchando en el puerto ${configuracion.port} (CORS: ${configuracion.corsOrigins.join(', ')})`);
});

let cerrando = false;
// Cierra el servidor y la base de datos al recibir SIGTERM.
async function cerrarOrdenadamente(senal) {
  if (cerrando) return;
  cerrando = true;
  console.log(`[api] ${senal} recibido: cerrando el servidor y las conexiones…`);
  const temporizador = setTimeout(() => {
    console.error('[api] El cierre tardó demasiado; se fuerza la salida.');
    process.exit(1);
  }, TIEMPO_MAXIMO_CIERRE_MS);
  temporizador.unref();
  servidor.close(async () => {
    await cerrarPool();
    process.exit(0);
  });
}

process.on('SIGTERM', () => cerrarOrdenadamente('SIGTERM'));
process.on('SIGINT', () => cerrarOrdenadamente('SIGINT'));
process.on('unhandledRejection', (motivo) => {
  console.error('[api] Promesa rechazada sin manejar:', motivo instanceof Error ? `${motivo.name}: ${motivo.message}` : motivo);
});
