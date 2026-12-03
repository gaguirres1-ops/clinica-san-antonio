-- =====================================================================
-- Clínica San Antonio · 02_seed.sql
-- Datos de demostración equivalentes a los del frontend (mockData.js):
-- 7 especialidades, 9 médicos, 8 pacientes, 1 administrador, agendas,
-- 28 días de horarios y unas pocas citas, pagos y diagnósticos.
--
-- CONTRASEÑA DE TODAS LAS CUENTAS DE DEMO:  Clinica2026
-- Cámbiala en la línea  v_clave  si quieres otra.
-- Ejecutar DESPUÉS de 01_schema.sql, una sola vez.
-- =====================================================================

do $seed$
declare
  v_clave text := 'Clinica2026';
  v_hash  text := crypt(v_clave, gen_salt('bf', 10));   -- bcrypt, 60 caracteres
begin
  -- Especialidades -----------------------------------------------------
  insert into especialidad (nombre, descripcion) values
    ('Medicina General', 'Atención primaria, chequeos preventivos y derivación a especialistas.'),
    ('Cardiología',      'Prevención, diagnóstico y tratamiento de enfermedades cardiovasculares.'),
    ('Pediatría',        'Control de crecimiento, vacunación y atención de niños y adolescentes.'),
    ('Traumatología',    'Lesiones del sistema músculo-esquelético, fracturas y rehabilitación.'),
    ('Dermatología',     'Enfermedades de la piel, cabello y uñas.'),
    ('Ginecología',      'Salud reproductiva, controles anuales y seguimiento prenatal.'),
    ('Neurología',       'Trastornos del sistema nervioso central y periférico.');

  -- Administrador ------------------------------------------------------
  insert into usuario (nombres, apellidos, dni, telefono, correo, contrasena)
  values ('Rosa', 'Valdivia Campos', '33333333', '900000000', 'rvaldivia@clinicasanantonio.pe', v_hash);
  insert into administrador (id_administrador, cargo)
  select id_usuario, 'Coordinadora de Admisión' from usuario where dni = '33333333';

  -- Pacientes ----------------------------------------------------------
  insert into usuario (nombres, apellidos, dni, telefono, correo, contrasena)
  select p.nombres, p.apellidos, p.dni, p.telefono, p.correo, v_hash
  from (values
    ('María Fernanda', 'Quispe Huamán',  '11111111', '987654321', 'mfquispe@correo.pe'),
    ('José Luis',      'Ramírez Soto',   '40918276', '976123458', 'jlramirez@correo.pe'),
    ('Carmen Rosa',    'Flores Díaz',    '45620981', '965447120', 'cflores@correo.pe'),
    ('Luis Alberto',   'Chávez Mori',    '09874512', '944210377', 'lachavez@correo.pe'),
    ('Ana Lucía',      'Gutiérrez Paz',  '71236548', '951380664', 'agutierrez@correo.pe'),
    ('Pedro Pablo',    'Vargas León',    '43159872', '923556019', 'ppvargas@correo.pe'),
    ('Valeria Sofía',  'Mendoza Cruz',   '78451236', '989002415', 'familia.mendoza@correo.pe'),
    ('Jorge Enrique',  'Salazar Ríos',   '10457823', '912774806', 'jesalazar@correo.pe')
  ) as p(nombres, apellidos, dni, telefono, correo);

  insert into paciente (id_paciente, fecha_nacimiento, sexo, seguro, alergias)
  select u.id_usuario, d.fnac::date, d.sexo, d.seguro, d.alergias
  from (values
    ('11111111', '1991-04-17', 'F', 'Rímac EPS',    'Penicilina'),
    ('40918276', '1968-11-02', 'M', 'Pacífico EPS', 'Ninguna conocida'),
    ('45620981', '1983-06-25', 'F', 'Particular',   'Ninguna conocida'),
    ('09874512', '1959-02-09', 'M', 'Mapfre EPS',   'AINEs'),
    ('71236548', '1997-09-30', 'F', 'Particular',   'Ninguna conocida'),
    ('43159872', '1986-12-14', 'M', 'Rímac EPS',    'Mariscos'),
    ('78451236', '2019-03-08', 'F', 'Pacífico EPS', 'Ninguna conocida'),
    ('10457823', '1975-07-21', 'M', 'Particular',   'Ninguna conocida')
  ) as d(dni, fnac, sexo, seguro, alergias)
  join usuario u on u.dni = d.dni;

  -- Médicos (correo y teléfono son datos de relleno: el frontend no los tenía)
  insert into usuario (nombres, apellidos, dni, telefono, correo, contrasena)
  select m.nombres, m.apellidos, m.dni, '900000000', 'medico.' || m.dni || '@clinicasanantonio.pe', v_hash
  from (values
    ('Carlos',        'Mendoza Ríos',  '22222222'),
    ('Lucía',         'Paredes Salazar','09241875'),
    ('Javier',        'Huamán Torres', '10365482'),
    ('Andrea',        'Castillo Vega', '41578263'),
    ('Ricardo',       'Salinas Ponce', '07456231'),
    ('Patricia',      'Rojas Medina',  '42983517'),
    ('Fernando',      'Ccori Lazo',    '06718394'),
    ('Gabriela',      'Núñez Arce',    '44125869'),
    ('Miguel Ángel',  'Tapia Soto',    '05982741')
  ) as m(nombres, apellidos, dni);

  insert into medico (id_medico, nro_colegiatura, rne, titulo, tarifa, consultorio)
  select u.id_usuario, d.cmp, d.rne, d.titulo, d.tarifa, d.consultorio
  from (values
    ('22222222', '045821', '23104', 'Dr.',  150, 'Consultorio 204 · Piso 2'),
    ('09241875', '052310', '27815', 'Dra.', 120, 'Consultorio 105 · Piso 1'),
    ('10365482', '038774', '19642', 'Dr.',  140, 'Consultorio 310 · Piso 3'),
    ('41578263', '061295', '31277', 'Dra.', 130, 'Consultorio 212 · Piso 2'),
    ('07456231', '029467', null,    'Dr.',   80, 'Consultorio 101 · Piso 1'),
    ('42983517', '057183', '29930', 'Dra.', 140, 'Consultorio 215 · Piso 2'),
    ('06718394', '049552', '25018', 'Dr.',  160, 'Consultorio 308 · Piso 3'),
    ('44125869', '063018', '32406', 'Dra.', 150, 'Consultorio 206 · Piso 2'),
    ('05982741', '041236', null,    'Dr.',   80, 'Consultorio 102 · Piso 1')
  ) as d(dni, cmp, rne, titulo, tarifa, consultorio)
  join usuario u on u.dni = d.dni;

  insert into medico_especialidad (id_medico, id_especialidad)
  select u.id_usuario, e.id_especialidad
  from (values
    ('22222222', 'Cardiología'), ('09241875', 'Pediatría'),      ('10365482', 'Traumatología'),
    ('41578263', 'Dermatología'), ('07456231', 'Medicina General'), ('42983517', 'Ginecología'),
    ('06718394', 'Neurología'),   ('44125869', 'Cardiología'),    ('05982741', 'Medicina General')
  ) as d(dni, especialidad)
  join usuario u on u.dni = d.dni
  join especialidad e on e.nombre = d.especialidad;

  -- Una agenda por médico, a cargo de la administradora
  insert into agenda_medica (id_medico, id_administrador)
  select m.id_medico, (select id_administrador from administrador limit 1) from medico m;
