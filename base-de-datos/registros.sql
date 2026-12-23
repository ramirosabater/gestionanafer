-- =====================================================================
-- REGISTROS EDITABLES (SGC-Dirección y registros de Calidad)
-- ---------------------------------------------------------------------
-- Un mismo motor para las planillas del SGC: cada registro tiene su
-- definición (título, código, revisión, columnas y listas) en
-- registros_def, que se edita desde la pantalla (⚙ Columnas), y sus filas
-- en registros_filas (los datos van en un jsonb por columna).
--   SGC-Dirección (permiso sgc), adecuado a ISO 9001:2026:
--     RG-0001 Contexto y FODA (4.1) · RG-0002 Partes interesadas (4.2)
--     RG-0003 Riesgos (6.1) · RG-0004 Oportunidades (6.1)
--     RG-0005 Requisitos legales (4.2 / 8.2.2) · RG-1401 Gestión de cambios (6.3)
--   Calidad: RG-0803 Reclamos a proveedores (permiso recprov) y
--            RO-0203 Seguimiento de análisis (permiso analisis).
-- Nada se borra: las filas se anulan con motivo. Cada cambio guarda lo que
-- había antes (historial). Las listas con nombres de personas NO van acá
-- (el repo es público): las carga la importación, que va aparte.
-- Se puede volver a correr: no pisa las definiciones ya editadas.
-- =====================================================================

create table if not exists public.registros_def (
  id text primary key,
  grupo text not null,                     -- 'sgc' | 'calidad'
  titulo text not null,
  codigo text not null default '',
  revision text not null default '',
  norma text not null default '',          -- cláusula ISO 9001:2026 que cubre
  descripcion text not null default '',
  permiso text not null,                   -- pestaña de permisos que lo controla
  orden integer not null default 0,
  columnas jsonb not null default '[]'::jsonb,
  opciones jsonb not null default '{}'::jsonb,   -- {resumen:[k], matriz:{p,i}, filtro_fecha:k, orden:k}
  actualizado timestamptz not null default now(),
  actualizado_por text
);

create table if not exists public.registros_filas (
  id text primary key,
  registro text not null references public.registros_def(id),
  datos jsonb not null default '{}'::jsonb,
  creado_en timestamptz not null default now(),
  creado_por text,
  actualizado_en timestamptz,
  actualizado_por text,
  historial jsonb not null default '[]'::jsonb,
  anulado_en timestamptz,
  anulado_por text,
  motivo_anulacion text
);
create index if not exists registros_filas_reg_idx on public.registros_filas (registro, creado_en);

-- Permiso de cada registro (para las políticas)
create or replace function public.registro_permiso(p_registro text) returns text[]
language sql stable security definer set search_path = public as $$
  select array[coalesce((select permiso from registros_def where id = p_registro), '-'), 'tableros']
$$;
create or replace function public.registro_permiso_editar(p_registro text) returns text[]
language sql stable security definer set search_path = public as $$
  select array[coalesce((select permiso from registros_def where id = p_registro), '-')]
$$;
revoke all on function public.registro_permiso(text) from public, anon;
revoke all on function public.registro_permiso_editar(text) from public, anon;
grant execute on function public.registro_permiso(text) to authenticated;
grant execute on function public.registro_permiso_editar(text) to authenticated;

-- Historial: antes de cada cambio de datos se guarda lo que había, quién y cuándo
create or replace function public.registros_filas_hist() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.datos is distinct from old.datos then
    new.historial := coalesce(old.historial, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'en', now(), 'por', coalesce(auth.jwt() ->> 'email', new.actualizado_por, ''), 'antes', old.datos));
    new.actualizado_en := now();
    new.actualizado_por := coalesce(auth.jwt() ->> 'email', new.actualizado_por);
  end if;
  return new;
end $$;
drop trigger if exists registros_filas_hist on public.registros_filas;
create trigger registros_filas_hist before update on public.registros_filas for each row execute function public.registros_filas_hist();

