-- =====================================================================
-- Comercial · Oficina de Atención al Cliente (diciembre 2026)
-- ---------------------------------------------------------------------
-- Datos mensuales del tablero de control de la oficina comercial que NO
-- salen de la facturación:
--   * pedido_serv_tec: pedidos de servicio técnico de dispenser F/C.
--   * ll_*: llamadas del sistema (DP, RS, BP, NPR y pedidos por llamada,
--     redes, email y WhatsApp).
--   * dfc_*: Dispenser FC según la planilla (solo para los meses que se
--     importaron de la planilla). El tablero usa la facturación (productos
--     32, 36/63 y 37) cuando ese mes tiene facturación cargada; si no, usa
--     estos valores.
-- Se carga desde el Tablero comercial → "Atención al cliente" → ✎ Cargar mes.
-- Ver: perfiles con Comercial o Dashboards. Cargar: perfiles que editan Comercial.
-- Se puede correr más de una vez.
-- =====================================================================
create table if not exists public.comercial_atencion_mes (
  periodo date primary key check (extract(day from periodo) = 1),
  pedido_serv_tec int check (pedido_serv_tec >= 0),
  ll_dp int check (ll_dp >= 0),
  ll_rs int check (ll_rs >= 0),
  ll_bp int check (ll_bp >= 0),
  ll_npr int check (ll_npr >= 0),
  ll_pp_llamada int check (ll_pp_llamada >= 0),
  ll_pp_redes int check (ll_pp_redes >= 0),
  ll_pp_email int check (ll_pp_email >= 0),
  ll_pp_wpp int check (ll_pp_wpp >= 0),
  dfc_venta int,
  dfc_repuestos int,
  dfc_servicios int,
  dfc_total numeric,
  actualizado timestamptz not null default now(),
  actualizado_por text default (auth.jwt() ->> 'email')
);

create or replace function public.comercial_atencion_mes_tocar() returns trigger
language plpgsql set search_path = public as $$
begin
  new.actualizado := now();
  new.actualizado_por := coalesce(auth.jwt() ->> 'email', new.actualizado_por);
  return new;
end $$;
drop trigger if exists comercial_atencion_mes_tocar on public.comercial_atencion_mes;
create trigger comercial_atencion_mes_tocar before update on public.comercial_atencion_mes
  for each row execute function public.comercial_atencion_mes_tocar();

alter table public.comercial_atencion_mes enable row level security;
drop policy if exists "seg: ver" on public.comercial_atencion_mes;
drop policy if exists "seg: crear" on public.comercial_atencion_mes;
drop policy if exists "seg: cambiar" on public.comercial_atencion_mes;
drop policy if exists "seg: borrar" on public.comercial_atencion_mes;
create policy "seg: ver" on public.comercial_atencion_mes for select to authenticated
  using ((select public.puede_ver('{comercial,tableros}'::text[])));
create policy "seg: crear" on public.comercial_atencion_mes for insert to authenticated
  with check ((select public.puede_editar('{comercial}'::text[])));
create policy "seg: cambiar" on public.comercial_atencion_mes for update to authenticated
  using ((select public.puede_editar('{comercial}'::text[])))
  with check ((select public.puede_editar('{comercial}'::text[])));
create policy "seg: borrar" on public.comercial_atencion_mes for delete to authenticated
  using ((select public.puede_editar('{comercial}'::text[])));
revoke all on public.comercial_atencion_mes from anon;
grant select, insert, update, delete on public.comercial_atencion_mes to authenticated;
grant all on public.comercial_atencion_mes to service_role;
