import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { crearApp } from '../src/app.js';
import { leerConfiguracion } from '../src/config.js';
import { cerrarPool, consultar, iniciarPool } from '../src/db.js';

export const CONTRASENA_DE_PRUEBA = 'Prueba2026x';
const HASH = bcrypt.hashSync(CONTRASENA_DE_PRUEBA, 4);

export function iniciarEntorno(opciones = {}) {
  const configuracion = { ...leerConfiguracion(), ...(opciones.configuracion ?? {}) };
  iniciarPool(configuracion.databaseUrl);
  const app = crearApp(configuracion, { silencioso: true, limiteLogin: 1000, limiteGlobal: 100000, ...(opciones.app ?? {}) });
  return new Promise((resolver) => {
    const servidor = app.listen(0, '127.0.0.1', () => {
      const base = `http://127.0.0.1:${servidor.address().port}`;
      resolver({
        configuracion,
        async cerrar() {
          await new Promise((listo) => servidor.close(listo));
        },
        async api(metodo, ruta, { token, cuerpo, crudo } = {}) {
          const cabeceras = {};
          if (token) cabeceras.Authorization = `Bearer ${token}`;
          if (cuerpo !== undefined || crudo !== undefined) cabeceras['Content-Type'] = 'application/json';
          const respuesta = await fetch(`${base}${ruta}`, {
            method: metodo,
            headers: cabeceras,
            body: crudo ?? (cuerpo === undefined ? undefined : JSON.stringify(cuerpo)),
          });
          const texto = await respuesta.text();
          let datos = null;
          try { datos = texto ? JSON.parse(texto) : null; } catch { datos = texto; }
          return { estado: respuesta.status, cuerpo: datos };
        },
      });
    });
  });
}

export async function cerrarBase() {
  await cerrarPool();
}

const aleatorio = (digitos) => String(randomInt(10 ** (digitos - 1), 10 ** digitos));

export class Fixtures {
  constructor() {
    this.usuarios = [];
    this.especialidades = [];
    this.citas = [];
    this.sufijo = aleatorio(8);
  }

  async crearEspecialidad(etiqueta) {
    const { rows: [fila] } = await consultar(
      'insert into especialidad (nombre, descripcion) values ($1, $2) returning id_especialidad',
      [`Prueba ${etiqueta} ${this.sufijo}`.slice(0, 40), 'Especialidad temporal de pruebas automáticas.'],
    );
    this.especialidades.push(fila.id_especialidad);
    return fila.id_especialidad;
  }

  async crearUsuario({ estado = 'activo' } = {}) {
    for (let intento = 0; intento < 10; intento += 1) {
      const dni = `8${aleatorio(7)}`;
      const { rows: existentes } = await consultar('select 1 from usuario where dni = $1', [dni]);
      if (existentes.length) continue;
      const { rows: [fila] } = await consultar(
        `insert into usuario (nombres, apellidos, dni, telefono, correo, contrasena, estado)
         values ($1, $2, $3, $4, $5, $6, $7) returning id_usuario`,
        ['Prueba', `Temporal ${dni}`, dni, `9${aleatorio(8)}`, `prueba.${dni}.${this.sufijo}@test.local`, HASH, estado],
      );
      this.usuarios.push(fila.id_usuario);
      return { id: fila.id_usuario, dni };
    }
    throw new Error('No se pudo generar un DNI libre para las pruebas.');
  }

  async crearPaciente(opciones) {
    const usuario = await this.crearUsuario(opciones);
    await consultar(
      "insert into paciente (id_paciente, fecha_nacimiento, sexo) values ($1, '1990-01-01', 'F')",
      [usuario.id],
    );
    return usuario;
  }

  async crearMedico(especialidadId, opciones) {
    const usuario = await this.crearUsuario(opciones);
    await consultar(
      `insert into medico (id_medico, nro_colegiatura, titulo, tarifa, consultorio)
       values ($1, $2, 'Dr.', 100, 'Consultorio de pruebas')`,
      [usuario.id, `T${aleatorio(8)}`],
    );
    await consultar('insert into medico_especialidad (id_medico, id_especialidad) values ($1, $2)', [usuario.id, especialidadId]);
    const { rows: [administrador] } = await consultar('select min(id_administrador) as id from administrador');
    await consultar('insert into agenda_medica (id_medico, id_administrador) values ($1, $2)', [usuario.id, administrador.id]);
    return usuario;
  }

