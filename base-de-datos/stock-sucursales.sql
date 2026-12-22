-- =====================================================================
-- Stock de sucursales (RO-1901) — diciembre 2026
-- ---------------------------------------------------------------------
-- Reemplaza la planilla PLANILLA_STOCK (una hoja por sucursal). Igual que
-- en la planilla, cada fila es un MOVIMIENTO: fecha, "mercadería" (qué fue:
-- venta del día, remito, factura, revendedor, cambio de envase…) y la
-- cantidad de cada producto, en positivo si entra y en negativo si sale.
-- El STOCK ACTUAL de cada sucursal es la suma de todos sus movimientos.
-- Los productos van con los nombres de la planilla 2027 (S1500, B20A, …).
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
  ('productos', '["S1500","S2000","S1750","A1500","A2250","A500","AS750","A500CG","B8A","B20A","B12A","SB1500","SB500","C1500","DAN","E12A","E20A","ES1500","B8V","B12V","B20V","E12V","E20V","PROMO MUNDIAL","DFC","BBA","VASOS","CAN","R-8","R12/20"]'),
  ('sucursales', '["Kennedy","KM5","KM8","KM12","Canadá","Rada Tilly","Polonia","Rivadavia","Caleta Olivia"]'),
  -- Tipos de movimiento (la "MERCADERÍA" de la planilla). signo: + entra, - sale, ± se carga con su signo.
  -- ref: pide referencia (nº de remito, factura, revendedor…). autorizado: solo quien corrige días cerrados.
  ('movimientos', '[
    {"nombre":"Venta del día","signo":"-","ref":false,"ayuda":"Opcional"},
    {"nombre":"Remito de descarga","signo":"+","ref":true,"ayuda":"Nº de remito"},
    {"nombre":"Factura","signo":"-","ref":true,"ayuda":"FAC A / B y número"},
    {"nombre":"Venta a revendedor","signo":"-","ref":true,"ayuda":"Revendedor"},
    {"nombre":"Retiro sin cargo","signo":"-","ref":true,"ayuda":"Quién retira y para qué"},
    {"nombre":"Donación autorizada","signo":"-","ref":true,"ayuda":"Quién autorizó y a quién"},
    {"nombre":"Consumo local","signo":"-","ref":false,"ayuda":"Opcional"},
    {"nombre":"Cambio de envase","signo":"±","ref":false,"ayuda":"Opcional"},
    {"nombre":"Otro movimiento","signo":"±","ref":true,"ayuda":"Detalle"},
    {"nombre":"Stock inicial","signo":"±","ref":false,"ayuda":"Opcional","autorizado":true},
    {"nombre":"Ajuste de inventario","signo":"±","ref":true,"ayuda":"Motivo del ajuste","autorizado":true}
  ]')
on conflict (id) do nothing;
-- Primera versión (diciembre 2026) → planilla 2027: productos con R12/20, sucursales con KM12 y Caleta Olivia
update public.stock_listas set valores = valores || '["R12/20"]'::jsonb where id = 'productos' and not (valores ? 'R12/20');
update public.stock_listas set valores = '["Kennedy","KM5","KM8","KM12","Canadá","Rada Tilly","Polonia","Rivadavia","Caleta Olivia"]'::jsonb
 where id = 'sucursales' and valores ? 'Caleta' and not (valores ? 'KM12');
delete from public.stock_listas where id = 'conceptos';
-- Logística: vasos y canillas con el nombre de la planilla 2027
do $$ begin
  if to_regclass('public.cargo_types') is not null then
    update public.cargo_types set name = 'VASOS' where upper(trim(name)) = 'VA';
    update public.cargo_types set name = 'CAN' where upper(trim(name)) = 'CDISP';
  end if;
end $$;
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
-- Un tipo de movimiento por nombre (o null)
create or replace function public.stock_tipo(p_nombre text) returns jsonb
language sql stable security definer set search_path = public as $$
  select t from jsonb_array_elements(public.stock_lista('movimientos')) t where t ->> 'nombre' = p_nombre limit 1
$$;
revoke all on function public.stock_tipo(text) from public, anon;