end
$seed$;

-- ---------------------------------------------------------------------
-- Horarios: 28 días desde hoy (hora de Lima), según la jornada de cada médico.
-- dias: 0 = domingo, 1 = lunes ... 6 = sábado.
-- ---------------------------------------------------------------------
insert into horario (id_agenda, fecha, hora_inicio, hora_fin)
select a.id_agenda,
       d::date,
       (j.ini + (n * j.dur) * interval '1 minute')::time,
       (j.ini + ((n + 1) * j.dur) * interval '1 minute')::time
from (values
  ('22222222', array[1,3,5],       time '08:00', time '12:00', 30),
  ('09241875', array[1,2,3,4,5],   time '14:00', time '18:00', 30),
  ('10365482', array[2,4,6],       time '08:00', time '12:30', 30),
  ('41578263', array[1,3,5],       time '15:00', time '19:00', 30),
  ('07456231', array[1,2,3,4,5,6], time '08:00', time '12:00', 20),
  ('42983517', array[2,4],         time '09:00', time '13:00', 30),
  ('42983517', array[2,4],         time '15:00', time '18:00', 30),
  ('06718394', array[3,5],         time '09:00', time '13:00', 40),
  ('44125869', array[1,2,3,4,5],   time '08:00', time '12:00', 30),
  ('44125869', array[1,2,3,4,5],   time '14:00', time '18:00', 30),
  ('05982741', array[1,2,3,4,5],   time '08:00', time '12:00', 20),
  ('05982741', array[1,2,3,4,5],   time '16:00', time '20:00', 20)
) as j(dni, dias, ini, fin, dur)
join usuario u on u.dni = j.dni
join agenda_medica a on a.id_medico = u.id_usuario
cross join generate_series((now() at time zone 'America/Lima')::date,
                           (now() at time zone 'America/Lima')::date + 27, interval '1 day') as d
