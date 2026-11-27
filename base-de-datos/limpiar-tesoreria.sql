-- =====================================================================
-- Borrar los datos de Tesorería y la cartera de cheques (arrancar de cero)
-- =====================================================================
-- Correr en el SQL Editor de Supabase (base Envios). Todo va en un solo bloque.
--
-- BORRA: todos los movimientos de caja y banco (entradas, salidas,
-- movimientos entre cuentas, pagos de órdenes de pago) y todos los cheques.
-- NO toca: las cuentas (Santander, Credicoop, cajas...) ni su saldo inicial,
-- los conceptos de caja, las órdenes de pago ni las facturas.
-- Las órdenes de pago pagadas con cheques quedan sin los cheques asociados.
--
-- Antes de borrar guarda una copia en el esquema "respaldo_tesoreria_20261127"
-- (no se ve desde la app). Cuando ya no haga falta:
--   drop schema respaldo_tesoreria_20261127 cascade;
-- =====================================================================
create schema if not exists respaldo_tesoreria_20261127;
revoke all on schema respaldo_tesoreria_20261127 from public, anon, authenticated;

do $limp$
begin
  if to_regclass('respaldo_tesoreria_20261127.movimientos') is null then
    create table respaldo_tesoreria_20261127.movimientos as table public.movimientos;
  end if;
  if to_regclass('respaldo_tesoreria_20261127.cheques') is null then
    create table respaldo_tesoreria_20261127.cheques as table public.cheques;
  end if;
  if to_regclass('respaldo_tesoreria_20261127.ordenes_pago') is null then
    create table respaldo_tesoreria_20261127.ordenes_pago as table public.ordenes_pago;
  end if;

  delete from movimientos;
  delete from cheques;
  update ordenes_pago set cheque_ids = '[]'::jsonb where cheque_ids is not null and cheque_ids <> '[]'::jsonb;
end $limp$;

-- Control
select (select count(*) from respaldo_tesoreria_20261127.movimientos) as movimientos_en_respaldo,
       (select count(*) from movimientos) as movimientos_quedan,
       (select count(*) from respaldo_tesoreria_20261127.cheques) as cheques_en_respaldo,
       (select count(*) from cheques) as cheques_quedan;
