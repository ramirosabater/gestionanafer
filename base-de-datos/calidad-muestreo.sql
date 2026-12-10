-- =====================================================================
-- Calidad: MUESTREO DIARIO (RO-0206, revisión 5) — diciembre 2026
-- =====================================================================
-- Correr en el SQL Editor de Supabase (base Envios), después de calidad.sql,
-- calidad-empleados.sql y permisos-por-usuario.sql. Se puede correr de nuevo.
--
-- * Tabla calidad_muestreo: una fila por muestreo (normalmente uno por día de
--   producción). Lo medido va en "valores" (jsonb {clave: número | 'ok' | 'no'});
--   las claves, unidades y referencias están en gestion/muestreo-parametros.js.
--   Los límites se pueden ajustar en Gestión → ⚙ → Calidad
--   (calidad_listas id 'muestreo_parametros').
-- * Permiso nuevo de Gestión: "muestreo" (Muestreo diario). Lo ven también
--   Indicadores de calidad y Dashboards; lo cambia quien tiene Editar.
-- * Empleados: empleados.calidad_muestreo → desde el fichaje (legajo + PIN)
--   ve "Muestreo diario" y carga el del día. Se asigna en
--   Gestión → ⚙ → Calidad → Personal de Calidad.
-- * No se borra nada: se anula con motivo (igual que reclamos y acciones).
-- =====================================================================
create table if not exists public.calidad_muestreo (
  id text primary key,
  fecha date not null,
  hora text not null default '',
  lote text not null default '',              -- lote de producción (día del año)
  valores jsonb not null default '{}'::jsonb, -- {clave: número | 'ok' | 'no'}; sin clave = no se midió
  observaciones text not null default '',
  responsable text not null default '',       -- quién midió (nombre)
  cargado_legajo integer,                     -- si lo cargó un empleado desde el fichaje
  revision text not null default '5',         -- revisión del RO-0206
  creado_por text not null default '',
  actualizado timestamptz not null default now(),
  anulado_en timestamptz,
  anulado_por text not null default '',
  motivo_anulacion text not null default ''
);
create index if not exists calidad_muestreo_fecha_idx on public.calidad_muestreo(fecha);

alter table public.calidad_muestreo enable row level security;
revoke all on public.calidad_muestreo from anon;
grant select, insert, update, delete on public.calidad_muestreo to authenticated;
drop policy if exists "seg: ver" on public.calidad_muestreo;
drop policy if exists "seg: crear" on public.calidad_muestreo;
drop policy if exists "seg: cambiar" on public.calidad_muestreo;
drop policy if exists "seg: borrar" on public.calidad_muestreo;
create policy "seg: ver" on public.calidad_muestreo for select to authenticated
  using ((select public.puede_ver(array['muestreo', 'calidash', 'tableros'])));
create policy "seg: crear" on public.calidad_muestreo for insert to authenticated
  with check ((select public.puede_editar(array['muestreo'])));
create policy "seg: cambiar" on public.calidad_muestreo for update to authenticated
  using ((select public.puede_editar(array['muestreo']))) with check ((select public.puede_editar(array['muestreo'])));
create policy "seg: borrar" on public.calidad_muestreo for delete to authenticated
  using ((select public.puede_editar(array['muestreo'])));

-- calidad_listas: quien tiene Muestreo diario también lee y ajusta las
-- referencias del muestreo (se suma a las políticas que ya tenga la tabla).
drop policy if exists "seg muestreo: ver" on public.calidad_listas;
drop policy if exists "seg muestreo: crear" on public.calidad_listas;
drop policy if exists "seg muestreo: cambiar" on public.calidad_listas;
create policy "seg muestreo: ver" on public.calidad_listas for select to authenticated
  using ((select public.puede_ver(array['muestreo'])));
create policy "seg muestreo: crear" on public.calidad_listas for insert to authenticated
  with check (id = 'muestreo_parametros' and (select public.puede_editar(array['muestreo'])));
create policy "seg muestreo: cambiar" on public.calidad_listas for update to authenticated
  using (id = 'muestreo_parametros' and (select public.puede_editar(array['muestreo'])))
  with check (id = 'muestreo_parametros' and (select public.puede_editar(array['muestreo'])));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'calidad_muestreo') then
    alter publication supabase_realtime add table public.calidad_muestreo;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Empleados que cargan el muestreo desde el fichaje
-- ---------------------------------------------------------------------
alter table public.empleados add column if not exists calidad_muestreo boolean not null default false;

-- Permisos de Calidad del empleado (reemplaza la de calidad-empleados.sql:
-- devuelve lo mismo + muestreo, referencias y lo cargado hoy)
create or replace function public.calidad_mis_permisos(p_legajo integer, p_pin text)
returns json language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare emp empleados; hoy date := public.calidad_hoy(); anio integer := extract(year from public.calidad_hoy());
begin
  select * into emp from empleados where legajo = p_legajo;
  if not found then return json_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if emp.pin_hash is null or emp.pin_hash <> crypt(p_pin, emp.pin_hash) then
    return json_build_object('ok', false, 'motivo', 'pin_incorrecto'); end if;
  return json_build_object('ok', true,
    'reclamos', coalesce(emp.calidad_reclamos, false),
    'acciones', coalesce(emp.calidad_acciones, false),
    'muestreo', coalesce(emp.calidad_muestreo, false),
    'origen', coalesce(emp.calidad_origen, ''),
    'hoy', hoy, 'anio', anio,
    'proximo_numero', public.calidad_proximo_reclamo(anio),
    'acciones_pendientes', (select count(*) from calidad_pac where responsable_legajo = p_legajo and anulado_en is null and estado <> 'Cerrada' and resp_completo_en is null),
    'muestreo_ajustes', public.calidad_lista('muestreo_parametros'),
    'muestreo_hoy', (select coalesce(json_agg(json_build_object('hora', m.hora, 'lote', m.lote, 'responsable', m.responsable) order by m.hora), '[]'::json)
                     from calidad_muestreo m where m.fecha = hoy and m.anulado_en is null),
    'listas', json_build_object(
      'productos', public.calidad_lista('productos'), 'desvios', public.calidad_lista('desvios'),
      'reclamos_cliente', public.calidad_lista('reclamos_cliente'), 'origenes_reclamo', public.calidad_lista('origenes_reclamo'),
      'riesgos', public.calidad_lista('riesgos'), 'opciones_riesgo', public.calidad_lista('opciones_riesgo')));
