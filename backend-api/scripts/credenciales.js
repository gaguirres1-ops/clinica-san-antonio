import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearApp } from '../src/app.js';
import { leerConfiguracion } from '../src/config.js';
import { cerrarPool, iniciarPool } from '../src/db.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RUTA_SEED = path.join(raiz, 'database', '02_seed.sql');
const RUTA_SALIDA = path.join(raiz, 'docs', 'CREDENCIALES_DEMO.txt');
const URL_LOGIN_LOCAL = 'http://localhost:5500/login.html';
const SOLO_VERIFICAR = process.argv.includes('--solo-verificar');

function extraerBloque(sql, inicio, fin) {
  const desde = sql.indexOf(inicio);
  if (desde < 0) throw new Error(`No se encontró «${inicio}» en 02_seed.sql.`);
  const hasta = fin ? sql.indexOf(fin, desde + inicio.length) : sql.length;
  return sql.slice(desde, hasta < 0 ? sql.length : hasta);
}

function leerSeed() {
  const sql = fs.readFileSync(RUTA_SEED, 'utf8');
  const clave = /v_clave text := '([^']+)'/.exec(sql)?.[1];
  if (!clave) throw new Error('No se encontró la contraseña de demostración (v_clave) en 02_seed.sql.');

  const bloqueAdministrador = extraerBloque(sql, '-- Administrador', '-- Pacientes');
  const administrador = /values \('([^']+)', '([^']+)', '(\d{8})'/.exec(bloqueAdministrador);
  const cargo = /select id_usuario, '([^']+)' from usuario where dni = '(\d{8})'/.exec(bloqueAdministrador);
  if (!administrador || !cargo) throw new Error('No se pudo leer el administrador de 02_seed.sql.');

  const bloquePacientes = extraerBloque(sql, 'insert into usuario (nombres, apellidos, dni, telefono, correo, contrasena)\n  select p.nombres', 'insert into paciente');
  const pacientes = [...bloquePacientes.matchAll(/\('([^']+)',\s*'([^']+)',\s*'(\d{8})',\s*'(\d{9})',\s*'([^']+)'\)/g)]
    .map(([, nombres, apellidos, dni]) => ({ nombre: `${nombres} ${apellidos}`, dni }));

  const bloqueMedicos = extraerBloque(sql, '-- Médicos', 'insert into medico_especialidad');
  const nombres = [...bloqueMedicos.matchAll(/^\s*\('([^']+)',\s*'([^']+)',\s*'(\d{8})'\)/gm)];
  const detalles = new Map([...bloqueMedicos.matchAll(/\('(\d{8})',\s*'\d+',\s*(?:'\d+'|null),\s*'(Dra?\.)',\s*\d+,\s*'([^']+)'\)/g)]
    .map(([, dni, titulo, consultorio]) => [dni, { titulo, consultorio }]));
  const bloqueEspecialidades = extraerBloque(sql, 'insert into medico_especialidad', '-- Una agenda por médico');
  const especialidades = new Map([...bloqueEspecialidades.matchAll(/\('(\d{8})',\s*'([^']+)'\)/g)].map(([, dni, nombre]) => [dni, nombre]));

  const medicos = nombres.map(([, nombre, apellidos, dni]) => ({
    nombre: `${detalles.get(dni)?.titulo ?? 'Dr.'} ${nombre} ${apellidos}`,
    dni,
    especialidad: especialidades.get(dni) ?? '—',
    consultorio: detalles.get(dni)?.consultorio ?? '—',
  }));

  if (!pacientes.length || !medicos.length) throw new Error('No se pudieron leer los pacientes o médicos de 02_seed.sql.');
  return {
    clave,
    administradores: [{ nombre: `${administrador[1]} ${administrador[2]}`, dni: administrador[3], cargo: cargo[1] }],
    medicos,
    pacientes,
  };
}

function tabla(columnas, filas) {
  const anchos = columnas.map((columna, indice) => Math.max(columna.length, ...filas.map((fila) => String(fila[indice]).length)));
  const linea = (fila) => fila.map((celda, indice) => String(celda).padEnd(anchos[indice])).join('  ');
  return [linea(columnas), anchos.map((ancho) => '-'.repeat(ancho)).join('  '), ...filas.map(linea)].join('\n');
}

function redactar(datos) {
  return [
    '================================================================================',
    ' CLÍNICA SAN ANTONIO · CREDENCIALES DE DEMOSTRACIÓN',
    '================================================================================',
    '',
    'ADVERTENCIA: son datos de DEMOSTRACIÓN con una contraseña compartida. Cámbialas',
    'o elimina estas cuentas antes de cualquier uso real. No subas este archivo a',
    'GitHub (ya está en .gitignore).',
    '',
    `Contraseña de todas las cuentas : ${datos.clave}`,
    `Login local (frontend)          : ${URL_LOGIN_LOCAL}`,
    'API local                       : http://localhost:3000',
    '',
    'Cómo ingresar: en el login elige la pestaña del rol, escribe el DNI como',
    'usuario y la contraseña de arriba.',
    '',
    '--------------------------------------------------------------------------------',
    ' ADMINISTRADOR  ·  pestaña «Administrador»',
    '--------------------------------------------------------------------------------',
    tabla(['Nombre', 'Rol', 'DNI (usuario)', 'Contraseña', 'Cargo'],
      datos.administradores.map((fila) => [fila.nombre, 'Administrador', fila.dni, datos.clave, fila.cargo])),
    '',
    '--------------------------------------------------------------------------------',
    ' MÉDICOS  ·  pestaña «Médico»',
    '--------------------------------------------------------------------------------',
    tabla(['Nombre', 'Rol', 'DNI (usuario)', 'Contraseña', 'Especialidad', 'Consultorio'],
      datos.medicos.map((fila) => [fila.nombre, 'Médico', fila.dni, datos.clave, fila.especialidad, fila.consultorio])),
    '',
    '--------------------------------------------------------------------------------',
    ' PACIENTES  ·  pestaña «Paciente»',
    '--------------------------------------------------------------------------------',
    tabla(['Nombre', 'Rol', 'DNI (usuario)', 'Contraseña'],
      datos.pacientes.map((fila) => [fila.nombre, 'Paciente', fila.dni, datos.clave])),
    '',
  ].join('\n');
}

async function verificar(datos, configuracion) {
  iniciarPool(configuracion.databaseUrl);
  const app = crearApp(configuracion, { silencioso: true, limiteLogin: 10_000, limiteGlobal: 100_000 });
  const servidor = await new Promise((resolver) => { const s = app.listen(0, '127.0.0.1', () => resolver(s)); });
  const base = `http://127.0.0.1:${servidor.address().port}`;

  const cuentas = [
    ...datos.administradores.map((fila) => ({ ...fila, grupo: 'administrador' })),
    ...datos.medicos.map((fila) => ({ ...fila, grupo: 'medico' })),
    ...datos.pacientes.map((fila) => ({ ...fila, grupo: 'paciente' })),
  ];
  const resultados = [];
  for (const cuenta of cuentas) {
    const respuesta = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dni: cuenta.dni, contrasena: datos.clave, grupo: cuenta.grupo }),
    });
    const cuerpo = await respuesta.json().catch(() => ({}));
    const correcto = respuesta.status === 200 && cuerpo.usuario?.rol === cuenta.grupo && Boolean(cuerpo.token);
    resultados.push({ nombre: cuenta.nombre, rol: cuenta.grupo, dni: cuenta.dni, resultado: correcto ? 'PASS' : `FAIL (${respuesta.status})` });
  }
  await new Promise((listo) => servidor.close(listo));
  await cerrarPool();
  return resultados;
}

async function principal() {
  const datos = leerSeed();
  if (!SOLO_VERIFICAR) {
    fs.mkdirSync(path.dirname(RUTA_SALIDA), { recursive: true });
    fs.writeFileSync(RUTA_SALIDA, redactar(datos), 'utf8');
    console.log(`Archivo generado: ${path.relative(raiz, RUTA_SALIDA)} (${datos.administradores.length} administrador, ${datos.medicos.length} médicos, ${datos.pacientes.length} pacientes)`);
  }
  const resultados = await verificar(datos, leerConfiguracion());
  console.table(resultados);
  const fallidas = resultados.filter((fila) => fila.resultado !== 'PASS');
  console.log(fallidas.length ? `FALLARON ${fallidas.length} de ${resultados.length} cuentas.` : `Todas las cuentas (${resultados.length}) inician sesión correctamente.`);
  process.exitCode = fallidas.length ? 1 : 0;
}

principal().catch((error) => {
  console.error('credenciales falló:', error.message);
  process.exitCode = 1;
});
