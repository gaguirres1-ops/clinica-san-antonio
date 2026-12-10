CREATE EXTENSION IF NOT EXISTS pg_cron
WITH SCHEMA pg_catalog;

SELECT cron.schedule(
    'cancelar-citas-vencidas',
    '* * * * *',
    'SELECT public.cancelar_citas_vencidas();'
);