alter table public.registros_def enable row level security;
alter table public.registros_filas enable row level security;
drop policy if exists "seg: ver" on public.registros_def;
drop policy if exists "seg: cambiar" on public.registros_def;
create policy "seg: ver" on public.registros_def for select to authenticated using ((select public.puede_ver(array[permiso, 'tableros'])));
create policy "seg: cambiar" on public.registros_def for update to authenticated using ((select public.puede_editar(array[permiso]))) with check ((select public.puede_editar(array[permiso])));
drop policy if exists "seg: ver" on public.registros_filas;
drop policy if exists "seg: crear" on public.registros_filas;
drop policy if exists "seg: cambiar" on public.registros_filas;
create policy "seg: ver" on public.registros_filas for select to authenticated using ((select public.puede_ver(public.registro_permiso(registro))));
create policy "seg: crear" on public.registros_filas for insert to authenticated with check ((select public.puede_editar(public.registro_permiso_editar(registro))));
create policy "seg: cambiar" on public.registros_filas for update to authenticated using ((select public.puede_editar(public.registro_permiso_editar(registro)))) with check ((select public.puede_editar(public.registro_permiso_editar(registro))));
revoke all on public.registros_def, public.registros_filas from anon;
grant select, update on public.registros_def to authenticated;
grant select, insert, update on public.registros_filas to authenticated;
grant all on public.registros_def, public.registros_filas to service_role;

-- ---------------------------------------------------------------------
-- Definiciones iniciales (de SGC_DIRECCION.xlsx y la tabla de controles de
-- calidad). Columnas: k (clave), t (título), tipo texto|largo|fecha|numero|
-- lista|id|calc, op (opciones de la lista), libre (la lista admite otros
-- valores), tabla (se ve en el listado), oblig, colores {valor: color},
-- formato (tipo id: {AAAA} año, {AA} año corto, {N}/{NN}/{NNN} número),
-- calc {op: mult|nivel|dias, de: [...] | k, escala: [[desde, hasta, texto, color]]}.
-- ---------------------------------------------------------------------
insert into public.registros_def (id, grupo, titulo, codigo, revision, norma, descripcion, permiso, orden, columnas, opciones) values
('sgc_foda', 'sgc', 'Contexto y FODA', 'RG-0001', '04', '4.1 Comprensión de la organización y su contexto',
 'Cuestiones internas y externas (incluido el cambio climático) que afectan al SGC, clasificadas en FODA, con su acción y su vínculo con riesgos u oportunidades.', 'sgc', 1,
 '[{"k":"id","t":"ID","tipo":"id","formato":"CTX-{AAAA}-{N}","tabla":true},
   {"k":"fecha","t":"Período / fecha de revisión","tipo":"fecha"},
   {"k":"origen","t":"Dimensión / origen","tipo":"lista","op":["Interno","Externo"]},
   {"k":"foda","t":"Tipo FODA","tipo":"lista","op":["Fortaleza","Oportunidad","Debilidad","Amenaza"],"tabla":true,"oblig":true,"colores":{"Fortaleza":"#15803d","Oportunidad":"#0369a1","Debilidad":"#b45309","Amenaza":"#b91c1c"}},
   {"k":"categoria","t":"Categoría estratégica","tipo":"lista","libre":true,"tabla":true,"op":["Operativo / Producción","Comercial y Mercado","Regulatorio / IVESS","Tecnológico / Digitalización","Recursos Humanos y Cultura de Calidad","Económico-Financiero","Cambio Climático y Ambiental"]},
   {"k":"proceso","t":"Proceso asociado","tipo":"lista","libre":true,"op":["Gestión Estratégica","Recepción y Almacenamiento","Soplado","Elaboración / Tratamiento Agua","Ventas (Familia/Negocio/Empresa)","Depósitos y Logística","RRHH","Compras / Proveedores","Todos los Procesos"]},
   {"k":"descripcion","t":"Descripción de la cuestión","tipo":"largo","tabla":true,"oblig":true},
   {"k":"impacto","t":"Nivel de impacto","tipo":"lista","op":["Alto","Medio","Bajo"],"tabla":true,"colores":{"Alto":"#b91c1c","Medio":"#b45309","Bajo":"#15803d"}},
   {"k":"accion","t":"Acción / plan estratégico asociado","tipo":"largo"},
   {"k":"responsable","t":"Responsable del seguimiento","tipo":"lista","libre":true,"tabla":true,"op":[]},
   {"k":"vinculo","t":"Vínculo SGC (riesgo / oportunidad)","tipo":"texto"},
   {"k":"estado","t":"Estado","tipo":"lista","op":["Vigente","Modificado","Obsoleto"],"tabla":true,"colores":{"Vigente":"#15803d","Modificado":"#b45309","Obsoleto":"#64748b"}}]',
 '{"resumen":["foda","impacto"],"orden":"id"}'),