cross join lateral generate_series(0, (extract(epoch from (j.fin - j.ini)) / 60)::int / j.dur - 1) as n
where extract(dow from d)::int = any (j.dias);

-- ---------------------------------------------------------------------
-- Funciones auxiliares SOLO para este seed (se eliminan al final)
-- ---------------------------------------------------------------------
create function _seed_nombre(p_dni text, p_con_titulo boolean default false) returns text
language sql as $$
  select case when p_con_titulo and m.id_medico is not null then m.titulo || ' ' else '' end
         || u.nombres || ' ' || u.apellidos
  from usuario u left join medico m on m.id_medico = u.id_usuario
  where u.dni = p_dni
$$;

create function _seed_notif(p_tipo text, p_mensaje text, p_id_cita int, p_dni text, p_leida boolean, p_hace_min int)
returns void language plpgsql as $$
declare v_id int;
begin
  insert into notificacion (id_cita, tipo, mensaje, fecha_envio)
  values (p_id_cita, p_tipo, p_mensaje, now() - make_interval(mins => p_hace_min))
  returning id_notificacion into v_id;
  insert into destinatario_notificacion (id_notificacion, id_usuario, leida, fecha_lectura)
  select v_id, id_usuario, p_leida, case when p_leida then now() - make_interval(mins => p_hace_min - 5) end
  from usuario where dni = p_dni;
end $$;

-- Reserva una cita futura sobre el horario libre número p_pos (desde hoy + p_desde días)
create function _seed_reservar(p_pac text, p_med text, p_desde int, p_pos int, p_estado text,
                               p_motivo text, p_hace_horas int) returns int
language plpgsql as $$
declare
  v_ahora  timestamp := now() at time zone 'America/Lima';
  v_pac    int; v_med int; v_hor int; v_cita int; v_pago int; v_tarifa numeric;
  v_registro timestamptz := now() - make_interval(hours => p_hace_horas);
  v_cod    text;
