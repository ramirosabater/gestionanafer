-- =====================================================================
-- Centros de costo: "Móviles (general)" y "Particular"
-- =====================================================================
-- Para facturas de flota que no son de un móvil con número. Los agrega en las
-- 4 ramas que se abren por móvil, arriba de los numerados:
--   Logística › Móviles · Logística › Impuestos ·
--   Mantenimiento › Flota › Insumos · Mantenimiento › Flota › Servicios
-- Correr en el SQL Editor de Supabase (base Envios). Se puede repetir.
-- =====================================================================
insert into centros_costo (id, codigo, descripcion, parent_id, requiere, orden, ref_fijo, activo)
select p.id || x.sufijo, '', x.nombre, p.id, '', 0, '', true
  from centros_costo p
 cross join (values ('_moviles_general', 'Móviles (general)'), ('_particular', 'Particular')) x(sufijo, nombre)
 where p.id in ('cc_logistica_moviles', 'cc_logistica_impuestos',
                'cc_mantenimiento_flota_insumos', 'cc_mantenimiento_flota_servicios')
on conflict (id) do nothing;

-- Control: tienen que salir 8 filas
select p.id as rama, c.descripcion, c.activo
  from centros_costo c join centros_costo p on p.id = c.parent_id
 where c.id like '%\_moviles\_general' or c.id like '%\_particular'
 order by 1, 2;
