-- =====================================================================
-- Stock de sucursales (RO-1901) — diciembre 2026
-- ---------------------------------------------------------------------
-- Reemplaza la planilla PLANILLA_STOCK (una hoja por sucursal, una fila por
-- carga: fecha, "mercadería" y la cantidad de cada producto).
--
-- * Las sucursales cargan desde el FICHAJE con legajo + PIN (como los
--   reclamos de Calidad). La sucursal sale de la ficha del empleado.
-- * Se puede cargar y corregir libremente el mismo día y hasta las 10 h del
--   día siguiente (hora argentina). Después el día queda CERRADO: solo
--   pueden corregir (con motivo) los empleados con el tilde "Corrige días
--   cerrados" y los usuarios de Gestión con permiso "Stock de sucursales"
--   en Editar (los administradores siempre).
-- * Cada corrección queda en el historial de la carga: quién, cuándo, qué
--   había antes y el motivo. No se borra nada: se anula con motivo.
-- * TODAS las escrituras pasan por las funciones de abajo (la tabla no se
--   puede modificar directo), así el cierre no se puede saltear.
--
-- Correr en el SQL Editor de Supabase. Se puede correr más de una vez.
-- =====================================================================

-- ---------- Listas (productos, "mercadería" y sucursales) ----------
create table if not exists public.stock_listas (
  id text primary key,
  valores jsonb not null default '[]'::jsonb,
  actualizado timestamptz not null default now()
);
insert into public.stock_listas (id, valores) values
  ('productos', '["S1500","S2000","S1750","A1500","A2250","A500","AS750","A500CG","B8A","B20A","B12A","SB1500","SB500","C1500","DAN","E12A","E20A","ES1500","B8V","B12V","B20V","E12V","E20V","PROMO MUNDIAL","DFC","BBA","VASOS","CAN","R-8"]'),
  ('conceptos', '["Mercadería recibida","Stock al cierre"]'),
  ('sucursales', '["Kennedy","KM5","KM8","Canadá","Rada Tilly","Polonia","Rivadavia","Caleta"]')
on conflict (id) do nothing;
alter table public.stock_listas enable row level security;
drop policy if exists "seg: ver" on public.stock_listas;
drop policy if exists "seg: cambiar" on public.stock_listas;
create policy "seg: ver" on public.stock_listas for select to authenticated using ((select public.puede_ver('{stock,tableros}'::text[])));
create policy "seg: cambiar" on public.stock_listas for update to authenticated
  using ((select public.puede_editar('{stock}'::text[]))) with check ((select public.puede_editar('{stock}'::text[])));
revoke all on public.stock_listas from anon;
grant select, update on public.stock_listas to authenticated;
grant all on public.stock_listas to service_role;

create or replace function public.stock_lista(p_id text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select valores from stock_listas where id = p_id), '[]'::jsonb)
$$;
revoke all on function public.stock_lista(text) from public, anon;

-- ---------- Cargas ----------
create table if not exists public.stock_cargas (
  id text primary key,
  sucursal text not null,
  fecha date not null,
  concepto text not null,
  cantidades jsonb not null default '{}'::jsonb,       -- {"B20A": 120, "S1500": 48, ...}
  observaciones text not null default '',
  creado_en timestamptz not null default now(),
  creado_por text not null default '',                  -- "Legajo 397 · Nogues, Sergio" o el email de Gestión
  cargado_legajo integer,
  modificado_en timestamptz,
  modificado_por text not null default '',
  historial jsonb not null default '[]'::jsonb,         -- [{en, por, motivo, accion, antes:{fecha, concepto, cantidades, observaciones}}]
  anulado_en timestamptz,
  anulado_por text not null default '',
  motivo_anulacion text not null default ''
);
create index if not exists stock_cargas_suc_fecha_idx on public.stock_cargas (sucursal, fecha);
alter table public.stock_cargas enable row level security;
drop policy if exists "seg: ver" on public.stock_cargas;
create policy "seg: ver" on public.stock_cargas for select to authenticated using ((select public.puede_ver('{stock,tableros}'::text[])));
revoke all on public.stock_cargas from anon, authenticated;
grant select on public.stock_cargas to authenticated;     -- escribir: solo con las funciones
grant all on public.stock_cargas to service_role;

-- ---------- Empleados: quién carga, de qué sucursal y quién corrige ----------
alter table public.empleados add column if not exists stock_carga boolean not null default false;
alter table public.empleados add column if not exists stock_sucursal text not null default '';
alter table public.empleados add column if not exists stock_corrige boolean not null default false;