begin
  select id_usuario into v_pac from usuario where dni = p_pac;
  select id_usuario into v_med from usuario where dni = p_med;
  select tarifa into v_tarifa from medico where id_medico = v_med;

  select h.id_horario into v_hor
  from horario h join agenda_medica a using (id_agenda)
  where a.id_medico = v_med and h.estado = 'disponible'
    and h.fecha >= v_ahora::date + p_desde and (h.fecha + h.hora_inicio) > v_ahora
  order by h.fecha, h.hora_inicio
  offset p_pos limit 1;

  insert into cita (id_paciente, id_medico, id_horario, motivo, fecha_registro, estado,
                    fecha_limite_pago, reprogramada, fecha_cancelacion)
  values (v_pac, v_med, v_hor, p_motivo, v_registro, p_estado,
          case when p_estado = 'Pendiente de pago' then now() + interval '20 hours' end,
          p_estado = 'Reprogramada',
          case when p_estado = 'Cancelada' then v_registro + interval '3 hours' end)
  returning id_cita into v_cita;

  if p_estado <> 'Cancelada' then
    update horario set estado = 'ocupado' where id_horario = v_hor;
  end if;

  insert into cita_evento (id_cita, fecha, descripcion, actor)
  values (v_cita, v_registro, 'Cita registrada desde el portal del paciente.', _seed_nombre(p_pac));

  if p_estado <> 'Pendiente de pago' then
    v_cod := 'TX-' || upper(substr(md5(random()::text || v_cita), 1, 8));
    insert into pago (id_cita, metodo_pago, monto, fecha_pago, estado, codigo_transaccion)
    values (v_cita, 'Yape', v_tarifa, v_registro + interval '30 minutes',
            case when p_estado = 'Cancelada' then 'Cancelado' else 'Pagado' end, v_cod)
    returning id_pago into v_pago;
    insert into cita_evento (id_cita, fecha, descripcion, actor)
    values (v_cita, v_registro + interval '30 minutes', 'Pago confirmado con Yape. Estado: Confirmada.', 'Caja virtual');
  end if;

  if p_estado = 'Reprogramada' then
    insert into cita_evento (id_cita, fecha, descripcion, actor)
    values (v_cita, v_registro + interval '5 hours', 'Cita reprogramada por el paciente a un nuevo horario.', _seed_nombre(p_pac));
  elsif p_estado = 'Cancelada' then
    insert into solicitud_reembolso (id_pago, fecha_solicitud, monto_reembolso, estado)
    values (v_pago, v_registro + interval '3 hours', v_tarifa, 'Aprobada');
    insert into cita_evento (id_cita, fecha, descripcion, actor)
    values (v_cita, v_registro + interval '3 hours',
            'Cita cancelada por el paciente. Horario liberado y reembolso generado.', _seed_nombre(p_pac));
  end if;
  return v_cita;
end $$;

-- Crea una atención ya realizada (o una cancelada) en el pasado
create function _seed_pasada(p_pac text, p_med text, p_hace_dias int, p_hora time, p_motivo text,
                             p_diag text, p_cie text, p_trat text, p_ind text, p_obs text,
                             p_cancelada boolean default false) returns int
language plpgsql as $$
declare
  v_hoy   date := (now() at time zone 'America/Lima')::date;
  v_fecha date := v_hoy - p_hace_dias;
  v_pac int; v_med int; v_agenda int; v_hor int; v_cita int; v_pago int; v_hist int;
  v_tarifa numeric;
  v_inicio timestamptz;
  v_reg timestamptz;