('sgc_pi', 'sgc', 'Partes interesadas', 'RG-0002', '04', '4.2 Necesidades y expectativas de las partes interesadas',
 'Partes interesadas pertinentes, sus requisitos para el SGC y los relacionados con el cambio climático.', 'sgc', 2,
 '[{"k":"id","t":"ID","tipo":"id","formato":"P{N}","tabla":true},
   {"k":"parte","t":"Parte interesada","tipo":"texto","tabla":true,"oblig":true},
   {"k":"vinculo","t":"Vínculo","tipo":"lista","op":["Interna","Externa"],"tabla":true},
   {"k":"necesidades","t":"Necesidades y expectativas pertinentes","tipo":"largo","tabla":true},
   {"k":"es_requisito","t":"¿Es requisito del SGC?","tipo":"lista","op":["Sí","No"]},
   {"k":"requisitos","t":"Requisitos pertinentes para el SGC","tipo":"largo"},
   {"k":"clima","t":"Impacto del cambio climático","tipo":"lista","op":["Sí - Impacto Directo","Sí - Impacto Indirecto","No Aplica"],"tabla":true},
   {"k":"clima_accion","t":"Requisito / acción por cambio climático","tipo":"largo"},
   {"k":"seguimiento","t":"Método de seguimiento / comunicación","tipo":"texto"},
   {"k":"riesgos","t":"Vínculo riesgos / oportunidades","tipo":"texto"}]',
 '{"resumen":["vinculo","clima"],"orden":"id"}'),