-- ---------- Día abierto / cerrado (hora argentina) ----------
create or replace function public.stock_ahora() returns timestamp
language sql stable as $$ select (now() at time zone 'America/Argentina/Buenos_Aires') $$;
-- Abierto: hoy, o ayer hasta las 10:00.
create or replace function public.stock_dia_abierto(p_fecha date) returns boolean
language sql stable as $$
  select p_fecha = (public.stock_ahora())::date
      or (p_fecha = (public.stock_ahora())::date - 1 and (public.stock_ahora())::time < time '10:00')
$$;

-- Cantidades: solo códigos con forma de producto y números enteros (sin ceros)
create or replace function public.stock_limpiar(p jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_object_agg(upper(trim(k)), (v #>> '{}')::numeric::int), '{}'::jsonb)
  from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) e(k, v)
  where trim(k) ~ '^[A-Za-z0-9][A-Za-z0-9 ./\-]{0,24}$'
    and jsonb_typeof(v) in ('number', 'string') and (v #>> '{}') ~ '^-?[0-9]{1,6}$' and (v #>> '{}')::int <> 0
$$;

-- ---------- Guardado (común a fichaje y Gestión) ----------
-- p_autorizado: puede tocar días cerrados. p_por: quién (texto).
create or replace function public.stock__guardar(p_id text, p_sucursal text, p_fecha date, p_concepto text, p_cantidades jsonb,
  p_obs text, p_motivo text, p_por text, p_legajo integer, p_autorizado boolean)
returns json language plpgsql security definer set search_path = public as $$
declare c stock_cargas; cant jsonb := public.stock_limpiar(p_cantidades); hoy date := (public.stock_ahora())::date;
  mot text := left(trim(coalesce(p_motivo, '')), 300); nuevo text; cerrado boolean;
begin
  if p_fecha is null or p_fecha > hoy then return json_build_object('ok', false, 'motivo', 'fecha'); end if;
  if p_fecha < hoy - 400 then return json_build_object('ok', false, 'motivo', 'fecha'); end if;
  if coalesce(trim(p_sucursal), '') = '' or not (public.stock_lista('sucursales') ? p_sucursal) then return json_build_object('ok', false, 'motivo', 'sucursal'); end if;
  if not (public.stock_lista('conceptos') ? p_concepto) then return json_build_object('ok', false, 'motivo', 'concepto'); end if;
  if cant = '{}'::jsonb then return json_build_object('ok', false, 'motivo', 'sin_cantidades'); end if;
  if p_id is null or p_id = '' then
    cerrado := not public.stock_dia_abierto(p_fecha);
    if cerrado and not p_autorizado then return json_build_object('ok', false, 'motivo', 'dia_cerrado'); end if;
    if cerrado and mot = '' then return json_build_object('ok', false, 'motivo', 'falta_motivo'); end if;
    nuevo := 'stk_' || to_char(clock_timestamp(), 'YYMMDDHH24MISSMS') || '_' || substr(md5(random()::text), 1, 5);
    insert into stock_cargas (id, sucursal, fecha, concepto, cantidades, observaciones, creado_por, cargado_legajo, historial)
    values (nuevo, p_sucursal, p_fecha, p_concepto, cant, left(coalesce(p_obs, ''), 1000), left(p_por, 120), p_legajo,
      case when cerrado then jsonb_build_array(jsonb_build_object('en', now(), 'por', left(p_por, 120), 'motivo', mot, 'accion', 'carga de un día cerrado')) else '[]'::jsonb end);
    return json_build_object('ok', true, 'id', nuevo);
  end if;
  select * into c from stock_cargas where id = p_id for update;
  if not found or c.anulado_en is not null then return json_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if c.sucursal <> p_sucursal and not p_autorizado then return json_build_object('ok', false, 'motivo', 'sucursal'); end if;
  cerrado := not (public.stock_dia_abierto(c.fecha) and public.stock_dia_abierto(p_fecha));
  if cerrado and not p_autorizado then return json_build_object('ok', false, 'motivo', 'dia_cerrado'); end if;
  if cerrado and mot = '' then return json_build_object('ok', false, 'motivo', 'falta_motivo'); end if;
  update stock_cargas set sucursal = p_sucursal, fecha = p_fecha, concepto = p_concepto, cantidades = cant,
    observaciones = left(coalesce(p_obs, ''), 1000), modificado_en = now(), modificado_por = left(p_por, 120),
    historial = historial || jsonb_build_array(jsonb_build_object('en', now(), 'por', left(p_por, 120), 'motivo', mot,
      'accion', case when cerrado then 'corrección de un día cerrado' else 'corrección' end,
      'antes', jsonb_build_object('sucursal', c.sucursal, 'fecha', c.fecha, 'concepto', c.concepto, 'cantidades', c.cantidades, 'observaciones', c.observaciones)))
  where id = p_id;
  return json_build_object('ok', true, 'id', p_id);
end $$;
revoke all on function public.stock__guardar(text, text, date, text, jsonb, text, text, text, integer, boolean) from public, anon, authenticated;

create or replace function public.stock__anular(p_id text, p_motivo text, p_por text, p_sucursal text, p_autorizado boolean)
returns json language plpgsql security definer set search_path = public as $$
declare c stock_cargas; mot text := left(trim(coalesce(p_motivo, '')), 300);
begin
  if mot = '' then return json_build_object('ok', false, 'motivo', 'falta_motivo'); end if;
  select * into c from stock_cargas where id = p_id for update;
  if not found or c.anulado_en is not null then return json_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if p_sucursal is not null and c.sucursal <> p_sucursal then return json_build_object('ok', false, 'motivo', 'sucursal'); end if;
  if not public.stock_dia_abierto(c.fecha) and not p_autorizado then return json_build_object('ok', false, 'motivo', 'dia_cerrado'); end if;
  update stock_cargas set anulado_en = now(), anulado_por = left(p_por, 120), motivo_anulacion = mot,
    historial = historial || jsonb_build_array(jsonb_build_object('en', now(), 'por', left(p_por, 120), 'motivo', mot, 'accion', 'anulación'))
  where id = p_id;
  return json_build_object('ok', true);
end $$;
revoke all on function public.stock__anular(text, text, text, text, boolean) from public, anon, authenticated;

-- ---------- Fichaje (legajo + PIN) ----------
create or replace function public.stock_mis_permisos(p_legajo integer, p_pin text)
returns json language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare emp empleados; hoy date := (public.stock_ahora())::date;
begin
  select * into emp from empleados where legajo = p_legajo;
  if not found then return json_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if emp.pin_hash is null or emp.pin_hash <> crypt(p_pin, emp.pin_hash) then return json_build_object('ok', false, 'motivo', 'pin_incorrecto'); end if;
  if not coalesce(emp.stock_carga, false) or coalesce(emp.stock_sucursal, '') = '' then return json_build_object('ok', true, 'carga', false); end if;
  return json_build_object('ok', true, 'carga', true, 'corrige', coalesce(emp.stock_corrige, false), 'sucursal', emp.stock_sucursal,
    'hoy', hoy, 'ayer_abierto', public.stock_dia_abierto(hoy - 1),
    'productos', public.stock_lista('productos'), 'conceptos', public.stock_lista('conceptos'),
    'cargas', (select coalesce(json_agg(json_build_object('id', s.id, 'fecha', s.fecha, 'concepto', s.concepto, 'cantidades', s.cantidades,
        'observaciones', s.observaciones, 'creado_por', s.creado_por, 'modificado', s.modificado_en is not null,
        'abierto', public.stock_dia_abierto(s.fecha)) order by s.fecha desc, s.creado_en desc), '[]'::json)
      from stock_cargas s where s.sucursal = emp.stock_sucursal and s.anulado_en is null and s.fecha >= hoy - 7));
end $$;

create or replace function public.stock_guardar(p_legajo integer, p_pin text, p_id text, p_fecha date, p_concepto text, p_cantidades jsonb, p_obs text, p_motivo text)
returns json language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare emp empleados;
begin
  select * into emp from empleados where legajo = p_legajo;
  if not found or emp.pin_hash is null or emp.pin_hash <> crypt(p_pin, emp.pin_hash) then return json_build_object('ok', false, 'motivo', 'pin_incorrecto'); end if;
  if not coalesce(emp.stock_carga, false) or coalesce(emp.stock_sucursal, '') = '' then return json_build_object('ok', false, 'motivo', 'sin_permiso'); end if;
  return public.stock__guardar(p_id, emp.stock_sucursal, p_fecha, p_concepto, p_cantidades, p_obs, p_motivo,
    'Legajo ' || emp.legajo || ' · ' || coalesce(emp.apellido, '') || ', ' || coalesce(emp.nombre, ''), emp.legajo, coalesce(emp.stock_corrige, false));
end $$;

create or replace function public.stock_anular(p_legajo integer, p_pin text, p_id text, p_motivo text)
returns json language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare emp empleados;
begin
  select * into emp from empleados where legajo = p_legajo;
  if not found or emp.pin_hash is null or emp.pin_hash <> crypt(p_pin, emp.pin_hash) then return json_build_object('ok', false, 'motivo', 'pin_incorrecto'); end if;
  if not coalesce(emp.stock_carga, false) then return json_build_object('ok', false, 'motivo', 'sin_permiso'); end if;
  return public.stock__anular(p_id, p_motivo, 'Legajo ' || emp.legajo || ' · ' || coalesce(emp.apellido, '') || ', ' || coalesce(emp.nombre, ''),
    emp.stock_sucursal, coalesce(emp.stock_corrige, false));
end $$;
revoke all on function public.stock_mis_permisos(integer, text) from public;
revoke all on function public.stock_guardar(integer, text, text, date, text, jsonb, text, text) from public;
revoke all on function public.stock_anular(integer, text, text, text) from public;
grant execute on function public.stock_mis_permisos(integer, text) to anon, authenticated;
grant execute on function public.stock_guardar(integer, text, text, date, text, jsonb, text, text) to anon, authenticated;
grant execute on function public.stock_anular(integer, text, text, text) to anon, authenticated;

-- ---------- Gestión (permiso "Stock de sucursales" en Editar) ----------
create or replace function public.stock_guardar_gestion(p_id text, p_sucursal text, p_fecha date, p_concepto text, p_cantidades jsonb, p_obs text, p_motivo text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public.puede_editar('{stock}'::text[]) then return json_build_object('ok', false, 'motivo', 'sin_permiso'); end if;
  return public.stock__guardar(p_id, p_sucursal, p_fecha, p_concepto, p_cantidades, p_obs, p_motivo, coalesce(auth.jwt() ->> 'email', 'Gestión'), null, true);
end $$;
create or replace function public.stock_anular_gestion(p_id text, p_motivo text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public.puede_editar('{stock}'::text[]) then return json_build_object('ok', false, 'motivo', 'sin_permiso'); end if;
  return public.stock__anular(p_id, p_motivo, coalesce(auth.jwt() ->> 'email', 'Gestión'), null, true);
end $$;
-- Personal de sucursales: quién carga, de qué sucursal y quién corrige días cerrados
create or replace function public.stock_personal()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public.puede_ver('{stock}'::text[]) then return json_build_object('ok', false, 'motivo', 'sin_permiso'); end if;
  return json_build_object('ok', true, 'empleados', (select coalesce(json_agg(row_to_json(x) order by x.apellido, x.nombre), '[]'::json) from (
    select legajo, apellido, nombre, sector, coalesce(stock_carga, false) as stock_carga, coalesce(stock_sucursal, '') as stock_sucursal,
           coalesce(stock_corrige, false) as stock_corrige
    from empleados where activo is not false) x));
end $$;
create or replace function public.stock_set_personal(p_legajo integer, p_carga boolean, p_sucursal text, p_corrige boolean)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public.puede_editar('{stock}'::text[]) then return json_build_object('ok', false, 'motivo', 'sin_permiso'); end if;
  if coalesce(p_carga, false) and not (public.stock_lista('sucursales') ? coalesce(p_sucursal, '')) then return json_build_object('ok', false, 'motivo', 'sucursal'); end if;
  update empleados set stock_carga = coalesce(p_carga, false), stock_sucursal = coalesce(p_sucursal, ''), stock_corrige = coalesce(p_corrige, false)
  where legajo = p_legajo;
  if not found then return json_build_object('ok', false, 'motivo', 'no_existe'); end if;
  return json_build_object('ok', true);
end $$;
revoke all on function public.stock_guardar_gestion(text, text, date, text, jsonb, text, text) from public, anon;
revoke all on function public.stock_anular_gestion(text, text) from public, anon;
revoke all on function public.stock_personal() from public, anon;
revoke all on function public.stock_set_personal(integer, boolean, text, boolean) from public, anon;
grant execute on function public.stock_guardar_gestion(text, text, date, text, jsonb, text, text) to authenticated;
grant execute on function public.stock_anular_gestion(text, text) to authenticated;
grant execute on function public.stock_personal() to authenticated;
grant execute on function public.stock_set_personal(integer, boolean, text, boolean) to authenticated;