begin
  if extract(dow from v_fecha) = 0 then v_fecha := v_fecha - 1; end if;      -- sin domingos
  select id_usuario into v_pac from usuario where dni = p_pac;
  select id_usuario into v_med from usuario where dni = p_med;
  select id_agenda into v_agenda from agenda_medica where id_medico = v_med;
  select tarifa into v_tarifa from medico where id_medico = v_med;
  v_inicio := (v_fecha + p_hora) at time zone 'America/Lima';
  v_reg := v_inicio - interval '72 hours';

  insert into horario (id_agenda, fecha, hora_inicio, hora_fin, estado)
  values (v_agenda, v_fecha, p_hora, p_hora + interval '30 minutes',
          case when p_cancelada then 'disponible' else 'ocupado' end)
  returning id_horario into v_hor;

  insert into cita (id_paciente, id_medico, id_horario, motivo, fecha_registro, estado, fecha_cancelacion)
  values (v_pac, v_med, v_hor, p_motivo, v_reg,
          case when p_cancelada then 'Cancelada' else 'Atendida' end,
          case when p_cancelada then v_inicio - interval '30 hours' end)
  returning id_cita into v_cita;

  insert into cita_evento (id_cita, fecha, descripcion, actor)
  values (v_cita, v_reg, 'Cita registrada desde el portal del paciente.', _seed_nombre(p_pac));

  insert into pago (id_cita, metodo_pago, monto, fecha_pago, estado, codigo_transaccion)
  values (v_cita, 'Tarjeta de crédito', v_tarifa, v_reg + interval '1 hour',
          case when p_cancelada then 'Cancelado' else 'Pagado' end,
          'TX-' || upper(substr(md5(random()::text || v_cita), 1, 8)))
  returning id_pago into v_pago;
  insert into cita_evento (id_cita, fecha, descripcion, actor)
  values (v_cita, v_reg + interval '1 hour', 'Pago confirmado con Tarjeta de crédito.', 'Caja virtual');

  if p_cancelada then
    insert into solicitud_reembolso (id_pago, fecha_solicitud, monto_reembolso, estado)
    values (v_pago, v_inicio - interval '30 hours', v_tarifa, 'Aprobada');
    insert into cita_evento (id_cita, fecha, descripcion, actor)
    values (v_cita, v_inicio - interval '30 hours', 'Cita cancelada por el paciente. Se generó el reembolso.', _seed_nombre(p_pac));
  else
    insert into historial_clinico (id_paciente, fecha_apertura) values (v_pac, v_fecha)
    on conflict (id_paciente) do nothing;
    select id_historial into v_hist from historial_clinico where id_paciente = v_pac;
    insert into diagnostico (id_cita, id_historial, descripcion, codigo_cie10, tratamiento,
                             indicaciones, informacion_clinica, fecha_registro)
    values (v_cita, v_hist, p_diag, p_cie, p_trat, p_ind, p_obs, v_inicio + interval '25 minutes');
    insert into cita_evento (id_cita, fecha, descripcion, actor)
    values (v_cita, v_inicio + interval '25 minutes', 'Atención registrada con diagnóstico.', _seed_nombre(p_med, true));
  end if;
  return v_cita;
end $$;

