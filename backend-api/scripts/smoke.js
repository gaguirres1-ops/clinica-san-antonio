import { leerConfiguracion } from '../src/config.js';
import { cerrarPool, consultar, iniciarPool } from '../src/db.js';

const API = process.env.API_URL ?? 'http://localhost:3000';
const CLAVE = 'Clinica2026';
const resultados = [];
const citasCreadas = [];

async function llamar(metodo, ruta, { token, cuerpo } = {}) {
  const respuesta = await fetch(`${API}${ruta}`, {
    method: metodo,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const texto = await respuesta.text();
  return { estado: respuesta.status, cuerpo: texto ? JSON.parse(texto) : null };
}

async function paso(nombre, funcion) {
  try {
    const detalle = await funcion();
    resultados.push({ paso: nombre, resultado: 'PASS', detalle: detalle ?? '' });
  } catch (error) {
    resultados.push({ paso: nombre, resultado: 'FAIL', detalle: error.message });
  }
}

function esperar(condicion, mensaje) {
  if (!condicion) throw new Error(mensaje);
}

async function iniciar(dni, grupo) {
  const { estado, cuerpo } = await llamar('POST', '/auth/login', { cuerpo: { dni, contrasena: CLAVE, grupo } });
  esperar(estado === 200, `login ${grupo} respondió ${estado}`);
  return { token: cuerpo.token, usuario: cuerpo.usuario };
}

async function limpiar() {
  if (!citasCreadas.length) return;
  const ids = [citasCreadas];
  await consultar('delete from destinatario_notificacion where id_notificacion in (select id_notificacion from notificacion where id_cita = any($1::int[]))', ids);
  await consultar('delete from notificacion where id_cita = any($1::int[])', ids);
  await consultar('delete from solicitud_reembolso where id_pago in (select id_pago from pago where id_cita = any($1::int[]))', ids);
  await consultar('delete from pago where id_cita = any($1::int[])', ids);
  await consultar('delete from diagnostico where id_cita = any($1::int[])', ids);
  await consultar('delete from cita_evento where id_cita = any($1::int[])', ids);
  await consultar(
    `update horario set estado = 'disponible'
      where id_horario in (select id_horario from cita where id_cita = any($1::int[]))
        and not exists (select 1 from cita c2 where c2.id_horario = horario.id_horario and c2.id_cita <> all($1::int[])
                         and c2.estado in ('Pendiente de pago', 'Confirmada', 'Reprogramada'))`,
    ids,
  );
  await consultar('delete from cita where id_cita = any($1::int[])', ids);
}

async function principal() {
  iniciarPool(leerConfiguracion().databaseUrl);
  const ctx = {};

  await paso('GET /health', async () => {
    const { estado } = await llamar('GET', '/health');
    esperar(estado === 200, `respondió ${estado}`);
  });

  await paso('Login paciente 11111111', async () => { ctx.paciente = await iniciar('11111111', 'paciente'); return ctx.paciente.usuario.nombre; });
  await paso('Login médico 22222222', async () => { ctx.medico = await iniciar('22222222', 'medico'); return ctx.medico.usuario.nombre; });
  await paso('Login administrador 33333333', async () => { ctx.admin = await iniciar('33333333', 'administrador'); return ctx.admin.usuario.nombre; });
  await paso('Login con clave incorrecta (401)', async () => {
    const { estado, cuerpo } = await llamar('POST', '/auth/login', { cuerpo: { dni: '11111111', contrasena: 'Incorrecta1', grupo: 'paciente' } });
    esperar(estado === 401 && cuerpo.mensaje === 'Las credenciales no son correctas.', `respondió ${estado}`);
  });

  await paso('Listar especialidades y médicos', async () => {
    const especialidades = await llamar('GET', '/especialidades', { token: ctx.paciente.token });
    const medicos = await llamar('GET', '/medicos', { token: ctx.paciente.token });
    esperar(especialidades.cuerpo.datos.length >= 7 && medicos.cuerpo.datos.length >= 9, 'faltan datos de catálogo');
    ctx.doctor = medicos.cuerpo.datos.find((medico) => medico.cmp === '041236');
    ctx.cardiologo = medicos.cuerpo.datos.find((medico) => medico.cmp === '063018');
    return `${especialidades.cuerpo.datos.length} especialidades · ${medicos.cuerpo.datos.length} médicos`;
  });

  await paso('Listar horarios disponibles', async () => {
    const { cuerpo } = await llamar('GET', `/medicos/${ctx.doctor.id}/horarios?soloDisponibles=true&desde=${new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10)}&hasta=${new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10)}`, { token: ctx.paciente.token });
    ctx.libres = cuerpo.datos;
    esperar(ctx.libres.length >= 6, `solo hay ${ctx.libres.length} horarios libres`);
    return `${ctx.libres.length} horarios`;
  });

  await paso('Reservar con "pagar después"', async () => {
    const { estado, cuerpo } = await llamar('POST', '/citas', { token: ctx.paciente.token, cuerpo: { horarioId: ctx.libres[0].id, motivo: 'Prueba de humo' } });
    esperar(estado === 201 && cuerpo.estado === 'Pendiente de pago' && cuerpo.pago === null, `respondió ${estado}`);
    citasCreadas.push(cuerpo.id);
    ctx.citaPendiente = cuerpo;
    return `cita ${cuerpo.id}`;
  });

  await paso('Pagar la cita pendiente', async () => {
    const { estado, cuerpo } = await llamar('POST', `/citas/${ctx.citaPendiente.id}/pago`, { token: ctx.paciente.token, cuerpo: { metodoPago: 'yape' } });
    esperar(estado === 201 && cuerpo.estado === 'Confirmada' && cuerpo.pago.estado === 'Pagado', `respondió ${estado}`);
    return cuerpo.pago.transaccion;
  });

  await paso('Cancelar con reembolso (más de 24 h)', async () => {
    const { estado, cuerpo } = await llamar('POST', `/citas/${ctx.citaPendiente.id}/cancelar`, { token: ctx.paciente.token, cuerpo: {} });
    esperar(estado === 200 && cuerpo.reembolso === true && cuerpo.cita.pago.estado === 'Reembolso pendiente', `respondió ${estado}`);
  });

  await paso('Doble reserva simultánea (una 201 y una 409)', async () => {
    const horarioId = ctx.libres[1].id;
    const paciente2 = await iniciar('40918276', 'paciente');
    const [a, b] = await Promise.all([
      llamar('POST', '/citas', { token: ctx.paciente.token, cuerpo: { horarioId, motivo: 'Carrera 1' } }),
      llamar('POST', '/citas', { token: paciente2.token, cuerpo: { horarioId, motivo: 'Carrera 2' } }),
    ]);
    for (const respuesta of [a, b]) if (respuesta.estado === 201) citasCreadas.push(respuesta.cuerpo.id);
    esperar([a.estado, b.estado].sort().join() === '201,409', `respondieron ${a.estado} y ${b.estado}`);
    ctx.citaGanada = a.estado === 201 ? { cuerpo: a.cuerpo, token: ctx.paciente.token } : { cuerpo: b.cuerpo, token: paciente2.token };
  });

  await paso('Reprogramar (solo una vez)', async () => {
    const destino = ctx.libres.find((horario) => horario.fecha > ctx.citaGanada.cuerpo.fecha && horario.id !== ctx.libres[1].id);
    esperar(destino, 'no hay un horario posterior libre');
    const primera = await llamar('POST', `/citas/${ctx.citaGanada.cuerpo.id}/reprogramar`, { token: ctx.citaGanada.token, cuerpo: { horarioId: destino.id } });
    esperar(primera.estado === 200 && primera.cuerpo.estado === 'Reprogramada', `primera respondió ${primera.estado}`);
    const otro = ctx.libres.find((horario) => horario.fecha > destino.fecha);
    const segunda = await llamar('POST', `/citas/${ctx.citaGanada.cuerpo.id}/reprogramar`, { token: ctx.citaGanada.token, cuerpo: { horarioId: otro.id } });
    esperar(segunda.estado === 422, `la segunda respondió ${segunda.estado}`);
  });

  await paso('Reasignar médico (administrador)', async () => {
    const horarios = await llamar('GET', `/medicos/${ctx.cardiologo.id}/horarios?soloDisponibles=true`, { token: ctx.paciente.token });
    const objetivo = horarios.cuerpo.datos.find((horario) => horario.fecha >= new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10));
    const reserva = await llamar('POST', '/citas', { token: ctx.paciente.token, cuerpo: { horarioId: objetivo.id, motivo: 'Para reasignar', metodoPago: 'plin' } });
    esperar(reserva.estado === 201, `reserva respondió ${reserva.estado}`);
    citasCreadas.push(reserva.cuerpo.id);
    const compatibles = await llamar('GET', `/citas/${reserva.cuerpo.id}/medicos-compatibles`, { token: ctx.admin.token });
    if (!compatibles.cuerpo.datos.length) return 'sin médico compatible libre en ese horario (omitido)';
    const reasignada = await llamar('POST', `/citas/${reserva.cuerpo.id}/reasignar`, { token: ctx.admin.token, cuerpo: { medicoId: compatibles.cuerpo.datos[0].id } });
    esperar(reasignada.estado === 200 && reasignada.cuerpo.cita.medicoId === compatibles.cuerpo.datos[0].id, `respondió ${reasignada.estado}`);
    return `a ${reasignada.cuerpo.medicoDestino.nombre}`;
  });

  await paso('Diagnóstico (médico de la cita)', async () => {
    const { rows: [cita] } = await consultar(
      `select c.id_cita from cita c where c.id_medico = (select id_usuario from usuario where dni = '22222222')
          and c.estado in ('Confirmada', 'Reprogramada') and not exists (select 1 from diagnostico d where d.id_cita = c.id_cita)
          and (select h.fecha from horario h where h.id_horario = c.id_horario) <= (now() at time zone 'America/Lima')::date
        limit 1`,
    );
    if (!cita) return 'sin citas atendibles hoy en el seed (cubierto por los tests)';
    const { estado } = await llamar('POST', `/citas/${cita.id_cita}/diagnostico`, {
      token: ctx.medico.token, cuerpo: { diagnostico: 'x', tratamientos: [] },
    });
    esperar(estado === 400, `la validación respondió ${estado}`);
    return 'validación comprobada; el registro completo lo cubren los tests';
  });

  await paso('Notificaciones (listar y marcar leídas)', async () => {
    const lista = await llamar('GET', '/notificaciones', { token: ctx.paciente.token });
    esperar(lista.estado === 200 && lista.cuerpo.datos.length > 0, 'no hay notificaciones');
    const todas = await llamar('POST', '/notificaciones/leer-todas', { token: ctx.paciente.token });
    esperar(todas.estado === 200, `leer-todas respondió ${todas.estado}`);
    return `${lista.cuerpo.total} en total`;
  });

  await paso('Agregar y borrar un horario', async () => {
    const fecha = new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10);
    const agregado = await llamar('POST', '/horarios', { token: ctx.admin.token, cuerpo: { medicoId: ctx.doctor.id, fecha, horaInicio: '07:00' } });
    esperar(agregado.estado === 201, `agregar respondió ${agregado.estado}`);
    const borrado = await llamar('DELETE', `/horarios/${agregado.cuerpo.id}`, { token: ctx.admin.token });
    esperar(borrado.estado === 200, `borrar respondió ${borrado.estado}`);
    await consultar("delete from notificacion n where n.id_cita is null and n.tipo = 'Agenda actualizada' and not exists (select 1 from destinatario_notificacion d where d.id_notificacion = n.id_notificacion and d.leida) and n.mensaje like '%' || $1 || '%'", [fecha.split('-').reverse().join('/')]);
  });

  await limpiar();
  await cerrarPool();
  console.table(resultados);
  const fallidos = resultados.filter((fila) => fila.resultado !== 'PASS');
  console.log(fallidos.length ? `FALLARON ${fallidos.length} de ${resultados.length} pasos.` : `Todos los pasos (${resultados.length}) pasaron.`);
  process.exitCode = fallidos.length ? 1 : 0;
}

principal().catch(async (error) => {
  console.error('smoke falló:', error.message);
  await limpiar().catch(() => {});
  await cerrarPool().catch(() => {});
  process.exitCode = 1;
});
