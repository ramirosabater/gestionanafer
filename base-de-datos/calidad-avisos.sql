-- =====================================================================
-- Calidad: avisos por mail a los responsables de acciones de mejora
-- (diciembre 2026)
-- =====================================================================
-- Correr en el SQL Editor de Supabase (base Envios) DESPUÉS de publicar la
-- función avisos-calidad (y después de calidad-empleados.sql). Se puede correr
-- más de una vez.
--
-- * calidad_pac.plazo_respuesta: hasta cuándo tiene el responsable para
--   completar los puntos 2, 3 y 4 (lo pone Calidad en el punto 1).
-- * calidad_avisos: registro de cada mail (a quién, cuándo, si salió).
--   Lo ve quien ve Acciones de mejora; lo escribe solo la función.
-- * Recordatorios: de lunes a viernes a las 9:10 de Argentina (12:10 UTC), la
--   base llama a la función, que avisa (como mucho una vez por semana por
--   acción) cuando:
--     - pasó el plazo para responder y el responsable no completó su parte;
--     - pasó la fecha límite de implementación y la acción sigue abierta.
--   La llamada lleva una clave al azar guardada en el Vault (nadie la copia).
-- * El aviso al asignar lo pide Gestión al guardar la acción de mejora.
-- =====================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

alter table public.calidad_pac add column if not exists plazo_respuesta date;

create table if not exists public.calidad_avisos (
  id bigint generated always as identity primary key,
  creado timestamptz not null default now(),
  pac_id text not null,
  legajo integer,
  tipo text not null,                      -- asignado | sin_responder | accion_vencida
  para text[] not null default '{}',
  ok boolean not null default false,
  error text not null default '',
  por text not null default ''             -- quién lo pidió (email) o 'programado'
);
create index if not exists calidad_avisos_pac_idx on public.calidad_avisos(pac_id, tipo, creado desc);
alter table public.calidad_avisos enable row level security;
revoke all on public.calidad_avisos from anon;
grant select on public.calidad_avisos to authenticated;
drop policy if exists "avisos: ver" on public.calidad_avisos;
create policy "avisos: ver" on public.calidad_avisos for select to authenticated
  using ((select public.puede_ver(array['ncpac', 'calidash'])));

-- Clave para las llamadas programadas (en el Vault)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'calidad_avisos_clave') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'calidad_avisos_clave',
      'La usa pg_cron para llamar a la función avisos-calidad');
  end if;
end $$;

create or replace function public.calidad_avisos_clave_ok(p_clave text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(p_clave, '') <> '' and exists (
    select 1 from vault.decrypted_secrets where name = 'calidad_avisos_clave' and decrypted_secret = p_clave);
$$;
revoke all on function public.calidad_avisos_clave_ok(text) from public, anon, authenticated;
grant execute on function public.calidad_avisos_clave_ok(text) to service_role;

-- Recordatorios: lunes a viernes 9:10 de Argentina
select cron.schedule(
  'calidad-avisos',
  '10 12 * * 1-5',
  $cron$
  select net.http_post(
    url := 'https://sjhonbjphfacajftptgg.supabase.co/functions/v1/avisos-calidad',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-avisos-clave', (select decrypted_secret from vault.decrypted_secrets where name = 'calidad_avisos_clave')),
    body := '{"accion":"recordatorios"}'::jsonb,
    timeout_milliseconds := 120000);
  $cron$
);

-- Control: tiene que mostrar el trabajo "calidad-avisos" con 10 12 * * 1-5
select jobname, schedule, active from cron.job where jobname = 'calidad-avisos';
