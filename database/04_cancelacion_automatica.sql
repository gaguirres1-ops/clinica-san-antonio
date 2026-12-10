
CREATE OR REPLACE FUNCTION public.cancelar_citas_vencidas()
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
    cita_vencida RECORD;
    notificacion_id integer;
    total integer := 0;
BEGIN
    FOR cita_vencida IN
        SELECT c.id_cita, c.id_paciente,
               c.id_medico, c.id_horario
        FROM public.cita c
        JOIN public.horario h
            ON h.id_horario = c.id_horario
        WHERE c.estado IN (
            'Pendiente de pago', 'Reprogramada'
        )
        AND NOT EXISTS (
            SELECT 1 FROM public.pago p
            WHERE p.id_cita = c.id_cita
        )
        AND (
            c.fecha_limite_pago <= clock_timestamp()
            OR (h.fecha + h.hora_inicio)
                AT TIME ZONE 'America/Lima'
                <= clock_timestamp()
        )
        ORDER BY c.id_cita
        LIMIT 100
        FOR UPDATE OF c SKIP LOCKED
    LOOP
        -- Comprobar nuevamente que no exista un pago.
        IF EXISTS (
            SELECT 1 FROM public.pago
            WHERE id_cita = cita_vencida.id_cita
        ) THEN
            CONTINUE;
        END IF;

        -- Bloquear el horario antes de modificarlo.
        PERFORM 1 FROM public.horario
        WHERE id_horario = cita_vencida.id_horario
        FOR UPDATE;

        -- Cancelar la cita vencida.
        UPDATE public.cita
        SET estado = 'Cancelada',
            fecha_cancelacion = now(),
            fecha_limite_pago = NULL
        WHERE id_cita = cita_vencida.id_cita;

        -- Liberar el horario si ninguna otra cita lo ocupa.
        UPDATE public.horario h
        SET estado = 'disponible'
        WHERE h.id_horario = cita_vencida.id_horario
        AND h.estado = 'ocupado'
        AND NOT EXISTS (
            SELECT 1 FROM public.cita c
            WHERE c.id_horario = h.id_horario
            AND c.estado <> 'Cancelada'
        );

        -- Registrar el evento.
        INSERT INTO public.cita_evento
            (id_cita, descripcion, actor)
        VALUES (
            cita_vencida.id_cita,
            'Cita cancelada automáticamente por vencimiento del plazo de pago.',
            'Sistema'
        );

        -- Crear la notificación.
        INSERT INTO public.notificacion
            (id_cita, tipo, mensaje)
        VALUES (
            cita_vencida.id_cita,
            'Cita cancelada por impago',
            'La cita fue cancelada automáticamente porque venció el plazo de pago.'
        )
        RETURNING id_notificacion
        INTO notificacion_id;

        -- Notificar al paciente, médico y administradores.
        INSERT INTO public.destinatario_notificacion
            (id_notificacion, id_usuario)
        SELECT notificacion_id, destinatario
        FROM (
            SELECT cita_vencida.id_paciente AS destinatario
            UNION
            SELECT cita_vencida.id_medico
            UNION
            SELECT id_administrador
            FROM public.administrador
        ) usuarios;

        total := total + 1;
    END LOOP;

    RETURN total;
END;
$$;

REVOKE EXECUTE
ON FUNCTION public.cancelar_citas_vencidas()
FROM PUBLIC, anon, authenticated, service_role;