-- ---------------------------------------------------------------------
-- Citas de demostración
-- ---------------------------------------------------------------------
do $demo$
declare c_derma int; c_neuro int; c_preop int; c_repro int; c_cancel int; c_hta int;
begin
  -- Atenciones pasadas
  c_hta := _seed_pasada('11111111', '22222222', 21, time '09:00', 'Mareos y presión elevada en controles caseros.',
    'Hipertensión arterial esencial, estadio 1', 'I10',
    'Losartán 50 mg cada 24 horas por 30 días.',
    'Dieta hiposódica, actividad física moderada 30 minutos diarios y registro de presión arterial dos veces al día.',
    'Control en 4 semanas con perfil lipídico y electrocardiograma.');
  perform _seed_pasada('11111111', '07456231', 47, time '10:20', 'Dolor de garganta y fiebre de 38 °C.',
    'Faringoamigdalitis aguda', 'J03.9',
    'Azitromicina 500 mg cada 24 horas por 3 días. Paracetamol 500 mg cada 8 horas si hay fiebre.',
    'Hidratación abundante y reposo relativo por 48 horas.',
    'Alergia a penicilina registrada; se evita betalactámico.');
  perform _seed_pasada('40918276', '22222222', 14, time '08:30', 'Dolor torácico atípico.',
    'Dolor torácico no cardiogénico', 'R07.4',
    'Omeprazol 20 mg en ayunas por 14 días.',
    'Evitar comidas copiosas por la noche.',
    'Electrocardiograma y troponinas dentro de rangos normales.');
  perform _seed_pasada('45620981', '05982741', 9, time '17:00', 'Chequeo preventivo anual.',
    'Examen médico general sin hallazgos anormales', 'Z00.0',
    'No requiere tratamiento farmacológico.',
    'Hemograma y glucosa en ayunas anual.',
    'Se deriva a cardiología por referencia de palpitaciones ocasionales.');
  perform _seed_pasada('78451236', '09241875', 6, time '15:00', 'Tos y congestión nasal desde hace 4 días.',
    'Rinofaringitis aguda', 'J00',
    'Lavados nasales con suero fisiológico cada 6 horas. Paracetamol en jarabe según peso si hay fiebre.',
    'Volver si presenta dificultad respiratoria o fiebre mayor a 72 horas.',
    'Vacunación completa para la edad.');
  perform _seed_pasada('10457823', '41578263', 3, time '16:00', 'Lesiones en manos por contacto con detergentes.',
    null, null, null, null, null, true);

  -- Citas futuras
  c_derma  := _seed_reservar('11111111', '41578263', 2, 1, 'Confirmada',        'Control de lesión pigmentada en antebrazo izquierdo.', 96);
  c_neuro  := _seed_reservar('11111111', '06718394', 5, 0, 'Pendiente de pago', 'Cefalea recurrente de predominio matutino.', 1);
  perform      _seed_reservar('40918276', '22222222', 0, 1, 'Confirmada',        'Control de presión arterial y ajuste de medicación.', 96);
  perform      _seed_reservar('45620981', '22222222', 0, 3, 'Confirmada',        'Palpitaciones al realizar esfuerzo físico.', 96);
  c_preop  := _seed_reservar('09874512', '22222222', 2, 2, 'Pendiente de pago', 'Evaluación cardiológica preoperatoria.', 1);
  c_repro  := _seed_reservar('43159872', '42983517', 3, 2, 'Reprogramada',      'Control ginecológico anual.', 96);
  c_cancel := _seed_reservar('71236548', '10365482', 4, 3, 'Cancelada',         'Dolor de rodilla derecha tras caída.', 96);

  -- Notificaciones
  perform _seed_notif('Pago pendiente', 'Tu cita de Neurología está pendiente de pago. Complétalo para confirmar tu reserva.', c_neuro, '11111111', false, 40);
  perform _seed_notif('Recordatorio de cita', 'Tienes una cita confirmada en Dermatología. Llega 15 minutos antes con tu DNI.', c_derma, '11111111', false, 180);
  perform _seed_notif('Diagnóstico disponible', 'El Dr. Carlos Mendoza Ríos registró el diagnóstico de tu última atención.', c_hta, '11111111', true, 1000);
  perform _seed_notif('Nueva cita agendada', 'Luis Alberto Chávez Mori reservó una evaluación preoperatoria.', c_preop, '22222222', false, 55);
  perform _seed_notif('Agenda publicada', 'Tu agenda de las próximas cuatro semanas está disponible para reservas.', null, '22222222', true, 1440);
  perform _seed_notif('Cita cancelada', 'Ana Lucía Gutiérrez Paz canceló su cita de Traumatología. El horario fue liberado.', c_cancel, '33333333', false, 95);
  perform _seed_notif('Cita reprogramada', 'Pedro Pablo Vargas León reprogramó su control de Ginecología.', c_repro, '33333333', false, 260);
end
$demo$;

drop function _seed_pasada(text, text, int, time, text, text, text, text, text, text, boolean);
drop function _seed_reservar(text, text, int, int, text, text, int);
drop function _seed_notif(text, text, int, text, boolean, int);
drop function _seed_nombre(text, boolean);

-- Resumen: debe mostrar 9 médicos, 8 pacientes, 1 administrador, 13 citas, etc.
select 'usuarios' as tabla, count(*) from usuario
union all select 'medicos', count(*) from medico
union all select 'pacientes', count(*) from paciente
union all select 'horarios', count(*) from horario
union all select 'citas', count(*) from cita
union all select 'pagos', count(*) from pago
union all select 'diagnosticos', count(*) from diagnostico
union all select 'notificaciones', count(*) from notificacion;