-- ---------- Cargas ----------
create table if not exists public.stock_cargas (
  id text primary key,
  sucursal text not null,
  fecha date not null,
  concepto text not null,                               -- tipo de movimiento ("Venta del día", "Remito de descarga", …)
  referencia text not null default '',                  -- nº de remito / factura, revendedor… (la "MERCADERÍA" de la planilla)
  cantidades jsonb not null default '{}'::jsonb,       -- {"B20A": 120, "S1500": -48, ...} (+ entra, - sale)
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
alter table public.stock_cargas add column if not exists referencia text not null default '';
create index if not exists stock_cargas_suc_fecha_idx on public.stock_cargas (sucursal, fecha);
-- Primera versión → movimientos
update public.stock_cargas set concepto = 'Remito de descarga' where concepto = 'Mercadería recibida';
update public.stock_cargas set sucursal = 'Caleta Olivia' where sucursal = 'Caleta';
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
update public.empleados set stock_sucursal = 'Caleta Olivia' where stock_sucursal = 'Caleta';
-- Los empleados de sucursal cargan solos el stock de su sucursal (la de su local asignado en RR.HH.);
-- stock_no_carga = true cuando en Gestión › 👥 Personal se les sacó a propósito.
alter table public.empleados add column if not exists stock_no_carga boolean not null default false;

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
-- p_autorizado: puede tocar días cerrados y cargar los movimientos "solo autorizados".
-- El signo lo pone el tipo: "+" entra (positivo), "-" sale (negativo), "±" como venga.
create or replace function public.stock_con_signo(p_cant jsonb, p_signo text) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_object_agg(k, case p_signo when '+' then abs((v #>> '{}')::int) when '-' then -abs((v #>> '{}')::int) else (v #>> '{}')::int end), '{}'::jsonb)
  from jsonb_each(p_cant) e(k, v)
$$;

drop function if exists public.stock__guardar(text, text, date, text, jsonb, text, text, text, integer, boolean);
create or replace function public.stock__guardar(p_id text, p_sucursal text, p_fecha date, p_concepto text, p_referencia text, p_cantidades jsonb,
  p_obs text, p_motivo text, p_por text, p_legajo integer, p_autorizado boolean)
returns json language plpgsql security definer set search_path = public as $$
declare c stock_cargas; t jsonb := public.stock_tipo(p_concepto); cant jsonb; hoy date := (public.stock_ahora())::date;
  mot text := left(trim(coalesce(p_motivo, '')), 300); ref text := left(trim(coalesce(p_referencia, '')), 120); nuevo text; cerrado boolean;
begin
  if p_fecha is null or p_fecha > hoy then return json_build_object('ok', false, 'motivo', 'fecha'); end if;
  if p_fecha < hoy - 400 and not p_autorizado then return json_build_object('ok', false, 'motivo', 'fecha'); end if;
  if coalesce(trim(p_sucursal), '') = '' or not (public.stock_lista('sucursales') ? p_sucursal) then return json_build_object('ok', false, 'motivo', 'sucursal'); end if;
  if t is null then return json_build_object('ok', false, 'motivo', 'concepto'); end if;
  if coalesce((t ->> 'autorizado')::boolean, false) and not p_autorizado then return json_build_object('ok', false, 'motivo', 'tipo_autorizado'); end if;
  if coalesce((t ->> 'ref')::boolean, false) and ref = '' then return json_build_object('ok', false, 'motivo', 'falta_referencia'); end if;
  cant := public.stock_con_signo(public.stock_limpiar(p_cantidades), coalesce(t ->> 'signo', '±'));
  if cant = '{}'::jsonb then return json_build_object('ok', false, 'motivo', 'sin_cantidades'); end if;
  if p_id is null or p_id = '' then
    cerrado := not public.stock_dia_abierto(p_fecha);
    if cerrado and not p_autorizado then return json_build_object('ok', false, 'motivo', 'dia_cerrado'); end if;
    if cerrado and mot = '' then return json_build_object('ok', false, 'motivo', 'falta_motivo'); end if;
    nuevo := 'stk_' || to_char(clock_timestamp(), 'YYMMDDHH24MISSMS') || '_' || substr(md5(random()::text), 1, 5);
    insert into stock_cargas (id, sucursal, fecha, concepto, referencia, cantidades, observaciones, creado_por, cargado_legajo, historial)
    values (nuevo, p_sucursal, p_fecha, p_concepto, ref, cant, left(coalesce(p_obs, ''), 1000), left(p_por, 120), p_legajo,
      case when cerrado then jsonb_build_array(jsonb_build_object('en', now(), 'por', left(p_por, 120), 'motivo', mot, 'accion', 'carga de un día cerrado')) else '[]'::jsonb end);
    return json_build_object('ok', true, 'id', nuevo);
  end if;
  select * into c from stock_cargas where id = p_id for update;
  if not found or c.anulado_en is not null then return json_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if c.sucursal <> p_sucursal and not p_autorizado then return json_build_object('ok', false, 'motivo', 'sucursal'); end if;
  cerrado := not (public.stock_dia_abierto(c.fecha) and public.stock_dia_abierto(p_fecha));
  if cerrado and not p_autorizado then return json_build_object('ok', false, 'motivo', 'dia_cerrado'); end if;
  if cerrado and mot = '' then return json_build_object('ok', false, 'motivo', 'falta_motivo'); end if;
  update stock_cargas set sucursal = p_sucursal, fecha = p_fecha, concepto = p_concepto, referencia = ref, cantidades = cant,
    observaciones = left(coalesce(p_obs, ''), 1000), modificado_en = now(), modificado_por = left(p_por, 120),
    historial = historial || jsonb_build_array(jsonb_build_object('en', now(), 'por', left(p_por, 120), 'motivo', mot,
      'accion', case when cerrado then 'corrección de un día cerrado' else 'corrección' end,
      'antes', jsonb_build_object('sucursal', c.sucursal, 'fecha', c.fecha, 'concepto', c.concepto, 'referencia', c.referencia, 'cantidades', c.cantidades, 'observaciones', c.observaciones)))
  where id = p_id;
  return json_build_object('ok', true, 'id', p_id);
end $$;
revoke all on function public.stock__guardar(text, text, date, text, text, jsonb, text, text, text, integer, boolean) from public, anon, authenticated;
revoke all on function public.stock_con_signo(jsonb, text) from public, anon;

-- Stock actual de una sucursal: suma de todos sus movimientos no anulados
create or replace function public.stock__saldo(p_sucursal text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(k, n) filter (where n <> 0), '{}'::jsonb) from (
    select e.key as k, sum((e.value #>> '{}')::int) as n
    from stock_cargas s, jsonb_each(s.cantidades) e
    where s.sucursal = p_sucursal and s.anulado_en is null group by e.key) x
$$;
revoke all on function public.stock__saldo(text) from public, anon, authenticated;
-- Gestión: stock actual de todas las sucursales (con permiso de ver)
create or replace function public.stock_saldos() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.puede_ver('{stock,tableros}'::text[]) then return json_build_object('ok', false, 'motivo', 'sin_permiso'); end if;
  return json_build_object('ok', true, 'saldos', (select coalesce(json_agg(json_build_object('sucursal', x.sucursal, 'cantidades', public.stock__saldo(x.sucursal),
      'ultima', x.ultima, 'movimientos', x.n) order by x.sucursal), '[]'::json)
    from (select sucursal, max(fecha) as ultima, count(*) as n from stock_cargas where anulado_en is null group by sucursal) x));
end $$;
revoke all on function public.stock_saldos() from public, anon;
grant execute on function public.stock_saldos() to authenticated;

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
-- Nombre "normalizado" para comparar el local de RR.HH. ("Sucursal KM 5", "Sucursal CALETA") con la lista de sucursales
create or replace function public.stock__norm(p text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(translate(lower(coalesce(p, '')), 'áéíóúüñ', 'aeiouun'), '^\s*(sucursal|suc\.?)\s*', ''), '[^a-z0-9]', '', 'g')
$$;
-- Sucursal del empleado por su local asignado (la primera que coincida con la lista), o ''
create or replace function public.stock__sucursal_local(p_legajo integer) returns text
language plpgsql stable security definer set search_path = public as $$
declare r text := '';
begin
  if to_regclass('public.locales') is null then return ''; end if;
  execute $q$
    select coalesce((select s.v from empleados e
        cross join lateral jsonb_array_elements_text(coalesce(to_jsonb(e.locales_asignados), '[]'::jsonb)) with ordinality a(id, n)
        join locales l on l.id::text = a.id
        cross join lateral jsonb_array_elements_text(public.stock_lista('sucursales')) s(v)
        where e.legajo = $1 and public.stock__norm(l.nombre) <> ''
          and (public.stock__norm(s.v) = public.stock__norm(l.nombre)
               or public.stock__norm(s.v) like public.stock__norm(l.nombre) || '%'
               or public.stock__norm(l.nombre) like public.stock__norm(s.v) || '%')
        order by a.n limit 1), '')$q$ into r using p_legajo;
  return r;
exception when undefined_column or undefined_table then return '';
end $$;
revoke all on function public.stock__sucursal_local(integer) from public, anon, authenticated;
-- Sucursal con la que carga: la elegida en 👥 Personal o, si no se le sacó, la de su local
create or replace function public.stock__sucursal(emp empleados) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(emp.stock_carga, false) and coalesce(emp.stock_sucursal, '') <> '' then return emp.stock_sucursal; end if;
  if coalesce(emp.stock_no_carga, false) then return ''; end if;
  return public.stock__sucursal_local(emp.legajo);
end $$;
revoke all on function public.stock__sucursal(empleados) from public, anon, authenticated;

create or replace function public.stock_mis_permisos(p_legajo integer, p_pin text)
returns json language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare emp empleados; suc text; hoy date := (public.stock_ahora())::date;
begin
  select * into emp from empleados where legajo = p_legajo;
  if not found then return json_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if emp.pin_hash is null or emp.pin_hash <> crypt(p_pin, emp.pin_hash) then return json_build_object('ok', false, 'motivo', 'pin_incorrecto'); end if;
  suc := public.stock__sucursal(emp);
  if suc = '' then return json_build_object('ok', true, 'carga', false); end if;
  return json_build_object('ok', true, 'carga', true, 'corrige', coalesce(emp.stock_corrige, false), 'sucursal', suc,
    'hoy', hoy, 'ayer_abierto', public.stock_dia_abierto(hoy - 1),
    'productos', public.stock_lista('productos'), 'movimientos', public.stock_lista('movimientos'),
    'stock', public.stock__saldo(suc),
    'cargas', (select coalesce(json_agg(json_build_object('id', s.id, 'fecha', s.fecha, 'concepto', s.concepto, 'referencia', s.referencia, 'cantidades', s.cantidades,
        'observaciones', s.observaciones, 'creado_por', s.creado_por, 'modificado', s.modificado_en is not null,
        'abierto', public.stock_dia_abierto(s.fecha)) order by s.fecha, s.creado_en), '[]'::json)
      from stock_cargas s where s.sucursal = suc and s.anulado_en is null and s.fecha >= hoy - 10));
end $$;

drop function if exists public.stock_guardar(integer, text, text, date, text, jsonb, text, text);
create or replace function public.stock_guardar(p_legajo integer, p_pin text, p_id text, p_fecha date, p_concepto text, p_referencia text, p_cantidades jsonb, p_obs text, p_motivo text)
returns json language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare emp empleados;
begin
  select * into emp from empleados where legajo = p_legajo;
  if not found or emp.pin_hash is null or emp.pin_hash <> crypt(p_pin, emp.pin_hash) then return json_build_object('ok', false, 'motivo', 'pin_incorrecto'); end if;
  if public.stock__sucursal(emp) = '' then return json_build_object('ok', false, 'motivo', 'sin_permiso'); end if;
  return public.stock__guardar(p_id, public.stock__sucursal(emp), p_fecha, p_concepto, p_referencia, p_cantidades, p_obs, p_motivo,
    'Legajo ' || emp.legajo || ' · ' || coalesce(emp.apellido, '') || ', ' || coalesce(emp.nombre, ''), emp.legajo, coalesce(emp.stock_corrige, false));
end $$;

create or replace function public.stock_anular(p_legajo integer, p_pin text, p_id text, p_motivo text)
returns json language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare emp empleados;
begin
  select * into emp from empleados where legajo = p_legajo;
  if not found or emp.pin_hash is null or emp.pin_hash <> crypt(p_pin, emp.pin_hash) then return json_build_object('ok', false, 'motivo', 'pin_incorrecto'); end if;
  if public.stock__sucursal(emp) = '' then return json_build_object('ok', false, 'motivo', 'sin_permiso'); end if;
  return public.stock__anular(p_id, p_motivo, 'Legajo ' || emp.legajo || ' · ' || coalesce(emp.apellido, '') || ', ' || coalesce(emp.nombre, ''),
    public.stock__sucursal(emp), coalesce(emp.stock_corrige, false));
end $$;
revoke all on function public.stock_mis_permisos(integer, text) from public;
revoke all on function public.stock_guardar(integer, text, text, date, text, text, jsonb, text, text) from public;
revoke all on function public.stock_anular(integer, text, text, text) from public;
grant execute on function public.stock_mis_permisos(integer, text) to anon, authenticated;
grant execute on function public.stock_guardar(integer, text, text, date, text, text, jsonb, text, text) to anon, authenticated;
grant execute on function public.stock_anular(integer, text, text, text) to anon, authenticated;

-- ---------- Gestión (permiso "Stock de sucursales" en Editar) ----------
drop function if exists public.stock_guardar_gestion(text, text, date, text, jsonb, text, text);
create or replace function public.stock_guardar_gestion(p_id text, p_sucursal text, p_fecha date, p_concepto text, p_referencia text, p_cantidades jsonb, p_obs text, p_motivo text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public.puede_editar('{stock}'::text[]) then return json_build_object('ok', false, 'motivo', 'sin_permiso'); end if;
  return public.stock__guardar(p_id, p_sucursal, p_fecha, p_concepto, p_referencia, p_cantidades, p_obs, p_motivo, coalesce(auth.jwt() ->> 'email', 'Gestión'), null, true);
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
    select e.legajo, e.apellido, e.nombre, e.sector, public.stock__sucursal(e) <> '' as stock_carga, public.stock__sucursal(e) as stock_sucursal,
           coalesce(e.stock_corrige, false) as stock_corrige,
           not (coalesce(e.stock_carga, false) and coalesce(e.stock_sucursal, '') <> '') and public.stock__sucursal(e) <> '' as por_local
    from empleados e where e.activo is not false) x));
end $$;
create or replace function public.stock_set_personal(p_legajo integer, p_carga boolean, p_sucursal text, p_corrige boolean)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public.puede_editar('{stock}'::text[]) then return json_build_object('ok', false, 'motivo', 'sin_permiso'); end if;
  if coalesce(p_carga, false) and not (public.stock_lista('sucursales') ? coalesce(p_sucursal, '')) then return json_build_object('ok', false, 'motivo', 'sucursal'); end if;
  update empleados set stock_carga = coalesce(p_carga, false), stock_sucursal = case when coalesce(p_carga, false) then coalesce(p_sucursal, '') else '' end,
    stock_corrige = coalesce(p_carga, false) and coalesce(p_corrige, false), stock_no_carga = not coalesce(p_carga, false)
  where legajo = p_legajo;
  if not found then return json_build_object('ok', false, 'motivo', 'no_existe'); end if;
  return json_build_object('ok', true);
end $$;
revoke all on function public.stock_guardar_gestion(text, text, date, text, text, jsonb, text, text) from public, anon;
revoke all on function public.stock_anular_gestion(text, text) from public, anon;
revoke all on function public.stock_personal() from public, anon;
revoke all on function public.stock_set_personal(integer, boolean, text, boolean) from public, anon;
grant execute on function public.stock_guardar_gestion(text, text, date, text, text, jsonb, text, text) to authenticated;
grant execute on function public.stock_anular_gestion(text, text) to authenticated;
grant execute on function public.stock_personal() to authenticated;
grant execute on function public.stock_set_personal(integer, boolean, text, boolean) to authenticated;
