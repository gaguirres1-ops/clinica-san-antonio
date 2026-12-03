import { leerConfiguracion } from '../src/config.js';
import { cerrarPool, consultar, iniciarPool } from '../src/db.js';

const TABLAS_ESPERADAS = [
  'usuario', 'administrador', 'paciente', 'especialidad', 'medico', 'medico_especialidad',
  'agenda_medica', 'horario', 'cita', 'cita_evento', 'pago', 'solicitud_reembolso',
  'historial_clinico', 'diagnostico', 'notificacion', 'destinatario_notificacion',
];

async function verificar() {
  const configuracion = leerConfiguracion();
  iniciarPool(configuracion.databaseUrl);

  const { rows: [conexion] } = await consultar('select current_database() as base, now() as ahora');
  console.log(`Conexión correcta a la base "${conexion.base}" (${conexion.ahora.toISOString()}).`);

  const { rows } = await consultar(
    "select tablename from pg_tables where schemaname = 'public'",
  );
  const existentes = new Set(rows.map((fila) => fila.tablename));
  const faltantes = TABLAS_ESPERADAS.filter((tabla) => !existentes.has(tabla));
  if (faltantes.length) {
    console.error(`FALTAN ${faltantes.length} tablas: ${faltantes.join(', ')}. Ejecuta database/01_schema.sql y 02_seed.sql en Supabase.`);
    process.exitCode = 1;
    return;
  }
  console.log(`Las ${TABLAS_ESPERADAS.length} tablas esperadas existen.`);

  const conteos = await Promise.all(
    ['usuario', 'medico', 'paciente', 'administrador', 'horario', 'cita'].map(async (tabla) => {
      const { rows: [fila] } = await consultar(`select count(*)::int as total from ${tabla}`);
      return `${tabla}: ${fila.total}`;
    }),
  );
  console.log(`Registros -> ${conteos.join(' · ')}`);
}

verificar()
  .catch((error) => {
    console.error('db:check falló:', error.code ?? '', error.message);
    process.exitCode = 1;
  })
  .finally(cerrarPool);