('sgc_riesgos', 'sgc', 'Riesgos', 'RG-0003', '04', '6.1 Acciones para abordar riesgos',
 'Riesgos del SGC con su evaluación inicial (P × I), tratamiento, plan de acción, verificación de eficacia y riesgo residual. Escala 1 a 5; NR: Bajo 1-6, Medio 8-12, Alto 15-25.', 'sgc', 3,
 '[{"k":"id","t":"ID","tipo":"id","formato":"RSG-{AAAA}-{NN}","tabla":true},
   {"k":"origen","t":"Origen","tipo":"lista","libre":true,"op":["Contexto / FODA","Partes Interesadas (Clientes)","Normas IVESS / Inocuidad","Requisitos Legales / Regulatorios","Contexto Interno / Dirección","Gestión de Cambios"]},
   {"k":"proceso","t":"Proceso / sede","tipo":"lista","libre":true,"op":["Gestión Estratégica","Recepción y Almacenamiento","Soplado","Elaboración / Tratamiento Agua","Ventas (Familia/Negocio/Empresa)","Depósitos y Logística","RRHH","Compras / Proveedores","Todos los Procesos"]},
   {"k":"descripcion","t":"Descripción del riesgo (evento + consecuencia)","tipo":"largo","tabla":true,"oblig":true},
   {"k":"categoria","t":"Categoría","tipo":"lista","libre":true,"tabla":true,"op":["Calidad e Inocuidad Producto","Operativo / Continuidad","Abastecimiento / Proveedores","Legal / Normativo IVESS","Climático / Ambiental","Tecnológico / Ciberseguridad","RRHH / Cultura de Calidad","Comercial / Clientes","Estratégico / Gestión"]},
   {"k":"p1","t":"P inicial (1-5)","tipo":"lista","op":["1","2","3","4","5"]},
   {"k":"i1","t":"I inicial (1-5)","tipo":"lista","op":["1","2","3","4","5"]},
   {"k":"nr1","t":"NR inicial","tipo":"calc","calc":{"op":"mult","de":["p1","i1"]},"tabla":true},
   {"k":"nivel1","t":"Nivel inicial","tipo":"calc","calc":{"op":"nivel","de":"nr1","escala":[[1,6,"BAJO","#15803d"],[7,12,"MEDIO","#b45309"],[13,25,"ALTO","#b91c1c"]]},"tabla":true},
   {"k":"controles","t":"Controles existentes","tipo":"largo"},
   {"k":"tratamiento","t":"Tratamiento","tipo":"lista","op":["Mitigar / Reducir","Evitar / Eliminar","Transferir / Compartir","Asumir / Aceptar","Mitigar / Asumir"]},
   {"k":"plan","t":"Plan de acción (medidas preventivas)","tipo":"largo"},
   {"k":"responsable","t":"Responsable","tipo":"lista","libre":true,"tabla":true,"op":[]},
   {"k":"fecha_compromiso","t":"Fecha compromiso","tipo":"texto"},
   {"k":"estado","t":"Estado de la acción","tipo":"lista","op":["Pendiente","En Ejecución","En Evaluación","Completado"],"tabla":true,"colores":{"Pendiente":"#b91c1c","En Ejecución":"#b45309","En Evaluación":"#0369a1","Completado":"#15803d"}},
   {"k":"fecha_verif","t":"Fecha de verificación de eficacia","tipo":"texto"},
   {"k":"eficacia","t":"Evaluación de eficacia / evidencia","tipo":"largo"},
   {"k":"p2","t":"P residual (1-5)","tipo":"lista","op":["1","2","3","4","5"]},
   {"k":"i2","t":"I residual (1-5)","tipo":"lista","op":["1","2","3","4","5"]},
   {"k":"nr2","t":"NR residual","tipo":"calc","calc":{"op":"mult","de":["p2","i2"]},"tabla":true},
   {"k":"aceptabilidad","t":"Aceptabilidad residual","tipo":"calc","calc":{"op":"nivel","de":"nr2","escala":[[1,6,"ACEPTABLE","#15803d"],[7,12,"TOLERABLE","#b45309"],[13,25,"NO ACEPTABLE","#b91c1c"]]},"tabla":true}]',
 '{"resumen":["nivel1","aceptabilidad","estado"],"matriz":{"p":"p1","i":"i1","titulo":"Riesgo inicial"},"matriz2":{"p":"p2","i":"i2","titulo":"Riesgo residual"},"orden":"id"}'),

('sgc_oportunidades', 'sgc', 'Oportunidades', 'RG-0004', '01', '6.1 Acciones para abordar oportunidades',
 'Oportunidades de mejora con su factibilidad y beneficio (1 a 3), prioridad, decisión de la Dirección y verificación de eficacia.', 'sgc', 4,
 '[{"k":"id","t":"ID","tipo":"id","formato":"OPT-{AAAA}-{NN}","tabla":true},
   {"k":"origen","t":"Origen","tipo":"lista","libre":true,"op":["Innovación Tecnológica / Digital","Normativa / Estándares Técnicos","Gestión de Talento / Programas Públicos","Alianzas Externas / Capacitación","Desarrollo Operativo / Polivalencia","Estrategia Financiera / Comercial"]},
   {"k":"proceso","t":"Proceso beneficiado","tipo":"lista","libre":true,"op":["Gestión Estratégica","Recepción y Almacenamiento","Soplado","Elaboración / Tratamiento Agua","Ventas (Familia/Negocio/Empresa)","Depósitos y Logística","RRHH","Compras / Proveedores","Todos los Procesos"]},
   {"k":"descripcion","t":"Descripción de la oportunidad","tipo":"largo","tabla":true,"oblig":true},
   {"k":"factibilidad","t":"Factibilidad (1-3)","tipo":"lista","op":["1","2","3"]},
   {"k":"beneficio","t":"Beneficio (1-3)","tipo":"lista","op":["1","2","3"]},
   {"k":"indice","t":"Índice de prioridad","tipo":"calc","calc":{"op":"mult","de":["factibilidad","beneficio"]},"tabla":true},
   {"k":"prioridad","t":"Priorización","tipo":"calc","calc":{"op":"nivel","de":"indice","escala":[[1,4,"BAJA / POSTERGADA","#64748b"],[5,6,"MEDIA / ALTA","#b45309"],[7,9,"PRIORITARIA","#15803d"]]},"tabla":true},
   {"k":"decision","t":"Decisión de la Dirección","tipo":"lista","op":["Aprobada para Implementar","En Evaluación / Análisis","Postergada","Desestimada"],"tabla":true},
   {"k":"plan","t":"Plan de implementación y recursos","tipo":"largo"},
   {"k":"responsable","t":"Responsable","tipo":"lista","libre":true,"tabla":true,"op":[]},
   {"k":"fecha_limite","t":"Fecha límite","tipo":"texto"},
   {"k":"requiere_cambio","t":"¿Requiere RG-1401 (gestión de cambios)?","tipo":"texto"},
   {"k":"estado","t":"Estado y verificación de eficacia","tipo":"largo","tabla":true}]',
 '{"resumen":["prioridad","decision"],"orden":"id"}'),