  async crearHorario(medicoId, { diasDesdeHoy = 40, hora = '09:00', duracion = 30, desfaseHoras = null } = {}) {
    const { rows: [agenda] } = await consultar('select id_agenda from agenda_medica where id_medico = $1', [medicoId]);
    const consulta = desfaseHoras === null
      ? `insert into horario (id_agenda, fecha, hora_inicio, hora_fin)
         select $1, (now() at time zone 'America/Lima')::date + $2::int, $3::time, $3::time + make_interval(mins => $4)
         returning id_horario, fecha`
      : `insert into horario (id_agenda, fecha, hora_inicio, hora_fin)
         select $1, ((now() at time zone 'America/Lima') + make_interval(hours => $2::int))::date,
                date_trunc('minute', ((now() at time zone 'America/Lima') + make_interval(hours => $2::int))::time),
                date_trunc('minute', ((now() at time zone 'America/Lima') + make_interval(hours => $2::int))::time) + make_interval(mins => $3::int)
         returning id_horario, fecha`;
    const parametros = desfaseHoras === null
      ? [agenda.id_agenda, diasDesdeHoy, hora, duracion]
      : [agenda.id_agenda, desfaseHoras, duracion];
    const { rows: [fila] } = await consultar(consulta, parametros);
    return fila.id_horario;
  }

  async iniciarSesion(entorno, usuario, grupo) {
    const { estado, cuerpo } = await entorno.api('POST', '/auth/login', {
      cuerpo: { dni: usuario.dni, contrasena: CONTRASENA_DE_PRUEBA, grupo },
    });
    if (estado !== 200) throw new Error(`No se pudo iniciar sesión de prueba (${estado}).`);
    return cuerpo.token;
  }

  async iniciarSesionDeDemo(entorno, dni, grupo) {
    const { estado, cuerpo } = await entorno.api('POST', '/auth/login', {
      cuerpo: { dni, contrasena: 'Clinica2026', grupo },
    });
    if (estado !== 200) throw new Error(`No se pudo iniciar sesión de demostración (${estado}).`);
    return cuerpo.token;
  }

  async limpiar() {
    const usuarios = this.usuarios;
    if (!usuarios.length && !this.especialidades.length) return;
    const citas = `(select id_cita from cita where id_paciente = any($1::int[]) or id_medico = any($1::int[]))`;
    const pagos = `(select id_pago from pago where id_cita in ${citas})`;
    await consultar(`delete from destinatario_notificacion where id_notificacion in (select id_notificacion from notificacion where id_cita in ${citas})`, [usuarios]);
    await consultar('delete from destinatario_notificacion where id_usuario = any($1::int[])', [usuarios]);
    await consultar(`delete from notificacion where id_cita in ${citas}`, [usuarios]);
    await consultar('delete from notificacion n where not exists (select 1 from destinatario_notificacion d where d.id_notificacion = n.id_notificacion)');
    await consultar(`delete from solicitud_reembolso where id_pago in ${pagos}`, [usuarios]);
    await consultar(`delete from pago where id_cita in ${citas}`, [usuarios]);
    await consultar(`delete from diagnostico where id_cita in ${citas}`, [usuarios]);
    await consultar('delete from historial_clinico where id_paciente = any($1::int[])', [usuarios]);
    await consultar(`delete from cita_evento where id_cita in ${citas}`, [usuarios]);
    await consultar('delete from cita where id_paciente = any($1::int[]) or id_medico = any($1::int[])', [usuarios]);
    await consultar('delete from horario where id_agenda in (select id_agenda from agenda_medica where id_medico = any($1::int[]))', [usuarios]);
    await consultar('delete from agenda_medica where id_medico = any($1::int[])', [usuarios]);
    await consultar('delete from medico_especialidad where id_medico = any($1::int[])', [usuarios]);
    await consultar('delete from medico where id_medico = any($1::int[])', [usuarios]);
    await consultar('delete from paciente where id_paciente = any($1::int[])', [usuarios]);
    await consultar('delete from usuario where id_usuario = any($1::int[])', [usuarios]);
    await consultar('delete from especialidad where id_especialidad = any($1::int[])', [this.especialidades]);
  }
}

export async function crearEscenario(fixtures, entorno) {
  const especialidadA = await fixtures.crearEspecialidad('A');
  const especialidadB = await fixtures.crearEspecialidad('B');
  const [m1, m2, m3] = [
    await fixtures.crearMedico(especialidadA),
    await fixtures.crearMedico(especialidadA),
    await fixtures.crearMedico(especialidadB),
  ];
  const [p1, p2, p3] = [await fixtures.crearPaciente(), await fixtures.crearPaciente(), await fixtures.crearPaciente()];
  const tokens = {
    p1: await fixtures.iniciarSesion(entorno, p1, 'paciente'),
    p2: await fixtures.iniciarSesion(entorno, p2, 'paciente'),
    p3: await fixtures.iniciarSesion(entorno, p3, 'paciente'),
    m1: await fixtures.iniciarSesion(entorno, m1, 'medico'),
    m2: await fixtures.iniciarSesion(entorno, m2, 'medico'),
    m3: await fixtures.iniciarSesion(entorno, m3, 'medico'),
    admin: await fixtures.iniciarSesionDeDemo(entorno, '33333333', 'administrador'),
  };
  return { especialidadA, especialidadB, m1, m2, m3, p1, p2, p3, tokens };
}
