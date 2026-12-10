-- =====================================================================
-- Resumen semanal por mail (viernes 9:00) — diciembre 2026
-- =====================================================================
-- Correr en el SQL Editor de Supabase (base Envios) DESPUÉS de publicar la
-- función resumen-semanal. Se puede correr más de una vez.
--
-- * resumen_semanal (una sola fila, id = 1): a quiénes les llega y si está
--   activo. Se edita en Gestión → ⚙ → Acceso → 📧 Resumen semanal.
-- * resumen_semanal_envios: registro de cada envío (y del error si no salió).
--   Las dos tablas solo las ven y cambian los administradores.
-- * Una clave al azar en el Vault de Supabase. La base la manda a la función
--   en cada llamada programada y la función la verifica con
--   resumen_semanal_clave_ok() (nadie la tiene que copiar a mano).
-- * pg_cron: todos los viernes a las 12:00 UTC = 9:00 de Argentina, llama a
--   la función con pg_net.
-- =====================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.resumen_semanal (
  id integer primary key default 1 check (id = 1),
  destinatarios text[] not null default '{}',
  activo boolean not null default true,
  actualizado timestamptz not null default now(),
  actualizado_por text not null default ''
);
insert into public.resumen_semanal (id) values (1) on conflict (id) do nothing;

create table if not exists public.resumen_semanal_envios (
  id bigint generated always as identity primary key,
  creado timestamptz not null default now(),
  destinatarios text[] not null default '{}',
  prueba boolean not null default false,
  por text not null default '',
  ok boolean not null default false,
  error text not null default '',
  asunto text not null default ''
);

alter table public.resumen_semanal enable row level security;
alter table public.resumen_semanal_envios enable row level security;
revoke all on public.resumen_semanal, public.resumen_semanal_envios from anon;
grant select, insert, update on public.resumen_semanal to authenticated;
grant select on public.resumen_semanal_envios to authenticated;
drop policy if exists "resumen: admin" on public.resumen_semanal;
create policy "resumen: admin" on public.resumen_semanal for all to authenticated
  using ((select public.gestion_es_admin())) with check ((select public.gestion_es_admin()));
drop policy if exists "resumen envios: admin lee" on public.resumen_semanal_envios;
create policy "resumen envios: admin lee" on public.resumen_semanal_envios for select to authenticated
  using ((select public.gestion_es_admin()));

-- Clave para las llamadas programadas (en el Vault)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'resumen_semanal_clave') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'resumen_semanal_clave',
      'La usa pg_cron para llamar a la función resumen-semanal');
  end if;
end $$;

create or replace function public.resumen_semanal_clave_ok(p_clave text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(p_clave, '') <> '' and exists (
    select 1 from vault.decrypted_secrets where name = 'resumen_semanal_clave' and decrypted_secret = p_clave);
$$;
revoke all on function public.resumen_semanal_clave_ok(text) from public, anon, authenticated;
grant execute on function public.resumen_semanal_clave_ok(text) to service_role;

-- Programación: viernes 9:00 de Argentina (12:00 UTC; Argentina no cambia de hora)
select cron.schedule(
  'resumen-semanal',
  '0 12 * * 5',
  $cron$
  select net.http_post(
    url := 'https://sjhonbjphfacajftptgg.supabase.co/functions/v1/resumen-semanal',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-resumen-clave', (select decrypted_secret from vault.decrypted_secrets where name = 'resumen_semanal_clave')),
    body := '{"accion":"enviar"}'::jsonb,
    timeout_milliseconds := 120000);
  $cron$
);

-- Control: tiene que mostrar el trabajo "resumen-semanal" con 0 12 * * 5
select jobname, schedule, active from cron.job where jobname = 'resumen-semanal';