end; $$;

-- Carga del muestreo desde el fichaje. La fecha es la de hoy (hora argentina).
-- Solo guarda claves con forma de parámetro y valores número / 'ok' / 'no'.
create or replace function public.calidad_cargar_muestreo(p_legajo integer, p_pin text, p_datos jsonb)
returns json language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare emp empleados; hoy date := public.calidad_hoy(); vals jsonb := '{}'::jsonb; r record; nuevo text;
begin
  select * into emp from empleados where legajo = p_legajo;
  if not found then return json_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if emp.pin_hash is null or emp.pin_hash <> crypt(p_pin, emp.pin_hash) then
    return json_build_object('ok', false, 'motivo', 'pin_incorrecto'); end if;
  if not coalesce(emp.calidad_muestreo, false) then return json_build_object('ok', false, 'motivo', 'sin_permiso'); end if;
  if jsonb_typeof(coalesce(p_datos->'valores', 'null'::jsonb)) = 'object' then
    for r in select key, value from jsonb_each(p_datos->'valores') limit 60 loop
      if r.key ~ '^[a-z0-9_]{1,40}$' then
        if jsonb_typeof(r.value) = 'number' and abs((r.value#>>'{}')::numeric) < 1000000 then
          vals := vals || jsonb_build_object(r.key, r.value);
        elsif jsonb_typeof(r.value) = 'string' and r.value#>>'{}' in ('ok', 'no') then
          vals := vals || jsonb_build_object(r.key, r.value);
        end if;
      end if;
    end loop;
  end if;
  if vals = '{}'::jsonb then return json_build_object('ok', false, 'motivo', 'sin_valores'); end if;
  nuevo := 'mue_' || to_char(clock_timestamp(), 'YYMMDDHH24MISSMS') || '_' || substr(md5(random()::text), 1, 4);
  insert into calidad_muestreo (id, fecha, hora, lote, valores, observaciones, responsable, cargado_legajo, creado_por, actualizado)
  values (nuevo, hoy, left(coalesce(p_datos->>'hora', ''), 5), left(trim(coalesce(p_datos->>'lote', '')), 20), vals,
    left(coalesce(p_datos->>'observaciones', ''), 2000),
    trim(coalesce(emp.apellido, '') || ' ' || coalesce(emp.nombre, '')), emp.legajo,
    'Legajo ' || emp.legajo || ' · ' || coalesce(emp.apellido, '') || ', ' || coalesce(emp.nombre, '') || ' (fichaje)', now());
  return json_build_object('ok', true, 'id', nuevo, 'fecha', hoy);
end; $$;

revoke all on function public.calidad_mis_permisos(integer, text) from public;
revoke all on function public.calidad_cargar_muestreo(integer, text, jsonb) from public;
grant execute on function public.calidad_mis_permisos(integer, text) to anon, authenticated;
grant execute on function public.calidad_cargar_muestreo(integer, text, jsonb) to anon, authenticated;

-- Gestión: Personal de Calidad con el permiso de muestreo (reemplaza la de
-- calidad-empleados.sql; la ve también quien tiene Muestreo diario)
create or replace function public.calidad_personal()
returns json language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.puede_ver(array['reclamos', 'ncpac', 'muestreo']) then return json_build_object('ok', false, 'motivo', 'sin_permiso'); end if;
  return json_build_object('ok', true, 'empleados', (select coalesce(json_agg(row_to_json(x) order by x.apellido, x.nombre), '[]'::json) from (
    select legajo, apellido, nombre, sector, coalesce(calidad_reclamos, false) as calidad_reclamos,
           coalesce(calidad_acciones, false) as calidad_acciones, coalesce(calidad_origen, '') as calidad_origen,
           coalesce(calidad_muestreo, false) as calidad_muestreo
    from empleados where activo is not false) x));
end; $$;

create or replace function public.calidad_set_muestreo(p_legajo integer, p_muestreo boolean)
returns json language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.puede_editar(array['muestreo', 'reclamos', 'ncpac']) then return json_build_object('ok', false, 'motivo', 'sin_permiso'); end if;
  update empleados set calidad_muestreo = coalesce(p_muestreo, false) where legajo = p_legajo;
  if not found then return json_build_object('ok', false, 'motivo', 'no_existe'); end if;
  return json_build_object('ok', true);
end; $$;
revoke all on function public.calidad_personal() from public, anon;
revoke all on function public.calidad_set_muestreo(integer, boolean) from public, anon;
grant execute on function public.calidad_personal() to authenticated;
grant execute on function public.calidad_set_muestreo(integer, boolean) to authenticated;

-- Control
select (select count(*) from public.calidad_muestreo where anulado_en is null) as muestreos,
       (select count(*) from public.empleados where calidad_muestreo) as empleados_que_cargan;
