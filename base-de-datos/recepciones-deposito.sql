-- =====================================================================
-- Recepciones: Depósito carga lo que llega y Compras da el visto final
-- =====================================================================
-- Correr una vez en el SQL Editor de Supabase (base Envios). Se puede correr
-- de nuevo sin problema. También está al final de schema.sql.
-- Necesita: seguimiento-compras.sql, permisos-por-usuario.sql.
--
--   * Permiso nuevo "Recepción de mercadería (Depósito)" (⚙ → Acceso).
--   * Lo que registra Depósito queda "por_confirmar": no cuenta como recibido
--     hasta que Compras le da el visto final.
--   * La base lo exige: quien no tiene Compras no puede confirmar, corregir,
--     anular ni dar una orden por completa. Quién cargó, quién confirmó y
--     cuándo lo pone la base (no la pantalla).
-- =====================================================================

-- Las que ya están cargadas las registró Compras: quedan confirmadas.
alter table recepciones add column if not exists estado      text not null default 'confirmada';  -- por_confirmar | confirmada
alter table recepciones add column if not exists cargado_por text not null default '';
alter table recepciones add column if not exists visto_por   text not null default '';
alter table recepciones add column if not exists visto_en    timestamptz;
alter table recepciones add column if not exists visto_nota  text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'recepciones_estado_ck') then
    alter table recepciones add constraint recepciones_estado_ck check (estado in ('por_confirmar', 'confirmada'));
  end if;
end $$;

create or replace function public.recepciones_firma() returns trigger
language plpgsql set search_path = public as $$
declare quien text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if quien = '' then return new; end if;  -- SQL Editor / servidor
  if tg_op = 'INSERT' then
    new.cargado_por := quien;
  else
    new.cargado_por := old.cargado_por;
  end if;
  if new.estado = 'por_confirmar' then
    new.visto_por := ''; new.visto_en := null; new.visto_nota := '';
  elsif tg_op = 'INSERT' or old.estado = 'por_confirmar' then
    new.visto_por := quien; new.visto_en := now();
  else
    new.visto_por := old.visto_por; new.visto_en := old.visto_en;
  end if;
  return new;
end $$;
drop trigger if exists recepciones_firma on recepciones;
create trigger recepciones_firma before insert or update on recepciones
  for each row execute function public.recepciones_firma();

drop policy if exists "seg: ver" on recepciones;
drop policy if exists "seg: crear" on recepciones;
create policy "seg: ver" on recepciones for select to authenticated
  using ((select public.puede_ver(array['solicitudes','recepciones','compras','pagos','tableros'])));
create policy "seg: crear" on recepciones for insert to authenticated
  with check ((select public.puede_editar(array['compras']))
    or ((select public.puede_editar(array['recepciones'])) and estado = 'por_confirmar' and not cierra and anulado_en is null));
-- ("seg: cambiar" sigue siendo solo de Compras)

-- Órdenes de compra SIN importes, para Depósito y los jefes de sector (que no
-- tienen permiso de Compras): qué se pidió, a quién y cuánto.
create or replace function public.ordenes_para_recepcion()
returns table (id text, numero integer, proveedor_id text, proveedor text, fecha text, descripcion text,
               estado text, items jsonb, entrega_prevista date, anulado_en timestamptz)
language sql stable security definer set search_path = public as $$
  select o.id::text, o.numero::integer, o.proveedor_id::text, coalesce(p.nombre, '')::text, o.fecha::text, o.descripcion::text, o.estado::text,
         coalesce((select jsonb_agg(x - 'precio' order by n) from jsonb_array_elements(o.items) with ordinality t(x, n)), '[]'::jsonb),
         o.entrega_prevista, o.anulado_en
  from ordenes_compra o left join proveedores p on p.id = o.proveedor_id
  where public.puede_ver(array['solicitudes','recepciones','compras'])
  order by o.numero desc;
$$;
revoke all on function public.ordenes_para_recepcion() from public, anon;
grant execute on function public.ordenes_para_recepcion() to authenticated;

-- Control
select estado, count(*) as recepciones from recepciones group by estado;
