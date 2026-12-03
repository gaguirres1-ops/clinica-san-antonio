import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { Fixtures, cerrarBase, crearEscenario, iniciarEntorno } from './ayudas.js';
import { consultar } from '../src/db.js';

describe('citas', () => {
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

  const reservar = (token, horarioId, extra = {}) => entorno.api('POST', '/citas', {
    token, cuerpo: { horarioId, motivo: 'Control de prueba', ...extra },
  });
  const estadoDelHorario = async (horarioId) => (await consultar('select estado from horario where id_horario = $1', [horarioId])).rows[0].estado;
  const horarioEn = (medico, dias, hora) => fixtures.crearHorario(medico.id, { diasDesdeHoy: dias, hora });

  describe('reserva', () => {
    test('doble reserva simultánea del mismo horario: solo una gana y las demás reciben 409', async () => {
      const horario = await horarioEn(e.m1, 40, '08:00');
      const respuestas = await Promise.all([reservar(e.tokens.p1, horario), reservar(e.tokens.p2, horario), reservar(e.tokens.p3, horario)]);
      const estados = respuestas.map((respuesta) => respuesta.estado).sort();
      assert.deepEqual(estados, [201, 409, 409]);
      for (const perdedora of respuestas.filter((respuesta) => respuesta.estado === 409)) {
        assert.equal(perdedora.cuerpo.codigo, 'horario-no-disponible');
      }
      const { rows } = await consultar("select count(*)::int as n from cita where id_horario = $1 and estado <> 'Cancelada'", [horario]);
      assert.equal(rows[0].n, 1);
      assert.equal(await estadoDelHorario(horario), 'ocupado');
    });

    test('reservar un horario ya ocupado responde 409', async () => {
      const horario = await horarioEn(e.m1, 40, '08:30');
      assert.equal((await reservar(e.tokens.p1, horario)).estado, 201);
      const segunda = await reservar(e.tokens.p2, horario);
      assert.equal(segunda.estado, 409);
      assert.equal(segunda.cuerpo.codigo, 'horario-no-disponible');
    });

    test('un paciente no puede tener dos citas activas a la misma fecha y hora', async () => {
      const primero = await horarioEn(e.m1, 44, '10:00');
      const segundo = await horarioEn(e.m2, 44, '10:00');
      assert.equal((await reservar(e.tokens.p1, primero)).estado, 201);
      const cruce = await reservar(e.tokens.p1, segundo);
      assert.equal(cruce.estado, 422);
      assert.equal(cruce.cuerpo.codigo, 'cruce-de-horario');
      assert.match(cruce.cuerpo.mensaje, /^Ya tienes la cita CIT-\d{4} el /);
    });

    test('un horario pasado no se puede reservar', async () => {
      const horario = await horarioEn(e.m1, 40, '11:00');
      await consultar("update horario set fecha = (now() at time zone 'America/Lima')::date - 2 where id_horario = $1", [horario]);
      const { estado, cuerpo } = await reservar(e.tokens.p1, horario);
      assert.equal(estado, 409);
      assert.equal(cuerpo.codigo, 'horario-no-disponible');
    });

    test('un médico inactivo no recibe reservas', async () => {
      const inactivo = await fixtures.crearMedico(e.especialidadA, { estado: 'inactivo' });
      const horario = await horarioEn(inactivo, 40, '08:00');
      const { estado, cuerpo } = await reservar(e.tokens.p1, horario);
      assert.equal(estado, 422);
      assert.equal(cuerpo.codigo, 'medico-inactivo');
    });

    test('valida la entrada y los permisos', async () => {
      const horario = await horarioEn(e.m1, 40, '12:00');
      assert.equal((await entorno.api('POST', '/citas', { token: e.tokens.p1, cuerpo: { horarioId: horario } })).estado, 400);
      assert.equal((await reservar(e.tokens.p1, 'abc')).estado, 400);
      assert.equal((await reservar(e.tokens.p1, horario, { motivo: 'x'.repeat(256) })).estado, 400);
      assert.equal((await reservar(e.tokens.p1, horario, { metodoPago: 'cheque' })).estado, 400);
      assert.equal((await reservar(e.tokens.p1, 2_000_000_000)).estado, 404);
      assert.equal((await reservar(e.tokens.m1, horario)).estado, 403);
      assert.equal((await reservar(e.tokens.admin, horario)).estado, 403);
      assert.equal((await entorno.api('POST', '/citas', { cuerpo: { horarioId: horario, motivo: 'x' } })).estado, 401);
    });

    test('con método de pago la cita nace confirmada y con pago; sin él, pendiente con plazo', async () => {
      const pagada = await reservar(e.tokens.p1, await horarioEn(e.m1, 46, '08:00'), { metodoPago: 'tarjeta' });
      assert.equal(pagada.estado, 201);
      assert.equal(pagada.cuerpo.estado, 'Confirmada');
      assert.equal(pagada.cuerpo.pago.estado, 'Pagado');
      assert.equal(pagada.cuerpo.pago.metodo, 'Tarjeta de crédito');
      assert.equal(pagada.cuerpo.pago.monto, 100);
      assert.match(pagada.cuerpo.pago.transaccion, /^TX-[0-9A-F]{8}$/);

      const pendiente = await reservar(e.tokens.p1, await horarioEn(e.m1, 46, '09:00'));
      assert.equal(pendiente.cuerpo.estado, 'Pendiente de pago');
      assert.equal(pendiente.cuerpo.pago, null);
      assert.ok(new Date(pendiente.cuerpo.fechaLimitePago) > new Date());
      assert.equal(pendiente.cuerpo.eventos[0].descripcion, 'Cita registrada desde el portal del paciente.');
    });
  });

  describe('pago', () => {
    test('paga una cita pendiente y no deja pagar dos veces', async () => {
      const { cuerpo: cita } = await reservar(e.tokens.p2, await horarioEn(e.m1, 47, '08:00'));
      const pagar = (token, cuerpo) => entorno.api('POST', `/citas/${cita.id}/pago`, { token, cuerpo });
      assert.equal((await pagar(e.tokens.admin, { metodoPago: 'yape' })).estado, 403);
      assert.equal((await pagar(e.tokens.p1, { metodoPago: 'yape' })).estado, 403);
      assert.equal((await pagar(e.tokens.p2, {})).estado, 400);

      const pago = await pagar(e.tokens.p2, { metodoPago: 'yape' });
      assert.equal(pago.estado, 201);
      assert.equal(pago.cuerpo.estado, 'Confirmada');
      assert.equal(pago.cuerpo.pago.estado, 'Pagado');
      assert.equal(pago.cuerpo.pago.metodo, 'Yape');
      assert.ok(pago.cuerpo.eventos.some((evento) => evento.descripcion.startsWith('Pago confirmado con Yape')));

      const repetido = await pagar(e.tokens.p2, { metodoPago: 'yape' });
      assert.equal(repetido.estado, 422);
      assert.equal(repetido.cuerpo.codigo, 'sin-pago-pendiente');
    });

    test('con el plazo vencido ya no se puede pagar', async () => {
      const { cuerpo: cita } = await reservar(e.tokens.p3, await horarioEn(e.m1, 47, '09:00'));
      await consultar("update cita set fecha_limite_pago = now() - interval '1 minute' where id_cita = $1", [cita.id]);
      const { estado, cuerpo } = await entorno.api('POST', `/citas/${cita.id}/pago`, { token: e.tokens.p3, cuerpo: { metodoPago: 'plin' } });
      assert.equal(estado, 422);
      assert.equal(cuerpo.codigo, 'plazo-de-pago-vencido');
    });
  });

  describe('cancelación y reembolso', () => {
    test('con pago y más de 24 h de anticipación se genera la solicitud de reembolso Pendiente', async () => {
      const horario = await horarioEn(e.m1, 48, '08:00');
      const { cuerpo: cita } = await reservar(e.tokens.p1, horario, { metodoPago: 'yape' });
      const cancelar = (token, cuerpo = {}) => entorno.api('POST', `/citas/${cita.id}/cancelar`, { token, cuerpo });
      assert.equal((await cancelar(e.tokens.p2)).estado, 403);

      const cancelacion = await cancelar(e.tokens.p1, { motivo: 'Viaje' });
      assert.equal(cancelacion.estado, 200);
      assert.equal(cancelacion.cuerpo.reembolso, true);
      assert.equal(cancelacion.cuerpo.cita.estado, 'Cancelada');
      assert.equal(cancelacion.cuerpo.cita.pago.estado, 'Reembolso pendiente');
      assert.ok(cancelacion.cuerpo.cita.canceladaEn);
      assert.match(cancelacion.cuerpo.cita.eventos.at(-1).descripcion, /solicitud de reembolso generada en estado Pendiente/);
      assert.match(cancelacion.cuerpo.cita.eventos.at(-1).descripcion, /Motivo: Viaje/);
      assert.equal(await estadoDelHorario(horario), 'disponible');

      const { rows } = await consultar(
        'select s.estado, s.monto_reembolso from solicitud_reembolso s join pago p on p.id_pago = s.id_pago where p.id_cita = $1',
        [cita.id],
      );
      assert.deepEqual(rows, [{ estado: 'Pendiente', monto_reembolso: 100 }]);

      const repetida = await cancelar(e.tokens.p1);
      assert.equal(repetida.estado, 422);
      assert.equal(repetida.cuerpo.codigo, 'cancelacion-no-permitida');
    });

    test('con 24 h o menos de anticipación el pago NO se reembolsa', async () => {
      const horario = await fixtures.crearHorario(e.m1.id, { desfaseHoras: 3 });
      const reserva = await reservar(e.tokens.p2, horario, { metodoPago: 'plin' });
      assert.equal(reserva.estado, 201, JSON.stringify(reserva.cuerpo));
      const cancelacion = await entorno.api('POST', `/citas/${reserva.cuerpo.id}/cancelar`, { token: e.tokens.p2, cuerpo: {} });
      assert.equal(cancelacion.estado, 200);
      assert.equal(cancelacion.cuerpo.reembolso, false);
      assert.equal(cancelacion.cuerpo.cita.pago.estado, 'Pagado');
      const { rows } = await consultar(
        'select count(*)::int as n from solicitud_reembolso s join pago p on p.id_pago = s.id_pago where p.id_cita = $1',
        [reserva.cuerpo.id],
      );
      assert.equal(rows[0].n, 0);
      assert.equal(await estadoDelHorario(horario), 'disponible');
    });

    test('cancelar una cita sin pago no genera reembolso y el horario se puede reservar otra vez', async () => {
      const horario = await horarioEn(e.m1, 49, '08:00');
      const { cuerpo: cita } = await reservar(e.tokens.p1, horario);
      const cancelacion = await entorno.api('POST', `/citas/${cita.id}/cancelar`, { token: e.tokens.admin, cuerpo: {} });
      assert.equal(cancelacion.estado, 200);
      assert.equal(cancelacion.cuerpo.reembolso, false);
      assert.equal((await reservar(e.tokens.p2, horario)).estado, 201);
    });

    test('el médico no puede cancelar y el administrador aprueba el reembolso una sola vez', async () => {
      const { cuerpo: cita } = await reservar(e.tokens.p3, await horarioEn(e.m1, 49, '09:00'), { metodoPago: 'tarjeta' });
      assert.equal((await entorno.api('POST', `/citas/${cita.id}/cancelar`, { token: e.tokens.m1, cuerpo: {} })).estado, 403);
      await entorno.api('POST', `/citas/${cita.id}/cancelar`, { token: e.tokens.p3, cuerpo: {} });

      const pendientes = await entorno.api('GET', '/reembolsos?estado=Pendiente&limite=200', { token: e.tokens.admin });
      const solicitud = pendientes.cuerpo.datos.find((fila) => fila.citaId === cita.id);
      assert.ok(solicitud, 'la solicitud debe aparecer en la lista del administrador');
      assert.equal((await entorno.api('GET', '/reembolsos', { token: e.tokens.p3 })).estado, 403);
      assert.equal((await entorno.api('POST', `/reembolsos/${solicitud.id}/aprobar`, { token: e.tokens.p3 })).estado, 403);

      assert.equal((await entorno.api('POST', `/reembolsos/${solicitud.id}/aprobar`, { token: e.tokens.admin })).estado, 200);
      const detalle = await entorno.api('GET', `/citas/${cita.id}`, { token: e.tokens.p3 });
      assert.equal(detalle.cuerpo.pago.estado, 'Reembolsado');
      const otra = await entorno.api('POST', `/reembolsos/${solicitud.id}/aprobar`, { token: e.tokens.admin });
      assert.equal(otra.estado, 422);
      assert.equal(otra.cuerpo.codigo, 'reembolso-ya-procesado');
    });
  });

  describe('reprogramación', () => {
    test('solo se puede reprogramar una vez', async () => {
      const original = await horarioEn(e.m1, 50, '09:00');
      const nuevo = await horarioEn(e.m1, 52, '09:00');
      const tercero = await horarioEn(e.m1, 54, '09:00');
      const { cuerpo: cita } = await reservar(e.tokens.p1, original, { metodoPago: 'yape' });
      const reprogramar = (token, horarioId) => entorno.api('POST', `/citas/${cita.id}/reprogramar`, { token, cuerpo: { horarioId } });

      assert.equal((await reprogramar(e.tokens.p2, nuevo)).estado, 403);
      const primera = await reprogramar(e.tokens.p1, nuevo);
      assert.equal(primera.estado, 200);
      assert.equal(primera.cuerpo.estado, 'Reprogramada');
      assert.equal(primera.cuerpo.reprogramada, true);
      assert.equal(primera.cuerpo.horarioId, nuevo);
      assert.equal(await estadoDelHorario(original), 'disponible');
      assert.equal(await estadoDelHorario(nuevo), 'ocupado');

      const segunda = await reprogramar(e.tokens.p1, tercero);
      assert.equal(segunda.estado, 422);
      assert.equal(segunda.cuerpo.codigo, 'reprogramacion-no-permitida');
      assert.equal(await estadoDelHorario(tercero), 'disponible');
    });

    test('exige misma especialidad, fecha posterior y horario libre', async () => {
      const original = await horarioEn(e.m1, 56, '09:00');
      const mismaFecha = await horarioEn(e.m1, 56, '11:00');
      const otraEspecialidad = await horarioEn(e.m3, 58, '09:00');
      const ocupado = await horarioEn(e.m1, 59, '09:00');
      const otroMedico = await horarioEn(e.m2, 60, '09:00');
      const { cuerpo: cita } = await reservar(e.tokens.p3, original, { metodoPago: 'yape' });
      await reservar(e.tokens.p2, ocupado);
      const reprogramar = (horarioId) => entorno.api('POST', `/citas/${cita.id}/reprogramar`, { token: e.tokens.p3, cuerpo: { horarioId } });

      for (const horarioId of [mismaFecha, otraEspecialidad]) {
        const rechazo = await reprogramar(horarioId);
        assert.equal(rechazo.estado, 422);
        assert.equal(rechazo.cuerpo.codigo, 'horario-invalido');
      }
      const enUso = await reprogramar(ocupado);
      assert.equal(enUso.estado, 409);
      assert.equal(enUso.cuerpo.codigo, 'horario-no-disponible');

      const aOtroMedico = await reprogramar(otroMedico);
      assert.equal(aOtroMedico.estado, 200);
      assert.equal(aOtroMedico.cuerpo.medicoId, e.m2.id);
      assert.equal(await estadoDelHorario(original), 'disponible');
    });

    test('reprogramar una cita pendiente recalcula el plazo y luego se puede pagar', async () => {
      const { cuerpo: cita } = await reservar(e.tokens.p1, await horarioEn(e.m1, 61, '09:00'));
      const nuevo = await horarioEn(e.m1, 63, '09:00');
      const respuesta = await entorno.api('POST', `/citas/${cita.id}/reprogramar`, { token: e.tokens.p1, cuerpo: { horarioId: nuevo } });
      assert.equal(respuesta.estado, 200);
      assert.equal(respuesta.cuerpo.pago, null);
      assert.ok(new Date(respuesta.cuerpo.fechaLimitePago) > new Date());

      const pago = await entorno.api('POST', `/citas/${cita.id}/pago`, { token: e.tokens.p1, cuerpo: { metodoPago: 'plin' } });
      assert.equal(pago.estado, 201);
      assert.equal(pago.cuerpo.estado, 'Reprogramada');
      assert.equal(pago.cuerpo.pago.estado, 'Pagado');
    });
  });

  describe('reasignación de médico', () => {
    test('el administrador reasigna a un médico de la misma especialidad con el mismo horario', async () => {
      const del1 = await horarioEn(e.m1, 70, '09:00');
      const del2 = await horarioEn(e.m2, 70, '09:00');
      await horarioEn(e.m3, 70, '09:00');
      const { cuerpo: cita } = await reservar(e.tokens.p1, del1, { metodoPago: 'yape' });
      const reasignar = (token, medicoId) => entorno.api('POST', `/citas/${cita.id}/reasignar`, { token, cuerpo: { medicoId } });

      assert.equal((await reasignar(e.tokens.p1, e.m2.id)).estado, 403);
      assert.equal((await reasignar(e.tokens.m1, e.m2.id)).estado, 403);
      assert.equal((await entorno.api('GET', `/citas/${cita.id}/medicos-compatibles`, { token: e.tokens.p1 })).estado, 403);

      const compatibles = await entorno.api('GET', `/citas/${cita.id}/medicos-compatibles`, { token: e.tokens.admin });
      assert.deepEqual(compatibles.cuerpo.datos.map((medico) => medico.id), [e.m2.id]);
      assert.equal(compatibles.cuerpo.datos[0].horarioId, del2);

      const incompatible = await reasignar(e.tokens.admin, e.m3.id);
      assert.equal(incompatible.estado, 422);
      assert.equal(incompatible.cuerpo.codigo, 'medico-incompatible');
      assert.equal((await reasignar(e.tokens.admin, e.m1.id)).cuerpo.codigo, 'medico-incompatible');

      const reasignada = await reasignar(e.tokens.admin, e.m2.id);
      assert.equal(reasignada.estado, 200);
      assert.equal(reasignada.cuerpo.cita.medicoId, e.m2.id);
      assert.equal(reasignada.cuerpo.cita.horarioId, del2);
      assert.equal(await estadoDelHorario(del1), 'disponible');
      assert.equal(await estadoDelHorario(del2), 'ocupado');
      assert.match(reasignada.cuerpo.cita.eventos.at(-1).descripcion, /^Médico reasignado de Dr\. Prueba Temporal \d+ a Dr\. Prueba Temporal \d+\.$/);
    });

    test('rechaza si el médico destino no tiene ese horario o está ocupado', async () => {
      const del1 = await horarioEn(e.m1, 71, '09:00');
      const { cuerpo: cita } = await reservar(e.tokens.p2, del1);
      const reasignar = () => entorno.api('POST', `/citas/${cita.id}/reasignar`, { token: e.tokens.admin, cuerpo: { medicoId: e.m2.id } });
      const sinHorario = await reasignar();
      assert.equal(sinHorario.estado, 422);
      assert.equal(sinHorario.cuerpo.codigo, 'horario-inexistente');

      const delDestino = await horarioEn(e.m2, 71, '09:00');
      await reservar(e.tokens.p3, delDestino);
      const ocupado = await reasignar();
      assert.equal(ocupado.estado, 409);
      assert.equal(ocupado.cuerpo.codigo, 'horario-no-disponible');
    });
  });

  describe('permisos por rol', () => {
    let cita;
    before(async () => {
      const respuesta = await reservar(e.tokens.p1, await horarioEn(e.m1, 75, '09:00'), { metodoPago: 'yape' });
      cita = respuesta.cuerpo;
    });

    test('cada rol ve solo lo que le corresponde', async () => {
      const verDetalle = (token) => entorno.api('GET', `/citas/${cita.id}`, { token });
      assert.equal((await verDetalle(e.tokens.p1)).estado, 200);
      assert.equal((await verDetalle(e.tokens.m1)).estado, 200);
      assert.equal((await verDetalle(e.tokens.admin)).estado, 200);
      assert.equal((await verDetalle(e.tokens.p2)).estado, 403);
      assert.equal((await verDetalle(e.tokens.m2)).estado, 403);
      assert.equal((await entorno.api('GET', '/citas/2000000000', { token: e.tokens.admin })).estado, 404);
      assert.equal((await entorno.api('GET', '/citas/abc', { token: e.tokens.admin })).estado, 400);
    });

    test('los listados se filtran por rol', async () => {
      const delPaciente = await entorno.api('GET', '/citas?limite=200', { token: e.tokens.p1 });
      assert.ok(delPaciente.cuerpo.datos.length > 0);
      assert.ok(delPaciente.cuerpo.datos.every((fila) => fila.pacienteId === e.p1.id));

      const delMedico = await entorno.api('GET', '/citas?limite=200', { token: e.tokens.m1 });
      assert.ok(delMedico.cuerpo.datos.every((fila) => fila.medicoId === e.m1.id));

      const delOtro = await entorno.api('GET', '/citas?limite=200', { token: e.tokens.p2 });
      assert.ok(delOtro.cuerpo.datos.every((fila) => fila.pacienteId === e.p2.id));
      assert.ok(!delOtro.cuerpo.datos.some((fila) => fila.id === cita.id));

      const todas = await entorno.api('GET', '/citas?limite=1', { token: e.tokens.admin });
      assert.equal(todas.cuerpo.datos.length, 1);
      assert.ok(todas.cuerpo.total > delPaciente.cuerpo.total);
      assert.equal((await entorno.api('GET', '/citas?estado=Inventado', { token: e.tokens.admin })).estado, 400);
      assert.equal((await entorno.api('GET', '/citas?atendibles=true', { token: e.tokens.p1 })).estado, 400);
    });

    test('las acciones exclusivas devuelven 403 a los demás roles', async () => {
      const intento = (token, ruta, cuerpo) => entorno.api('POST', ruta, { token, cuerpo });
      assert.equal((await intento(e.tokens.p1, '/horarios', { fecha: '2099-01-01', horaInicio: '09:00' })).estado, 403);
      assert.equal((await intento(e.tokens.p1, `/citas/${cita.id}/diagnostico`, {})).estado, 403);
      assert.equal((await intento(e.tokens.admin, `/citas/${cita.id}/diagnostico`, {})).estado, 403);
      assert.equal((await intento(e.tokens.m1, `/citas/${cita.id}/reprogramar`, { horarioId: 1 })).estado, 403);
      assert.equal((await intento(e.tokens.admin, `/citas/${cita.id}/reprogramar`, { horarioId: 1 })).estado, 403);
    });

    test('el historial clínico solo lo ven el propio paciente, sus médicos y administración', async () => {
      const historial = (token, id) => entorno.api('GET', `/pacientes/${id}/historial`, { token });
      assert.equal((await historial(e.tokens.p1, e.p1.id)).estado, 200);
      assert.equal((await historial(e.tokens.p2, e.p1.id)).estado, 403);
      assert.equal((await historial(e.tokens.m1, e.p1.id)).estado, 200);
      assert.equal((await historial(e.tokens.m3, e.p1.id)).estado, 403);
      assert.equal((await historial(e.tokens.admin, e.p1.id)).estado, 200);
    });
  });

  describe('diagnóstico', () => {
    test('solo el médico de la cita, y solo cuando ya se puede atender', async () => {
      const horario = await horarioEn(e.m1, 80, '09:00');
      const { cuerpo: cita } = await reservar(e.tokens.p1, horario, { metodoPago: 'yape' });
      const cuerpo = {
        diagnostico: 'Hipertensión arterial esencial', codigoCie10: 'I10', observaciones: 'Control en 4 semanas.',
        tratamientos: [{ tratamiento: 'Losartán 50 mg', indicaciones: 'Cada 24 horas' }, { tratamiento: 'Dieta hiposódica', indicaciones: '' }],
      };
      const registrar = (token, datos) => entorno.api('POST', `/citas/${cita.id}/diagnostico`, { token, cuerpo: datos });

      const adelantado = await registrar(e.tokens.m1, cuerpo);
      assert.equal(adelantado.estado, 422);
      assert.equal(adelantado.cuerpo.codigo, 'cita-no-atendible');

      await consultar("update horario set fecha = (now() at time zone 'America/Lima')::date - 1 where id_horario = $1", [horario]);
      const atendibles = await entorno.api('GET', '/citas?atendibles=true', { token: e.tokens.m1 });
      assert.ok(atendibles.cuerpo.datos.some((fila) => fila.id === cita.id));

      assert.equal((await registrar(e.tokens.m2, cuerpo)).estado, 403);
      assert.equal((await registrar(e.tokens.m1, { ...cuerpo, tratamientos: [] })).estado, 400);
      assert.equal((await registrar(e.tokens.m1, { ...cuerpo, diagnostico: 'ab' })).estado, 400);
      assert.equal((await registrar(e.tokens.m1, { ...cuerpo, tratamientos: [{ tratamiento: '', indicaciones: 'x' }] })).estado, 400);

      const registrado = await registrar(e.tokens.m1, cuerpo);
      assert.equal(registrado.estado, 201);
      assert.equal(registrado.cuerpo.estado, 'Atendida');
      const { diagnostico } = registrado.cuerpo;
      assert.equal(diagnostico.diagnostico, 'Hipertensión arterial esencial');
      assert.equal(diagnostico.codigoCie10, 'I10');
      assert.equal(diagnostico.tratamiento, 'Losartán 50 mg; Dieta hiposódica');
      assert.equal(diagnostico.indicaciones, 'Losartán 50 mg: Cada 24 horas');
      assert.equal(diagnostico.observaciones, 'Control en 4 semanas.');
      assert.equal(registrado.cuerpo.eventos.at(-1).descripcion, 'Atención registrada con diagnóstico.');

      const repetido = await registrar(e.tokens.m1, cuerpo);
      assert.equal(repetido.estado, 422);
      assert.equal(repetido.cuerpo.codigo, 'cita-no-atendible');

      const historial = await entorno.api('GET', `/pacientes/${e.p1.id}/historial`, { token: e.tokens.m1 });
      assert.equal(historial.cuerpo.datos[0].citaId, cita.id);
      const aviso = await entorno.api('GET', '/notificaciones', { token: e.tokens.p1 });
      assert.ok(aviso.cuerpo.datos.some((n) => n.titulo === 'Diagnóstico disponible' && n.citaId === cita.id));
    });

    test('valores por defecto cuando no hay indicaciones ni observaciones', async () => {
      const horario = await horarioEn(e.m1, 81, '10:00');
      const { cuerpo: cita } = await reservar(e.tokens.p2, horario, { metodoPago: 'plin' });
      await consultar("update horario set fecha = (now() at time zone 'America/Lima')::date - 1 where id_horario = $1", [horario]);
      const { estado, cuerpo } = await entorno.api('POST', `/citas/${cita.id}/diagnostico`, {
        token: e.tokens.m1,
        cuerpo: { diagnostico: 'Examen general', tratamientos: [{ tratamiento: 'Sin tratamiento' }] },
      });
      assert.equal(estado, 201);
      assert.equal(cuerpo.diagnostico.indicaciones, 'Sin indicaciones adicionales.');
      assert.equal(cuerpo.diagnostico.observaciones, 'Sin observaciones.');
      assert.equal(cuerpo.diagnostico.codigoCie10, '');
    });
  });
});