('sgc_legal', 'sgc', 'Requisitos legales', 'RG-0005', '0', '4.2 / 8.2.2 Requisitos legales, reglamentarios y otros',
 'Normas aplicables a Anafer, qué exigen, quién responde, la evidencia de cumplimiento y su vencimiento.', 'sgc', 5,
 '[{"k":"id","t":"ID","tipo":"id","formato":"LEG-{NNN}","tabla":true},
   {"k":"area","t":"Área","tipo":"lista","libre":true,"tabla":true,"op":["CALIDAD","AMBIENTE","SEGURIDAD E HIGIENE","RRHH","COMERCIAL","IMPOSITIVO"]},
   {"k":"tipo_norma","t":"Tipo de norma","tipo":"lista","libre":true,"op":["Ley / Decreto Nacional","Código Alimentario Argentino (CAA)","Resolución ANMAT / SICA Chubut","Normativa Provincial / Municipal","Seguridad e Higiene (SRT)","Ambiental","Laboral","Norma Técnica IVESS (Otros Requisitos)"]},
   {"k":"norma","t":"Identificación y título de la norma","tipo":"largo","tabla":true,"oblig":true},
   {"k":"organismo","t":"Organismo emisor","tipo":"texto"},
   {"k":"vigencia","t":"Fecha de vigencia","tipo":"fecha"},
   {"k":"requisito","t":"Artículo / requisito aplicable a Anafer","tipo":"largo"},
   {"k":"procesos","t":"Procesos aplicables","tipo":"texto"},
   {"k":"responsable","t":"Responsable","tipo":"lista","libre":true,"tabla":true,"op":[]},
   {"k":"evidencia","t":"Evidencia de cumplimiento / registro","tipo":"largo"},
   {"k":"vence","t":"Vencimiento (fecha o periodicidad)","tipo":"texto"},
   {"k":"dias","t":"Días para vencer","tipo":"calc","calc":{"op":"dias","de":"vence","aviso":30},"tabla":true},
   {"k":"estado","t":"Estado de cumplimiento","tipo":"lista","op":["Cumple","En Adecuación (Plan en curso)","No Cumple","No Aplica (Informativa)"],"tabla":true,"colores":{"Cumple":"#15803d","En Adecuación (Plan en curso)":"#b45309","No Cumple":"#b91c1c","No Aplica (Informativa)":"#64748b"}},
   {"k":"ultima_eval","t":"Última evaluación","tipo":"fecha"}]',
 '{"resumen":["area","estado"],"orden":"id"}'),

