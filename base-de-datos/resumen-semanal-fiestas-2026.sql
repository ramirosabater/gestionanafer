-- =====================================================================
-- Resumen semanal en las fiestas 2026: sale antes, a las 10:00
-- =====================================================================
-- Correr en el SQL Editor de Supabase (base Envios), DESPUÉS de volver a
-- publicar la función resumen-semanal. Se puede correr más de una vez.
--   * Jueves 24/12/2026 y jueves 31/12/2026 a las 10:00 (13:00 UTC).
--   * El viernes 25/12 y el viernes 1/1 NO sale (para que no llegue dos veces).
--   * Desde el viernes 8/1/2027 sigue como siempre: viernes 9:00.
-- Para que el segundo salga el miércoles 30 en vez del 31: cambiar 24,31 por
-- 24,30 y '2026-12-31' por '2026-12-30'.
-- =====================================================================
select cron.schedule('resumen-semanal-fiestas', '0 13 24,31 12 *', $cron$
  select net.http_post(
    url := 'https://sjhonbjphfacajftptgg.supabase.co/functions/v1/resumen-semanal',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-resumen-clave', (select decrypted_secret from vault.decrypted_secrets where name = 'resumen_semanal_clave')),
    body := '{"accion":"enviar"}'::jsonb,
    timeout_milliseconds := 120000)
  where (now() at time zone 'America/Argentina/Buenos_Aires')::date in ('2026-12-24', '2026-12-31');
$cron$);

select cron.schedule('resumen-semanal', '0 12 * * 5', $cron$
  select net.http_post(
    url := 'https://sjhonbjphfacajftptgg.supabase.co/functions/v1/resumen-semanal',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-resumen-clave', (select decrypted_secret from vault.decrypted_secrets where name = 'resumen_semanal_clave')),
    body := '{"accion":"enviar"}'::jsonb,
    timeout_milliseconds := 120000)
  where (now() at time zone 'America/Argentina/Buenos_Aires')::date not in ('2026-12-25', '2027-01-01');
$cron$);

-- Control: los dos trabajos activos, y a quiénes les llega
select j.jobname, j.schedule, j.active, r.activo as resumen_activo, r.destinatarios
from cron.job j cross join resumen_semanal r
where j.jobname like 'resumen-semanal%' order by 1;
