import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { Fixtures, cerrarBase, crearEscenario, iniciarEntorno } from './ayudas.js';
import { consultar } from '../src/db.js';

describe('agenda, notificaciones y catálogo', () => {
  const fixtures = new Fixtures();
  let entorno;
  let e;

  before(async () => {
    entorno = await iniciarEntorno();
    e = await crearEscenario(fixtures, entorno);
  });

  after(async () => {
    await fixtures.limpiar();
    await entorno.cerrar();
    await cerrarBase();
  });

  const horarioEn = (medico, dias, hora) => fixtures.crearHorario(medico.id, { diasDesdeHoy: dias, hora });
  const agregar = (token, cuerpo) => entorno.api('POST', '/horarios', { token, cuerpo });
  const fechaEn = async (dias) => (await consultar("select ((now() at time zone 'America/Lima')::date + $1::int)::text as f", [dias])).rows[0].f;

  describe('gestión de la agenda', () => {
    test('el administrador agrega un horario con la duración habitual de la agenda y avisa al médico', async () => {
      await horarioEn(e.m1, 90, '09:00');
      const fecha = await fechaEn(91);
      const respuesta = await agregar(e.tokens.admin, { medicoId: e.m1.id, fecha, horaInicio: '07:00' });
      assert.equal(respuesta.estado, 201);
      assert.equal(respuesta.cuerpo.hora, '07:00');
      assert.equal(respuesta.cuerpo.duracionMinutos, 30);
      assert.equal(respuesta.cuerpo.estado, 'disponible');
      assert.equal(respuesta.cuerpo.medicoId, e.m1.id);

      const avisos = await entorno.api('GET', '/notificaciones', { token: e.tokens.m1 });
      assert.ok(avisos.cuerpo.datos.some((n) => n.titulo === 'Agenda actualizada' && n.mensaje.includes('Se agregó un horario de atención')));
    });

    test('rechaza cruces, horas fuera de jornada y fechas pasadas', async () => {
      const fecha = await fechaEn(92);
      assert.equal((await agregar(e.tokens.admin, { medicoId: e.m1.id, fecha, horaInicio: '08:00' })).estado, 201);

      const cruce = await agregar(e.tokens.admin, { medicoId: e.m1.id, fecha, horaInicio: '08:15' });
      assert.equal(cruce.estado, 422);
      assert.equal(cruce.cuerpo.codigo, 'horario-cruzado');
      assert.equal(cruce.cuerpo.mensaje, 'Ese espacio ya tiene un horario registrado. Elige uno sin registrar.');

      const temprano = await agregar(e.tokens.admin, { medicoId: e.m1.id, fecha, horaInicio: '05:30' });
      assert.equal(temprano.cuerpo.codigo, 'horario-fuera-de-jornada');
      const tarde = await agregar(e.tokens.admin, { medicoId: e.m1.id, fecha, horaInicio: '21:45' });
      assert.equal(tarde.cuerpo.codigo, 'horario-fuera-de-jornada');

      const ayer = await agregar(e.tokens.admin, { medicoId: e.m1.id, fecha: await fechaEn(-1), horaInicio: '10:00' });
      assert.equal(ayer.estado, 422);
      assert.equal(ayer.cuerpo.codigo, 'horario-pasado');
    });

    test('valida la entrada', async () => {
      assert.equal((await agregar(e.tokens.admin, { medicoId: e.m1.id, fecha: '2026-13-40', horaInicio: '09:00' })).estado, 400);
      assert.equal((await agregar(e.tokens.admin, { medicoId: e.m1.id, fecha: await fechaEn(93), horaInicio: '9:00' })).estado, 400);
      assert.equal((await agregar(e.tokens.admin, { fecha: await fechaEn(93), horaInicio: '09:00' })).estado, 400);
      assert.equal((await agregar(e.tokens.admin, { medicoId: 2_000_000_000, fecha: await fechaEn(93), horaInicio: '09:00' })).estado, 404);
    });

    test('un médico gestiona solo su agenda y los pacientes no gestionan ninguna', async () => {
      const fecha = await fechaEn(94);
      assert.equal((await agregar(e.tokens.m1, { fecha, horaInicio: '08:00' })).estado, 201);
      assert.equal((await agregar(e.tokens.m1, { medicoId: e.m2.id, fecha, horaInicio: '09:00' })).estado, 403);
      assert.equal((await agregar(e.tokens.p1, { medicoId: e.m1.id, fecha, horaInicio: '10:00' })).estado, 403);
    });

    test('solo se eliminan horarios disponibles, futuros y sin historial', async () => {
      const libre = await horarioEn(e.m1, 95, '09:00');
      const ocupado = await horarioEn(e.m1, 95, '10:00');
      const conHistorial = await horarioEn(e.m1, 95, '11:00');
      const pasado = await horarioEn(e.m1, 95, '12:00');
      await consultar("update horario set fecha = (now() at time zone 'America/Lima')::date - 3 where id_horario = $1", [pasado]);

      await entorno.api('POST', '/citas', { token: e.tokens.p1, cuerpo: { horarioId: ocupado, motivo: 'Prueba' } });
      const { cuerpo: cita } = await entorno.api('POST', '/citas', { token: e.tokens.p2, cuerpo: { horarioId: conHistorial, motivo: 'Prueba' } });
      await entorno.api('POST', `/citas/${cita.id}/cancelar`, { token: e.tokens.p2, cuerpo: {} });

      const borrar = (token, id) => entorno.api('DELETE', `/horarios/${id}`, { token });
      assert.equal((await borrar(e.tokens.p1, libre)).estado, 403);
      assert.equal((await borrar(e.tokens.m2, libre)).estado, 403);
      assert.equal((await borrar(e.tokens.admin, ocupado)).cuerpo.mensaje, 'Solo puedes eliminar horarios disponibles.');
      assert.equal((await borrar(e.tokens.admin, pasado)).cuerpo.mensaje, 'No se pueden eliminar horarios pasados.');
      assert.equal((await borrar(e.tokens.admin, conHistorial)).cuerpo.codigo, 'horario-con-historial');
      assert.equal((await borrar(e.tokens.admin, 2_000_000_000)).estado, 404);

      const eliminado = await borrar(e.tokens.admin, libre);
      assert.equal(eliminado.estado, 200);
      const { rows } = await consultar('select 1 from horario where id_horario = $1', [libre]);
      assert.equal(rows.length, 0);
    });
  });

  describe('consulta de horarios', () => {
    test('devuelve la agenda del médico con el campo reservable y limita el rango', async () => {
      const libre = await horarioEn(e.m2, 100, '09:00');
      const ocupado = await horarioEn(e.m2, 100, '09:30');
      await entorno.api('POST', '/citas', { token: e.tokens.p1, cuerpo: { horarioId: ocupado, motivo: 'Prueba' } });
      const fecha = await fechaEn(100);
      const consulta = (token, extra = '') => entorno.api('GET', `/medicos/${e.m2.id}/horarios?desde=${fecha}&hasta=${fecha}${extra}`, { token });

      const delPropioPaciente = await consulta(e.tokens.p1);
      assert.equal(delPropioPaciente.estado, 200);
      const porId = (respuesta, id) => respuesta.cuerpo.datos.find((fila) => fila.id === id);
      assert.equal(porId(delPropioPaciente, libre).reservable, true);
      assert.equal(porId(delPropioPaciente, ocupado).reservable, false);
      assert.ok(porId(delPropioPaciente, ocupado).citaId, 'el paciente ve el id de su propia cita');

      const deOtroPaciente = await consulta(e.tokens.p2);
      assert.equal(porId(deOtroPaciente, ocupado).citaId, null, 'un paciente no ve las citas ajenas');
      const deAdmin = await consulta(e.tokens.admin);
      assert.ok(porId(deAdmin, ocupado).citaId);

      const soloLibres = await consulta(e.tokens.p2, '&soloDisponibles=true');
      assert.deepEqual(soloLibres.cuerpo.datos.map((fila) => fila.id), [libre]);

      assert.equal((await entorno.api('GET', `/medicos/${e.m2.id}/horarios?desde=2026-01-01&hasta=2027-12-31`, { token: e.tokens.p1 })).estado, 400);
      assert.equal((await entorno.api('GET', `/medicos/${e.m2.id}/horarios?desde=${fecha}&hasta=2020-01-01`, { token: e.tokens.p1 })).estado, 400);
      assert.equal((await entorno.api('GET', '/medicos/2000000000/horarios', { token: e.tokens.p1 })).estado, 404);
      assert.equal((await entorno.api('GET', `/medicos/${e.m2.id}/horarios`)).estado, 401);
    });

    test('GET /horarios usa la agenda propia cuando el solicitante es médico', async () => {
      const respuesta = await entorno.api('GET', `/horarios?desde=${await fechaEn(100)}&hasta=${await fechaEn(100)}`, { token: e.tokens.m2 });
      assert.equal(respuesta.estado, 200);
      assert.ok(respuesta.cuerpo.datos.length > 0);
      assert.ok(respuesta.cuerpo.datos.every((fila) => fila.medicoId === e.m2.id));
    });
  });

  describe('notificaciones', () => {
    test('una reserva notifica a paciente, médico y a CADA administrador', async () => {
      const horario = await horarioEn(e.m1, 105, '09:00');
      const { cuerpo: cita } = await entorno.api('POST', '/citas', { token: e.tokens.p3, cuerpo: { horarioId: horario, motivo: 'Prueba' } });

      const delPaciente = await entorno.api('GET', '/notificaciones', { token: e.tokens.p3 });
      const aviso = delPaciente.cuerpo.datos.find((n) => n.citaId === cita.id);
      assert.equal(aviso.titulo, 'Cita registrada · Pendiente de pago');
      assert.equal(aviso.leida, false);
      const delMedico = await entorno.api('GET', '/notificaciones', { token: e.tokens.m1 });
      assert.ok(delMedico.cuerpo.datos.some((n) => n.citaId === cita.id && n.titulo === 'Nueva cita agendada'));

      const { rows: [administradores] } = await consultar('select count(*)::int as n from administrador');
      const { rows: [destinatarios] } = await consultar(
        `select count(*)::int as n from destinatario_notificacion d join notificacion n on n.id_notificacion = d.id_notificacion
          where n.id_cita = $1 and n.tipo = 'Nueva reserva pendiente de pago'`,
        [cita.id],
      );
      assert.equal(destinatarios.n, administradores.n);
      assert.ok(administradores.n >= 1);
    });

    test('marcar como leída, leer todas, orden y paginación', async () => {
      const horarios = [await horarioEn(e.m1, 106, '09:00'), await horarioEn(e.m1, 107, '09:00')];
      for (const horarioId of horarios) await entorno.api('POST', '/citas', { token: e.tokens.p2, cuerpo: { horarioId, motivo: 'Prueba' } });

      const lista = await entorno.api('GET', '/notificaciones', { token: e.tokens.p2 });
      assert.ok(lista.cuerpo.total >= 2);
      assert.ok(lista.cuerpo.noLeidas >= 2);
      const fechas = lista.cuerpo.datos.map((n) => n.fecha);
      assert.deepEqual(fechas, [...fechas].sort().reverse());

      const pagina = await entorno.api('GET', '/notificaciones?limite=1&desplazamiento=1', { token: e.tokens.p2 });
      assert.equal(pagina.cuerpo.datos.length, 1);
      assert.equal(pagina.cuerpo.datos[0].id, lista.cuerpo.datos[1].id);

      const una = lista.cuerpo.datos[0];
      const leida = await entorno.api('PATCH', `/notificaciones/${una.id}/leida`, { token: e.tokens.p2 });
      assert.equal(leida.estado, 200);
      assert.equal(leida.cuerpo.leida, true);
      assert.ok(leida.cuerpo.fechaLectura);

      const ajena = await entorno.api('PATCH', `/notificaciones/${una.id}/leida`, { token: e.tokens.p1 });
      assert.equal(ajena.estado, 404);

      const todas = await entorno.api('POST', '/notificaciones/leer-todas', { token: e.tokens.p2 });
      assert.equal(todas.estado, 200);
      const despues = await entorno.api('GET', '/notificaciones?soloNoLeidas=true', { token: e.tokens.p2 });
      assert.equal(despues.cuerpo.noLeidas, 0);
      assert.equal(despues.cuerpo.datos.length, 0);
      assert.equal((await entorno.api('GET', '/notificaciones')).estado, 401);
    });
  });

  describe('catálogo', () => {
    test('lista especialidades y médicos activos con el formato del frontend', async () => {
      const especialidades = await entorno.api('GET', '/especialidades', { token: e.tokens.p1 });
      assert.equal(especialidades.estado, 200);
      assert.ok(especialidades.cuerpo.datos.length >= 7);
      assert.deepEqual(Object.keys(especialidades.cuerpo.datos[0]).sort(), ['descripcion', 'id', 'nombre']);

      const medicos = await entorno.api('GET', '/medicos', { token: e.tokens.p1 });
      const carlos = medicos.cuerpo.datos.find((medico) => medico.cmp === '045821');
      assert.equal(carlos.nombre, 'Dr. Carlos Mendoza Ríos');
      assert.equal(carlos.activo, true);
      assert.equal(carlos.especialidad.nombre, 'Cardiología');
      assert.equal(carlos.especialidades.length, 1);
      assert.equal(typeof carlos.tarifa, 'number');
      assert.equal(carlos.contrasena, undefined);
      assert.equal(carlos.dni, undefined);
    });

    test('filtra por especialidad y oculta a los inactivos salvo para el administrador', async () => {
      const inactivo = await fixtures.crearMedico(e.especialidadA, { estado: 'inactivo' });
      const delPaciente = await entorno.api('GET', `/medicos?especialidadId=${e.especialidadA}&incluirInactivos=true`, { token: e.tokens.p1 });
      assert.deepEqual(delPaciente.cuerpo.datos.map((medico) => medico.id).sort(), [e.m1.id, e.m2.id].sort());

      const delAdmin = await entorno.api('GET', `/medicos?especialidadId=${e.especialidadA}&incluirInactivos=true`, { token: e.tokens.admin });
      assert.ok(delAdmin.cuerpo.datos.some((medico) => medico.id === inactivo.id && medico.activo === false));

      assert.equal((await entorno.api('GET', `/medicos/${inactivo.id}`, { token: e.tokens.p1 })).estado, 404);
      assert.equal((await entorno.api('GET', `/medicos/${inactivo.id}`, { token: e.tokens.admin })).estado, 200);
      assert.equal((await entorno.api('GET', '/medicos?especialidadId=abc', { token: e.tokens.p1 })).estado, 400);
    });

    test('GET /health responde sin autenticación', async () => {
      const { estado, cuerpo } = await entorno.api('GET', '/health');
      assert.equal(estado, 200);
      assert.deepEqual(cuerpo, { estado: 'ok' });
    });
  });
});