('sgc_cambios', 'sgc', 'Gestión de cambios', 'RG-1401', '2', '6.3 Planificación de los cambios',
 'Cambios del SGC, de productos, procesos, proveedores o personal: motivo, impacto, riesgos y oportunidades, plan, aprobación y verificación de eficacia.', 'sgc', 6,
 '[{"k":"id","t":"Nº de cambio","tipo":"id","formato":"{N}-{AA}","tabla":true},
   {"k":"fecha","t":"Fecha de solicitud","tipo":"fecha","tabla":true},
   {"k":"origen","t":"Origen del cambio","tipo":"lista","libre":true,"op":["Interno - Mejora continua","Interno - RRHH","Interno - Desvío / No conformidad","Externo - IVESS","Externo - Proveedor","Externo - Autoridad sanitaria","Externo - Requisito legal","Externo - Climático / Contingencia"]},
   {"k":"tipo","t":"Tipo de cambio","tipo":"lista","op":["PRODUCTO / PROCESO","PROVEEDOR","SGC","RRHH","LEGAL","SUCURSAL"],"tabla":true},
   {"k":"descripcion","t":"Descripción del cambio","tipo":"largo","tabla":true,"oblig":true},
   {"k":"motivo","t":"Motivo / justificación","tipo":"largo"},
   {"k":"consecuencias","t":"Consecuencias / impacto en el SGC","tipo":"largo"},
   {"k":"notificar","t":"¿Notificar a certificadora / autoridad sanitaria / IVESS?","tipo":"lista","op":["Sí - Certif. / IVESS","Sí - IVESS","Sí - Certificador","No","No (Rechazado)"]},
   {"k":"nivel","t":"Nivel de riesgo del cambio","tipo":"lista","op":["Bajo","Medio","Alto"],"tabla":true,"colores":{"Bajo":"#15803d","Medio":"#b45309","Alto":"#b91c1c"}},
   {"k":"riesgos","t":"Riesgos","tipo":"largo"},
   {"k":"oportunidades","t":"Oportunidades","tipo":"largo"},
   {"k":"recursos","t":"Recursos asignados","tipo":"largo"},
   {"k":"plan","t":"Planificación de acciones","tipo":"largo"},
   {"k":"responsable","t":"Responsable de la ejecución","tipo":"lista","libre":true,"op":[]},
   {"k":"plazo","t":"Plazo límite","tipo":"texto"},
   {"k":"decision","t":"Decisión de aprobación","tipo":"lista","op":["Aprobado","Rechazado","En Evaluación"]},
   {"k":"criterio","t":"Criterio de eficacia definido","tipo":"largo"},
   {"k":"cierre","t":"Fecha real de cierre","tipo":"texto"},
   {"k":"verificacion","t":"Resultado y evidencia de la verificación","tipo":"largo"},
   {"k":"estado","t":"Estado final / cierre","tipo":"lista","op":["En Implementación","Pendiente Verificación","Cerrado / Eficaz","Cerrado / Rechazado"],"tabla":true,"colores":{"En Implementación":"#b45309","Pendiente Verificación":"#0369a1","Cerrado / Eficaz":"#15803d","Cerrado / Rechazado":"#64748b"}},
   {"k":"evaluador","t":"Responsable de la evaluación","tipo":"lista","libre":true,"op":[]}]',
 '{"resumen":["tipo","estado"],"orden":"fecha"}'),

('cal_recprov', 'calidad', 'Reclamos a proveedores', 'RG-0803', '0', '8.4 Control de los procesos, productos y servicios suministrados externamente',
 'Reclamos a proveedores de insumos, materias primas y servicios: hallazgo, causa que da el proveedor, acciones y cierre.', 'recprov', 1,
 '[{"k":"id","t":"ID reclamo","tipo":"id","formato":"{NN}-{AA}","tabla":true},
   {"k":"fecha","t":"Fecha","tipo":"fecha","tabla":true,"oblig":true},
   {"k":"tipo","t":"Tipo","tipo":"lista","libre":true,"tabla":true,"op":["PREFORMAS","ETIQUETAS","TAPAS","BIDONES","BOBINAS","PRODUCTO QUIMICO","SIFON","SERVICIO MIP","OTROS"]},
   {"k":"insumo","t":"Insumo / MP / servicio","tipo":"texto","tabla":true},
   {"k":"proveedor","t":"Proveedor","tipo":"lista","libre":true,"tabla":true,"op":[]},
   {"k":"hallazgo","t":"Hallazgo","tipo":"largo","tabla":true,"oblig":true},
   {"k":"causa","t":"Causa del hallazgo (dada por el proveedor)","tipo":"largo"},
   {"k":"acciones","t":"Acciones (internas y del proveedor)","tipo":"largo"},
   {"k":"responsable","t":"Responsable","tipo":"lista","libre":true,"op":[]},
   {"k":"estado","t":"Estado","tipo":"lista","op":["En gestión","Cerrado"],"tabla":true,"colores":{"En gestión":"#b45309","Cerrado":"#15803d"}},
   {"k":"observaciones","t":"Observaciones","tipo":"largo"}]',
 '{"resumen":["estado","tipo"],"filtro_fecha":"fecha","orden":"fecha"}'),

