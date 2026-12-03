-- =====================================================================
-- Clínica San Antonio · 03_pruebas_restricciones.sql
-- Comprueba que la base de datos RECHAZA lo que debe rechazar.
-- No deja ningún cambio: todo corre dentro de una transacción con ROLLBACK.
-- Resultado esperado: todas las filas con  OK.
-- Ejecutar DESPUÉS de 01_schema.sql y 02_seed.sql.
-- =====================================================================
begin;

create temp table _res (n serial, prueba text, resultado text);

do $t$
declare
  v_cita_activa record;
  v_horario_libre int;
  v_otro_medico int;
  v_pago int;
begin
  select c.* into v_cita_activa from cita c
   where c.estado in ('Confirmada', 'Pendiente de pago', 'Reprogramada') limit 1;
  select h.id_horario into v_horario_libre from horario h
   join agenda_medica a using (id_agenda)
   where h.estado = 'disponible' and a.id_medico = v_cita_activa.id_medico limit 1;
  select id_medico into v_otro_medico from medico where id_medico <> v_cita_activa.id_medico limit 1;
  select id_pago into v_pago from pago where estado = 'Pagado' limit 1;

  -- 1. Dos citas activas en el mismo horario
  begin
    insert into cita (id_paciente, id_medico, id_horario, motivo, estado)
    values (v_cita_activa.id_paciente, v_cita_activa.id_medico, v_cita_activa.id_horario, 'duplicada', 'Confirmada');
    insert into _res (prueba, resultado) values ('Una cita activa por horario', 'FALLO: permitió la doble reserva');
  exception when unique_violation then
    insert into _res (prueba, resultado) values ('Una cita activa por horario', 'OK');
  end;

  -- 2. Horarios solapados en la misma agenda
  begin
    insert into horario (id_agenda, fecha, hora_inicio, hora_fin)
    select id_agenda, fecha, hora_inicio + interval '5 minutes', hora_fin from horario
    where id_horario = v_cita_activa.id_horario;
    insert into _res (prueba, resultado) values ('Horarios sin superposición', 'FALLO: permitió el cruce');
  exception when exclusion_violation then
    insert into _res (prueba, resultado) values ('Horarios sin superposición', 'OK');
  end;

  -- 3. horaFin <= horaInicio
  begin
    insert into horario (id_agenda, fecha, hora_inicio, hora_fin)
    select id_agenda, fecha + 90, time '10:00', time '09:00' from horario where id_horario = v_cita_activa.id_horario;
    insert into _res (prueba, resultado) values ('horaFin > horaInicio', 'FALLO');
  exception when check_violation then
    insert into _res (prueba, resultado) values ('horaFin > horaInicio', 'OK');
  end;

  -- 4. Pago con monto 0
  begin
    update pago set monto = 0 where id_pago = v_pago;
    insert into _res (prueba, resultado) values ('monto > 0', 'FALLO');
  exception when check_violation then
    insert into _res (prueba, resultado) values ('monto > 0', 'OK');
  end;

  -- 5. Reembolso mayor al pago
  begin
    insert into solicitud_reembolso (id_pago, monto_reembolso)
    select id_pago, monto + 1 from pago p
    where p.estado = 'Pagado' and not exists (select 1 from solicitud_reembolso s where s.id_pago = p.id_pago) limit 1;
    insert into _res (prueba, resultado) values ('montoReembolso no supera al pago', 'FALLO');
  exception when check_violation then
    insert into _res (prueba, resultado) values ('montoReembolso no supera al pago', 'OK');
  end;

  -- 6. Cita con un médico distinto al dueño del horario
  begin
    update cita set id_medico = v_otro_medico where id_cita = v_cita_activa.id_cita;
    insert into _res (prueba, resultado) values ('El médico de la cita es el dueño del horario', 'FALLO');
  exception when check_violation then
    insert into _res (prueba, resultado) values ('El médico de la cita es el dueño del horario', 'OK');
  end;

  -- 7. Cita cancelada sin fecha de cancelación
  begin
    update cita set estado = 'Cancelada', fecha_cancelacion = null where id_cita = v_cita_activa.id_cita;
    insert into _res (prueba, resultado) values ('Cancelada exige fecha de cancelación', 'FALLO');
  exception when check_violation then
    insert into _res (prueba, resultado) values ('Cancelada exige fecha de cancelación', 'OK');
  end;

  -- 8. Estado inválido
  begin
    update cita set estado = 'Inventado' where id_cita = v_cita_activa.id_cita;
    insert into _res (prueba, resultado) values ('Estado de cita válido', 'FALLO');
  exception when check_violation then
    insert into _res (prueba, resultado) values ('Estado de cita válido', 'OK');
  end;

  -- 9. Caso positivo: cancelar libera el horario y permite reservarlo de nuevo
  begin
    update cita set estado = 'Cancelada', fecha_cancelacion = now() where id_cita = v_cita_activa.id_cita;
    insert into cita (id_paciente, id_medico, id_horario, motivo, estado)
    values (v_cita_activa.id_paciente, v_cita_activa.id_medico, v_cita_activa.id_horario, 'nueva reserva', 'Pendiente de pago');
    insert into _res (prueba, resultado) values ('Un horario cancelado se puede volver a reservar', 'OK');
  exception when others then
    insert into _res (prueba, resultado) values ('Un horario cancelado se puede volver a reservar', 'FALLO: ' || sqlerrm);
  end;

  -- 10. La clave anónima de Supabase no ve datos (RLS sin políticas)
  insert into _res (prueba, resultado)
  select 'RLS activo en ' || count(*) || ' tablas',
         case when count(*) = (select count(*) from pg_tables where schemaname = 'public') then 'OK' else 'FALLO' end
  from pg_tables t join pg_class c on c.relname = t.tablename
  where t.schemaname = 'public' and c.relrowsecurity;
end
$t$;

select n, prueba, resultado from _res order by n;

rollback;
