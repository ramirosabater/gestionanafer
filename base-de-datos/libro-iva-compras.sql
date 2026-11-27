-- =====================================================================
-- Libro IVA Digital — Compras (datos de la factura para generar los TXT)
-- =====================================================================
-- Correr en el SQL Editor de Supabase (base Envios). Se puede correr más
-- de una vez.
-- Agrega a facturas lo que piden los archivos LIBRO_IVA_DIGITAL_COMPRAS_CBTE
-- y _ALICUOTAS (RG 4597):
--   comp_tipo   código ARCA del comprobante (001 Factura A, 006 B, 011 C, 003 NC A...)
--               vacío = automático (letra del número o condición de IVA del proveedor)
--   periodo_iva período del libro en el que se informa ('2026-10'); vacío = mes de la fecha
--   alicuotas   [{alic:'0005', neto, iva}] cuando hay más de una alícuota; vacío = una sola
--   alic        alícuota de la factura cuando es una sola ('0005' 21%, '0004' 10,5%, '0006' 27%...)
--   exento, perc_iva, perc_iibb, perc_nac, perc_mun, imp_int
-- =====================================================================
alter table facturas add column if not exists comp_tipo text;
alter table facturas add column if not exists periodo_iva text;
alter table facturas add column if not exists alic text;
alter table facturas add column if not exists alicuotas jsonb;
alter table facturas add column if not exists exento numeric;
alter table facturas add column if not exists perc_iva numeric;
alter table facturas add column if not exists perc_iibb numeric;
alter table facturas add column if not exists perc_nac numeric;
alter table facturas add column if not exists perc_mun numeric;
alter table facturas add column if not exists imp_int numeric;
create index if not exists facturas_periodo_iva_idx on facturas(periodo_iva);