('cal_analisis', 'calidad', 'Seguimiento de análisis', 'RO-0203', '3', '8.6 Liberación de los productos y servicios · 9.1 Seguimiento y medición',
 'Análisis externos (bacteriológicos, fisicoquímicos, sodio, efluentes): envío, laboratorio, certificado, resultados e informe.', 'analisis', 2,
 '[{"k":"fecha_envio","t":"Fecha de envío","tipo":"fecha","tabla":true,"oblig":true},
   {"k":"tipo","t":"Tipo de análisis","tipo":"lista","libre":true,"tabla":true,"op":["BACTERIOLOGICO","FISICOQUIMICO","SODIO","EFLUENTE"]},
   {"k":"punto","t":"Punto de muestreo","tipo":"lista","libre":true,"tabla":true,"op":["BX8 AZUL","BX12 AZUL","BX20 AZUL","BX8 VERDE","BX12 VERDE","BX20 VERDE","SODA RETORNABLE 1.5L","SODA DESCARTABLE","SALA DE ENVASADO","SALIDA DE FILTROS","SALIDA DE DIOXON","AGUA DE RED","TANQUE","AGUA DE OSMOSIS","SOPLADORA- TANQUE","SOPLADORA- AGUA DE RED","EFLUENTE CAMARA EXTERNA","EFLUENTE PATIO INTERNO","OTRO"]},
   {"k":"laboratorio","t":"Laboratorio","tipo":"lista","libre":true,"tabla":true,"op":["BROMATOLOGIA","IVESS","EPSILON"]},
   {"k":"certificado","t":"Nº de certificado","tipo":"texto","tabla":true},
   {"k":"resultado","t":"Resultado","tipo":"lista","op":["CUMPLE","NO CUMPLE","SIN DATOS"],"tabla":true,"colores":{"CUMPLE":"#15803d","NO CUMPLE":"#b91c1c","SIN DATOS":"#64748b"}},
   {"k":"sodio","t":"Sodio (mg/L)","tipo":"texto"},
   {"k":"aerobias","t":"Bacterias aerobias (UFC/mL)","tipo":"texto"},
   {"k":"coliformes","t":"Coliformes totales (/100 mL)","tipo":"texto"},
   {"k":"ecoli","t":"Escherichia coli (/100 mL)","tipo":"texto"},
   {"k":"pseudomonas","t":"Pseudomonas aeruginosa (NMP/100 mL)","tipo":"texto"},
   {"k":"fecha_informe","t":"Fecha del informe","tipo":"fecha","tabla":true},
   {"k":"observaciones","t":"Observaciones","tipo":"largo"},
   {"k":"encargado","t":"Encargado","tipo":"lista","libre":true,"op":[]}]',
 '{"resumen":["resultado","tipo","laboratorio"],"filtro_fecha":"fecha_envio","orden":"fecha_envio","pendiente":{"k":"fecha_informe","texto":"Sin informe"}}')
on conflict (id) do nothing;

-- Muestreo diario (pedido de Calidad, 23/12/2026): si el límite del Dioxon quedó guardado en ⚙, pasa a 0,08
do $$ begin
  if to_regclass('public.calidad_listas') is not null then
    update public.calidad_listas set valores = (
      select jsonb_agg(case when e ->> 'clave' = 'clo2_dioxon' then e || '{"min": 0.08, "ref": "0,08 – 0,30 ppm"}'::jsonb else e end)
      from jsonb_array_elements(valores) e)
    where id = 'muestreo_parametros' and jsonb_typeof(valores) = 'array' and jsonb_array_length(valores) > 0
      and exists (select 1 from jsonb_array_elements(valores) e where e ->> 'clave' = 'clo2_dioxon' and (e ->> 'min') is not null and (e ->> 'min')::numeric <> 0.08);
  end if;
end $$;
