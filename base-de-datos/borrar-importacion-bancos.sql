-- =====================================================================
-- Borrar lo cargado con "🏦 Importar bancos" (planilla BANCOS_dd-mm.xlsx)
-- =====================================================================
-- Para deshacer una prueba. Correr en el SQL Editor de Supabase (base Envios).
-- Todo va en un solo bloque. Se puede correr más de una vez.
--
-- BORRA solo lo que creó la importación de la planilla:
--   * movimientos con id "mov_bco_..." (transferencias, sucursales, echeqs)
--   * cheques con id "chq_bco_..." (los echeqs de la planilla)
-- NO toca nada cargado a mano, órdenes de pago, cuentas ni conceptos.
-- Si un echeq de la planilla ya se usó en una orden de pago, no se borra
-- (ni su movimiento) y aparece en el control del final.
--
-- Antes de borrar guarda una copia en el esquema "respaldo_bancos" (se pisa
-- en cada corrida). Cuando ya no haga falta:  drop schema respaldo_bancos cascade;
-- =====================================================================
create schema if not exists respaldo_bancos;
revoke all on schema respaldo_bancos from public, anon, authenticated;

do $bx$
begin
  drop table if exists respaldo_bancos.movimientos;
  drop table if exists respaldo_bancos.cheques;
  create table respaldo_bancos.movimientos as select * from public.movimientos where id like 'mov\_bco\_%';
  create table respaldo_bancos.cheques     as select * from public.cheques     where id like 'chq\_bco\_%';

  -- echeqs que ya se usaron en una orden de pago: quedan (con su movimiento)
  delete from movimientos m
   where m.id like 'mov\_bco\_%'
     and not exists (select 1 from cheques c
                      where c.id like 'chq\_bco\_%' and c.mov_ingreso_id = m.id
                        and (c.pago_id is not null or c.estado not in ('depositado', 'cartera', 'anulado')));
  delete from cheques c
   where c.id like 'chq\_bco\_%'
     and c.pago_id is null and c.estado in ('depositado', 'cartera', 'anulado');
end $bx$;

-- Control
select (select count(*) from respaldo_bancos.movimientos)                  as movimientos_borrados_o_revisar,
       (select count(*) from movimientos where id like 'mov\_bco\_%')       as movimientos_quedan,
       (select count(*) from respaldo_bancos.cheques)                      as echeqs_borrados_o_revisar,
       (select count(*) from cheques where id like 'chq\_bco\_%')           as echeqs_quedan;
-- Los que quedaron (usados en una orden de pago):
select id, titular, importe, estado, pago_id from cheques where id like 'chq\_bco\_%';
