/* =====================================================================
   Calidad — Muestreo diario (RO-0206, revisión 5)
   ---------------------------------------------------------------------
   Catálogo de lo que se mide en cada muestreo: grupos, parámetros,
   unidades, valores de referencia y la regla de "fuera de rango".
   Lo usan Gestión (calidad-muestreo.js) y el fichaje (rrhh, que lo importa
   en el build), así hay una sola fuente.

   Tipos de parámetro:
     num    → se anota el valor medido; fuera de rango si queda < min o > max
              (los límites son inclusive). Un valor 'ok' viene de la planilla
              vieja, donde a veces se escribía la referencia en vez del número.
     check  → Conforme ('ok') / No conforme ('no'). Es lo que la planilla
              registraba con el texto de la referencia ("< 5 ppm", "sin fugas"…).
   Vacío / null = no se midió (la "s/d" de la planilla).

   Los límites y la referencia se pueden cambiar en Gestión → ⚙ → Calidad
   (calidad_listas id 'muestreo_parametros' = [{clave, min, max, ref, activo}]).
   Lo fuera de referencia se marca en AMARILLO (pedido de Calidad); el rojo
   queda solo para un número mal escrito.
   ===================================================================== */
(function (raiz) {
  'use strict';
  var GRUPOS = [
    { id: 'red', label: 'Alimentación (agua de red)', frecuencia: 'Semanal' },
    { id: 'tanque', label: 'Tanque de almacenamiento', frecuencia: 'Diaria' },
    { id: 'filtro', label: 'Filtro de carbón activado', frecuencia: 'Diaria' },
    { id: 'tratada', label: 'Agua tratada', frecuencia: 'En cada producción' },
    { id: 'lavado', label: 'Lavadora de bidones', frecuencia: 'En cada producción' },
    { id: 'clo2', label: 'Dióxido de cloro (ClO₂)', frecuencia: 'En cada producción' },
    { id: 'llenado', label: 'Llenado', frecuencia: 'En cada producción' },
    { id: 'retornables', label: 'Sifones retornables', frecuencia: 'En cada producción' },
    { id: 'descartables', label: 'Sifones descartables', frecuencia: 'En cada producción' },
    { id: 'dispenser', label: 'Dispenser F/C', frecuencia: 'Semanal' },
  ];
  // col = columna de la planilla RO-0206 rev. 5 (para la importación y el CSV)
  var PARAMS = [
    { clave: 'red_conductividad', grupo: 'red', label: 'Conductividad', corto: 'Cond. red', unidad: 'µS/cm', tipo: 'num', dec: 0, ref: 'sin referencia', col: 'D' },
    { clave: 'red_cloro', grupo: 'red', label: 'Concentración de Cl₂', corto: 'Cl₂ red', unidad: 'ppm', tipo: 'check', ref: '< 5 ppm', col: 'E' },
    { clave: 'tanque_cloro', grupo: 'tanque', label: 'Concentración de Cl₂', corto: 'Cl₂ tanque', unidad: 'ppm', tipo: 'check', ref: '< 5 ppm', col: 'F' },
    { clave: 'filtro_estado', grupo: 'filtro', label: 'Estado', corto: 'Filtro', tipo: 'check', ref: 'sin fugas', si: 'Sin fugas', no: 'Con fugas', col: 'G' },
    { clave: 'tratada_conductividad', grupo: 'tratada', label: 'Conductividad', corto: 'Cond. tratada', unidad: 'µS/cm', tipo: 'num', dec: 0, max: 45, ref: '< 45 µS/cm', col: 'H' },
    { clave: 'tratada_sodio', grupo: 'tratada', label: 'Concentración de Na', corto: 'Na', unidad: 'mg/L', tipo: 'num', dec: 1, min: 4, max: 9, ref: '9 mg/L (+0 / −5)', col: 'I' },
    { clave: 'lavado_temp', grupo: 'lavado', label: 'Temperatura del agua de lavado', corto: 'Temp. lavado', unidad: 'ºC', tipo: 'num', dec: 0, min: 65, ref: '> 65 ºC', col: 'J' },
    { clave: 'enjuague1_gotas', grupo: 'lavado', label: 'Producto 1º enjuague', corto: '1º enj.', unidad: 'gotas', tipo: 'num', dec: 0, min: 8, ref: '> 8 gotas', col: 'K' },
    { clave: 'enjuague2_cloro', grupo: 'lavado', label: 'Cloro 2º enjuague', corto: '2º enj. Cl', unidad: 'ppm', tipo: 'check', ref: '> 5 ppm', col: 'L' },
    { clave: 'enjuague3_peracetico', grupo: 'lavado', label: 'Peracético 3º enjuague', corto: '3º enj. PA', tipo: 'check', ref: '0,5 % – 1 %', col: 'M' },
    { clave: 'tapas_desc_peracetico', grupo: 'lavado', label: 'Peracético tapas descartables', corto: 'PA tapas desc.', tipo: 'check', ref: '0,5 % – 1 %', col: 'N' },
    { clave: 'tapas_ret_peracetico', grupo: 'lavado', label: 'Peracético tapas retornables', corto: 'PA tapas ret.', tipo: 'check', ref: '0,5 % – 1 %', col: 'O' },
    { clave: 'clo2_dioxon', grupo: 'clo2', label: 'ClO₂ (Dioxon)', corto: 'ClO₂ Dioxon', unidad: 'ppm', tipo: 'num', dec: 2, min: 0.08, max: 0.30, ref: '0,08 – 0,30 ppm', col: 'P' },
    { clave: 'clo2_fotometro', grupo: 'clo2', label: 'ClO₂ (fotómetro)', corto: 'ClO₂ fotóm.', unidad: 'ppm', tipo: 'num', dec: 2, min: 0.10, max: 0.30, ref: '0,10 – 0,30 ppm', col: 'Q' },
    { clave: 'picos_sin_rebalse', grupo: 'llenado', label: 'Sin rebalse de picos', corto: 'Picos', tipo: 'check', ref: 'OK', si: 'OK', no: 'No OK', col: 'R' },
    { clave: 'lavadora_cloro', grupo: 'retornables', label: 'Cloro en lavadora', corto: 'Cl lavadora', unidad: 'ppm', tipo: 'check', ref: '≥ 20 ppm', col: 'S' },
    { clave: 'ret_presion', grupo: 'retornables', label: 'Presión', corto: 'Presión ret.', unidad: 'bar', tipo: 'check', ref: '> 5 bar', col: 'T' },
    { clave: 'desc_presion', grupo: 'descartables', label: 'Presión', corto: 'Presión desc.', unidad: 'bar', tipo: 'check', ref: '> 5 bar', col: 'U' },
    { clave: 'dispenser_peracetico', grupo: 'dispenser', label: 'Peracético dispenser F/C', corto: 'PA dispenser', unidad: '%', tipo: 'num', dec: 1, min: 0.5, max: 1, ref: '0,5 % – 1 %', col: 'V' },
  ];

  function num(v) { return typeof v === 'number' ? v : (v === '' || v == null || isNaN(Number(v)) ? null : Number(v)); }

  // Catálogo con los cambios de ⚙ (min, max, ref, activo) aplicados
  function catalogo(ajustes) {
    var aj = {};
    (Array.isArray(ajustes) ? ajustes : []).forEach(function (a) { if (a && a.clave) aj[a.clave] = a; });
    return PARAMS.map(function (p) {
      var a = aj[p.clave], q = {};
      for (var k in p) q[k] = p[k];
      if (a) {
        if ('min' in a) q.min = num(a.min);
        if ('max' in a) q.max = num(a.max);
        if (a.ref != null && String(a.ref).trim() !== '') q.ref = String(a.ref);
        if (a.activo === false) q.activo = false;
      }
      if (q.activo !== false) q.activo = true;
      return q;
    });
  }

  // 'sd' (no se midió) | 'ok' | 'fuera'
  function evaluar(p, v) {
    if (v == null || v === '') return 'sd';
    if (v === 'ok') return 'ok';
    if (v === 'no') return 'fuera';
    var n = num(v);
    if (n == null) return 'sd';
    if (p.tipo === 'check') return 'ok';
    if (p.min != null && n < p.min) return 'fuera';
    if (p.max != null && n > p.max) return 'fuera';
    return 'ok';
  }

  function mostrar(p, v) {
    if (v == null || v === '') return '';
    if (v === 'ok') return p.tipo === 'check' ? (p.si || '✓') : '✓';
    if (v === 'no') return p.tipo === 'check' ? (p.no || '✗') : '✗';
    var n = num(v);
    if (n == null) return String(v);
    return n.toLocaleString('es-AR', { minimumFractionDigits: p.dec || 0, maximumFractionDigits: Math.max(p.dec || 0, 2) });
  }

  // Parámetros fuera de rango de un muestreo
  function fueraDeRango(cat, valores) {
    var v = valores || {};
    return cat.filter(function (p) { return p.activo !== false && evaluar(p, v[p.clave]) === 'fuera'; });
  }

  // El lote de producción es el día del año (2/1 → 2, 28/4 → 118)
  function loteDelDia(fechaISO) {
    var d = fechaISO ? new Date(fechaISO + 'T12:00:00') : new Date();
    var ini = new Date(d.getFullYear(), 0, 1, 12);
    return Math.round((d - ini) / 86400000) + 1;
  }

  raiz.MuestreoParametros = { GRUPOS: GRUPOS, PARAMS: PARAMS, catalogo: catalogo, evaluar: evaluar, mostrar: mostrar, fueraDeRango: fueraDeRango, loteDelDia: loteDelDia, REVISION: '5', CODIGO: 'RO-0206' };
})(typeof window !== 'undefined' ? window : globalThis);
