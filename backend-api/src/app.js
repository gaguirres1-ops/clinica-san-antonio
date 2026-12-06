// Aplicación Express de la API.
// Ensambla la seguridad (helmet, CORS, límite de solicitudes), el registro de peticiones,
// las rutas de cada módulo y el manejo final de errores. No abre el puerto: eso lo hace server.js.

import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { consultar } from './db.js';
import { crearAutenticacion } from './middleware/auth.js';
import { crearManejadorDeErrores, registrarSolicitudes, rutaNoEncontrada } from './middleware/errores.js';
import { crearRutasDeAdministracion } from './routes/administracion.js';
import { crearRutasDeAuth } from './routes/auth.js';
import { crearRutasDeCatalogo } from './routes/catalogo.js';
import { crearRutasDeCitas } from './routes/citas.js';
import { crearRutasDeHorarios } from './routes/horarios.js';
import { crearRutasDeNotificaciones } from './routes/notificaciones.js';

const LIMITE_CUERPO = '100kb';
const VENTANA_MS = 15 * 60 * 1000;

// Crea un limitador de solicitudes por IP.
function crearLimitador({ ventanaMs, maximo, codigo, mensaje, omitirExitosas = false }) {
  return rateLimit({
    windowMs: ventanaMs,
    limit: maximo,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: omitirExitosas,
    handler: (_req, res) => res.status(429).json({ codigo, mensaje }),
  });
}

// Arma la aplicación Express con seguridad, CORS y rutas.
export function crearApp(configuracion, opciones = {}) {
  const {
    limiteLogin = 10,
    limiteGlobal = 600,
    ventanaLoginMs = VENTANA_MS,
    silencioso = false,
  } = opciones;

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({
    origin(origen, devolver) {
      if (!origen || configuracion.corsOrigins.includes(origen)) return devolver(null, true);
      return devolver(null, false);
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    maxAge: 600,
  }));
  if (!silencioso) app.use(registrarSolicitudes);
  app.use(express.json({ limit: LIMITE_CUERPO }));
  app.use(crearLimitador({
    ventanaMs: VENTANA_MS,
    maximo: limiteGlobal,
    codigo: 'demasiadas-solicitudes',
    mensaje: 'Hiciste demasiadas solicitudes. Espera unos minutos e inténtalo nuevamente.',
  }));

  app.get('/health', async (_req, res) => {
    try {
      await consultar('select 1');
      res.json({ estado: 'ok' });
    } catch (error) {
      if (!silencioso) console.error('[health] La base de datos no respondió:', error.code ?? error.message);
      res.status(503).json({ estado: 'sin-base-de-datos' });
    }
  });

  const autenticar = crearAutenticacion(configuracion.jwtSecret);
  const limitadorDeLogin = crearLimitador({
    ventanaMs: ventanaLoginMs,
    maximo: limiteLogin,
    codigo: 'demasiados-intentos',
    mensaje: 'Demasiados intentos de ingreso. Espera 15 minutos e inténtalo nuevamente.',
    omitirExitosas: true,
  });

  app.use('/auth', crearRutasDeAuth({ autenticar, limitadorDeLogin, configuracion }));
  app.use('/citas', crearRutasDeCitas({ autenticar }));
  app.use('/horarios', crearRutasDeHorarios({ autenticar }));
  app.use('/notificaciones', crearRutasDeNotificaciones({ autenticar }));
  app.use(['/especialidades', '/medicos'], autenticar);
  app.use(crearRutasDeCatalogo());
  app.use(['/reembolsos', '/pacientes'], autenticar);
  app.use(crearRutasDeAdministracion());

  app.use(rutaNoEncontrada);
  app.use(crearManejadorDeErrores({ silencioso }));
  return app;
}
