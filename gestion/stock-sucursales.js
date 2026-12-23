/* =====================================================================
   Gestión Anafer — Logística › STOCK DE SUCURSALES (RO-1901)
   ---------------------------------------------------------------------
   Igual que la planilla PLANILLA_STOCK: por sucursal, arriba el STOCK
   ACTUAL y abajo los movimientos (fecha, "mercadería" y la cantidad de cada
   producto: + entra, − sale). Los productos van con los nombres de la
   planilla 2027. Sin sucursal elegida se ve el stock general (todas).
   Las sucursales cargan desde el fichaje (legajo + PIN). Hasta las 10 h del
   día siguiente se corrige libremente; después el día queda cerrado y solo
   corrigen (con motivo) los empleados con el tilde "Corrige días cerrados" y
   quien tiene este permiso en Editar. Todo cambio queda en el historial.
   No se borra: se anula.
   Base: base-de-datos/stock-sucursales.sql (tabla stock_cargas; se escribe
   solo con las funciones stock_guardar_gestion / stock_anular_gestion).
   ===================================================================== */
(function () {
  'use strict';
  var G = window.GestionAnafer;
  if (!G) return;

  var S = { filas: [], clave: '', listas: { productos: [], movimientos: [], sucursales: [] }, saldos: [], hoy: {}, cargado: false, cargando: null, error: '', edit: null };
  var F = { sucursal: '', mes: '', concepto: '', anulados: false };
  var esc = G.esc;
  // Autosuma, como en Excel: se marcan celdas (clic, Ctrl+clic o arrastrando por la columna) y abajo se ve la suma por producto
  var SEL = {}, ARR = null;
  var MOTIVOS = { dia_cerrado: 'Ese día ya está cerrado.', falta_motivo: 'Para cargar o corregir un día cerrado contá el motivo.', sin_cantidades: 'No cargaste ninguna cantidad.',
    concepto: 'Elegí qué movimiento es (la mercadería).', sucursal: 'Elegí la sucursal.', fecha: 'Revisá la fecha (no puede ser futura).', sin_permiso: 'Tu perfil no puede corregir el stock.',
    no_existe: 'Ese movimiento ya no existe (¿lo anularon?).', falta_referencia: 'Completá la referencia (nº de remito, factura, revendedor…).', tipo_autorizado: 'Ese movimiento solo lo carga un usuario autorizado.' };
  var SIGNO_TXT = { '+': 'Entra: se suma al stock (cargá los números en positivo).', '-': 'Sale: se descuenta del stock (cargá los números en positivo, se guardan en negativo).', '±': 'Con signo: poné en negativo lo que sale y en positivo lo que entra.' };
  function $(id) { return document.getElementById(id); }
  function sb() { return G.sb(); }
  function toast(m, ms) { G.showToast(m, ms); }
  function puede() { return G.canEdit('stock'); }
  function d2(n) { return String(n).padStart(2, '0'); }
  function ymd(d) { return d.getFullYear() + '-' + d2(d.getMonth() + 1) + '-' + d2(d.getDate()); }
  function fF(f) { return f ? String(f).slice(8, 10) + '/' + String(f).slice(5, 7) : ''; }
  function fFH(iso) { var d = new Date(iso); return isNaN(d) ? '' : d2(d.getDate()) + '/' + d2(d.getMonth() + 1) + ' ' + d2(d.getHours()) + ':' + d2(d.getMinutes()); }
  function ent(n) { return Number(n || 0).toLocaleString('es-AR'); }
  function celda(v, extra) { v = Number(v || 0); return '<td class="num' + (v < 0 ? ' neg' : '') + (extra ? ' ' + extra : '') + '">' + (v ? ent(v) : '') + '</td>'; }
  // Hora argentina: abierto = hoy, o ayer hasta las 10 h (lo mismo que controla la base)
  function ahoraAR() { var s = new Date().toLocaleString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', hour12: false }); return { fecha: s.slice(0, 10), hora: s.slice(12, 17) }; }
  function abierto(f) {
    var a = ahoraAR(); if (f === a.fecha) return true;
    var ayer = new Date(a.fecha + 'T12:00:00'); ayer.setDate(ayer.getDate() - 1);
    return f === ymd(ayer) && a.hora < '10:00';
  }
  function tip(cod) { return window.ProductosAnafer && window.ProductosAnafer.descripcion ? (window.ProductosAnafer.descripcion(cod) || '') : ''; }
  function tipos() { return (S.listas.movimientos || []).filter(function (t) { return t && t.nombre; }); }
  function tipo(n) { return tipos().find(function (t) { return t.nombre === n; }) || null; }
  function sucursales() {
    var l = (S.listas.sucursales || []).slice();
    S.saldos.forEach(function (x) { if (l.indexOf(x.sucursal) < 0) l.push(x.sucursal); });   // las que ya no están en la lista pero tienen historia (EEUU)
    return l;
  }

  // ---------------- Datos ----------------
  // Listas, stock actual de todas las sucursales y quién cargó hoy
  function cargarBase(forzar) {
    if (!sb()) return Promise.resolve();
    if (S.cargando) return S.cargando;
    if (S.cargado && !forzar) return Promise.resolve();
    var hoy = ahoraAR().fecha;
    S.cargando = Promise.all([
      Promise.resolve(sb().from('stock_listas').select('*')),
      Promise.resolve(sb().rpc('stock_saldos')),
      Promise.resolve(sb().from('stock_cargas').select('sucursal').eq('fecha', hoy).is('anulado_en', null))
    ]).then(function (rs) {
      var err = rs[0].error || rs[1].error;
      if (err) throw err;
      (rs[0].data || []).forEach(function (l) { S.listas[l.id] = l.id === 'reposicion' ? (l.valores && typeof l.valores === 'object' && !Array.isArray(l.valores) ? l.valores : {}) : (Array.isArray(l.valores) ? l.valores : []); });
      var j = rs[1].data || {};
      S.saldos = j.ok ? (j.saldos || []) : [];
      S.hoy = {}; (rs[2].data || []).forEach(function (c) { S.hoy[c.sucursal] = (S.hoy[c.sucursal] || 0) + 1; });
      S.error = ''; S.cargado = true;
    }).catch(function (e) {
      var m = (e && e.message) || '';
      S.error = /stock_|function/.test(m) && /not find|does not exist|schema cache/i.test(m) ? 'Falta actualizar el stock de sucursales en Supabase: corré base-de-datos/stock-sucursales.sql.' : 'No se pudo leer el stock: ' + m;
      S.cargado = true;
    }).then(function () { S.cargando = null; });
    return S.cargando;
  }
  // Movimientos de la sucursal y el mes elegidos
  function cargarFilas(forzar) {
    if (!sb() || !F.sucursal) { S.filas = []; S.clave = ''; return Promise.resolve(); }
    var clave = F.sucursal + '|' + F.mes;
    if (S.clave === clave && !forzar) return Promise.resolve();
    var desde = (F.mes || ahoraAR().fecha.slice(0, 7)) + '-01', h = new Date(desde + 'T12:00:00'); h.setMonth(h.getMonth() + 1);
    var todas = [];
    function pagina(from) {
      return Promise.resolve(sb().from('stock_cargas').select('*').eq('sucursal', F.sucursal).gte('fecha', desde).lt('fecha', ymd(h)).order('fecha').order('creado_en').range(from, from + 999)).then(function (r) {
        if (r.error) throw r.error;
        todas = todas.concat(r.data || []);
        return (r.data || []).length < 1000 ? todas : pagina(from + 1000);
      });
    }
    return pagina(0).then(function (l) { S.filas = l; S.clave = clave; }).catch(function (e) { S.error = 'No se pudo leer el stock: ' + ((e && e.message) || ''); });
  }
  function recargar() { S.abajo = ''; return cargarBase(true).then(function () { return cargarFilas(true); }).then(render); }

  // ---------------- Pantalla ----------------
  function filtradas() {
    return S.filas.filter(function (c) {
      if (c.anulado_en && !F.anulados) return false;
      if (F.concepto && c.concepto !== F.concepto) return false;
      return true;
    }).sort(function (a, b) { return a.fecha === b.fecha ? (a.creado_en < b.creado_en ? -1 : a.creado_en > b.creado_en ? 1 : (a.id < b.id ? -1 : 1)) : (a.fecha < b.fecha ? -1 : 1); });
  }
  function columnas() {
    var P = (S.listas.productos || []).slice();
    S.filas.forEach(function (c) { Object.keys(c.cantidades || {}).forEach(function (k) { if (P.indexOf(k) < 0) P.push(k); }); });   // códigos que ya no están en la lista
    return P;
  }
  function saldoDe(s) { var x = S.saldos.find(function (y) { return y.sucursal === s; }); return x ? (x.cantidades || {}) : {}; }
  function render() {
    if (!$('view-stock') || $('view-stock').hidden) return;
    $('stk-aviso').hidden = !S.error; $('stk-aviso').textContent = S.error;
    ['stk-personal-btn', 'stk-listas-btn'].forEach(function (id) { $(id).style.display = puede() ? '' : 'none'; });
    // Reposición: otra vista dentro de la misma pantalla (stock-reposicion.js)
    var repo = F.vista === 'repo' && !!window.StockReposicion;
    $('stk-repo-btn').textContent = repo ? '📋 Planilla' : '🚚 Reposición';
    ['stk-fbar', 'stk-nota'].forEach(function (id) { $(id).style.display = repo ? 'none' : ''; });
    $('stk-tabla').parentNode.style.display = repo ? 'none' : '';
    $('stk-repo').hidden = !repo;
    if (repo) { $('stk-carga-pie').hidden = true; window.StockReposicion.render(); llenarFiltros(); return; }
    llenarFiltros();
    var hoy = ahoraAR().fecha;
    $('stk-hoy').innerHTML = '<span class="stk-hoy-t">Hoy ' + fF(hoy) + ':</span> ' + (S.listas.sucursales || []).map(function (s) {
      return '<span class="stk-chip ' + (S.hoy[s] ? 'ok' : 'falta') + '" title="' + (S.hoy[s] ? S.hoy[s] + ' movimiento(s) hoy' : 'Todavía no cargó hoy') + '">' + (S.hoy[s] ? '✓ ' : '· ') + esc(s) + '</span>';
    }).join('');
    var una = !!F.sucursal;
    ['stk-f-mes-l', 'stk-f-con-l', 'stk-f-anul-l'].forEach(function (id) { $(id).style.display = una ? '' : 'none'; });
    $('stk-nota').innerHTML = una ? 'ⓘ Igual que la planilla: + entra, <span style="color:var(--danger)">− sale</span>. El STOCK ACTUAL es la suma de todos los movimientos de la sucursal (no solo del mes). Hacé clic en la fecha o la mercadería de un movimiento para corregirlo o anularlo. <b>Σ Autosuma:</b> clic en una cantidad o arrastrá por la columna para sumar (Ctrl+clic suma celdas sueltas; Esc limpia). ✎ = tiene correcciones (quién, cuándo, qué había y el motivo). 🔒 = día cerrado. Nada se borra: se anula con motivo.'
      : 'ⓘ Stock actual de cada sucursal (suma de todos sus movimientos). Hacé clic en una sucursal para abrir su planilla.';
    if (una) pintarPlanilla(); else pintarGeneral();
    if (window.ProductosAnafer && window.ProductosAnafer.aplicar) window.ProductosAnafer.aplicar($('stk-tabla'));
    G.marcarFiltros && G.marcarFiltros();
  }
  function pintarGeneral() {
    var P = (S.listas.productos || []).slice(), sucs = sucursales(), tot = {};
    S.saldos.forEach(function (x) { Object.keys(x.cantidades || {}).forEach(function (k) { if (P.indexOf(k) < 0) P.push(k); }); });
    $('stk-titulo').innerHTML = 'Stock general <span class="prov-count" id="stk-count">· ' + sucs.length + ' sucursales</span>';
    $('stk-carga-pie').hidden = true;
    var head = '<tr><th class="sticky">Sucursal</th>' + P.map(function (p) { return '<th class="num prod-tip" title="' + esc(tip(p)) + '">' + esc(p) + '</th>'; }).join('') + '<th>Último movimiento</th></tr>';
    var cuerpo = sucs.map(function (s) {
      var c = saldoDe(s), x = S.saldos.find(function (y) { return y.sucursal === s; });
      P.forEach(function (p) { tot[p] = (tot[p] || 0) + Number(c[p] || 0); });
      return '<tr class="day-row stk-gen" data-suc="' + esc(s) + '"><td class="sticky">' + esc(s) + '</td>' + P.map(function (p) { return celda(c[p]); }).join('') +
        '<td class="stk-quien">' + (x && x.ultima ? fF(x.ultima) + '/' + String(x.ultima).slice(2, 4) : 'sin movimientos') + '</td></tr>';
    }).join('');
    var pie = '<tr class="stk-tot"><td class="sticky">TOTALES</td>' + P.map(function (p) { return celda(tot[p]); }).join('') + '<td></td></tr>';
    $('stk-tabla').innerHTML = '<thead>' + head + '</thead><tbody>' + (cuerpo || '<tr><td colspan="' + (P.length + 2) + '" class="stk-vacio">' + (S.cargado ? 'Todavía no hay sucursales.' : 'Cargando…') + '</td></tr>') + '</tbody><tfoot>' + pie + '</tfoot>';
  }
  function pintarPlanilla() {
    var l = filtradas(), cols = columnas(), saldo = saldoDe(F.sucursal), ed = puede();
    $('stk-titulo').innerHTML = esc(F.sucursal) + ' <span class="prov-count" id="stk-count">' + (l.length ? '· ' + l.length + ' movimiento' + (l.length === 1 ? '' : 's') + ' en el mes' : '') + '</span>';
    var actual = '<tr class="stk-actual"><td class="sticky"></td><td class="sticky2">STOCK ACTUAL</td>' + cols.map(function (p) { return celda(saldo[p], '" data-stock-actual="' + esc(p)); }).join('') + '<td colspan="2"></td></tr>';
    var head = '<tr><th class="sticky">DÍA/MES</th><th class="sticky2">MERCADERÍA</th>' +
      cols.map(function (p) { return '<th class="num prod-tip" title="' + esc(tip(p)) + '">' + esc(p) + '</th>'; }).join('') + '<th>Cargó</th><th></th></tr>';
    var cuerpo = l.map(function (c) {
      var cerr = !abierto(c.fecha), mod = (c.historial || []).filter(function (h) { return h.antes; }).length;
      var ref = c.referencia || '';
      return '<tr class="day-row' + (c.anulado_en ? ' anulada' : '') + '" data-id="' + esc(c.id) + '"><td class="sticky">' + fF(c.fecha) + '</td>' +
        '<td class="sticky2">' + (ref ? esc(ref) + '<span class="stk-tipo">' + esc(c.concepto) + '</span>' : esc(c.concepto)) + (c.observaciones ? ' <span title="' + esc(c.observaciones) + '">💬</span>' : '') + '</td>' +
        cols.map(function (p) { var k = c.id + '|' + p; return celda((c.cantidades || {})[p], (SEL[k] ? 'sel' : '') + '" data-sel="' + esc(k)); }).join('') +
        '<td class="stk-quien">' + esc(String(c.creado_por || '').replace(/^Legajo \d+ · /, '')) + '</td>' +
        '<td class="stk-marcas">' + (c.anulado_en ? '<span class="stk-tag anul" title="' + esc('Anulado: ' + c.motivo_anulacion) + '">Anulado</span>' : '') +
          (mod && !c.anulado_en ? '<span class="stk-tag mod" title="Tiene correcciones: abrilo para ver el historial">✎ ' + mod + '</span>' : '') + (cerr ? '<span title="Día cerrado">🔒</span>' : '') + '</td></tr>';
    }).join('');
    var nueva = '';
    if (ed && (S.listas.sucursales || []).indexOf(F.sucursal) >= 0) {
      var t0 = $('stk-n-tipo') ? $('stk-n-tipo').value : '', ts = tipos();
      nueva = '<tr class="stk-nueva"><td class="sticky"><input type="date" id="stk-n-fecha" max="' + ahoraAR().fecha + '" value="' + esc(($('stk-n-fecha') && $('stk-n-fecha').value) || ahoraAR().fecha) + '" style="width:118px"></td>' +
        '<td class="sticky2"><select id="stk-n-tipo" class="stk-n-tipo">' + ts.map(function (t) { return '<option' + (t.nombre === t0 ? ' selected' : '') + '>' + esc(t.nombre) + '</option>'; }).join('') + '</select>' +
        '<input type="text" id="stk-n-ref" class="stk-n-ref" maxlength="120"></td>' +
        cols.map(function (p) { return '<td><input class="stk-q" type="text" inputmode="numeric" data-prod="' + esc(p) + '" title="' + esc(p) + '"></td>'; }).join('') + '<td colspan="2"></td></tr>';
    }
    var tot = {};
    l.filter(function (c) { return !c.anulado_en; }).forEach(function (c) { Object.keys(c.cantidades || {}).forEach(function (k) { tot[k] = (tot[k] || 0) + Number(c.cantidades[k] || 0); }); });
    var pie = l.length ? '<tr class="stk-tot"><td class="sticky"></td><td class="sticky2">Movimiento del mes</td>' + cols.map(function (p) { return celda(tot[p]); }).join('') + '<td colspan="2"></td></tr>' : '';
    $('stk-tabla').innerHTML = '<thead>' + actual + head + '</thead><tbody>' + (cuerpo || '<tr><td colspan="' + (cols.length + 4) + '" class="stk-vacio">' + (S.clave ? 'No hay movimientos en este mes.' : 'Cargando…') + '</td></tr>') + nueva + '</tbody>' + (pie ? '<tfoot>' + pie + '</tfoot>' : '');
    $('stk-carga-pie').hidden = !nueva;
    if (nueva) tipoNuevo();
    pintarSuma();
    // Al abrir una sucursal o un mes, mostrar lo último (y el renglón para cargar), no el principio del mes
    if (S.clave && S.abajo !== S.clave) { S.abajo = S.clave; var w = $('stk-tabla').parentNode; w.scrollTop = w.scrollHeight; }
  }
  function llenarFiltros() {
    var suc = $('stk-f-suc'), con = $('stk-f-con');
    suc.innerHTML = '<option value="">Todas · stock general</option>' + sucursales().map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('');
    con.innerHTML = '<option value="">Todas</option>' + tipos().map(function (t) { return '<option>' + esc(t.nombre) + '</option>'; }).join('');
    suc.value = F.sucursal; con.value = F.concepto;
  }

  function pintarSuma() {
    var b = $('stk-suma'); if (!b) return;
    var por = {}, n = 0;
    Object.keys(SEL).forEach(function (k) {
      var i = k.lastIndexOf('|'), id = k.slice(0, i), p = k.slice(i + 1), c = S.filas.find(function (x) { return x.id === id; });
      if (!c) { delete SEL[k]; return; }
      por[p] = por[p] || { suma: 0, n: 0 }; por[p].suma += Number((c.cantidades || {})[p] || 0); por[p].n++; n++;
    });
    b.hidden = !n;
    b.innerHTML = n ? '<b>Σ</b> ' + Object.keys(por).map(function (p) { return '<span class="stk-suma-p"><b>' + esc(p) + '</b> ' + ent(por[p].suma) + ' <small>(' + por[p].n + ' celda' + (por[p].n === 1 ? '' : 's') + ')</small></span>'; }).join('') +
      '<button class="btn" id="stk-suma-x" title="Esc">✕ Limpiar</button>' : '';
    Array.prototype.forEach.call(document.querySelectorAll('#stk-tabla td[data-sel]'), function (td) { td.classList.toggle('sel', !!SEL[td.dataset.sel]); });
  }
  function limpiarSuma() { SEL = {}; pintarSuma(); }
  // Arrastrar: marca de la celda donde empezó hasta la actual, en la misma columna
  function marcarRango(desde, hasta) {
    var tds = Array.prototype.slice.call(document.querySelectorAll('#stk-tabla td[data-sel]')).filter(function (td) { return td.dataset.sel.split('|').pop() === desde.prod; });
    var ids = tds.map(function (td) { return td.dataset.sel; }), a = ids.indexOf(desde.k), z = ids.indexOf(hasta);
    if (a < 0 || z < 0) return;
    SEL = Object.assign({}, desde.base);
    for (var i = Math.min(a, z); i <= Math.max(a, z); i++) SEL[ids[i]] = true;
    pintarSuma();
  }

  // ---------------- Fila nueva (como un renglón de la planilla) ----------------
  function tipoNuevo() {
    var t = tipo($('stk-n-tipo').value) || {};
    $('stk-n-ref').placeholder = (t.ayuda || 'Referencia') + (t.ref ? ' *' : '');
    $('stk-n-tipo').title = SIGNO_TXT[t.signo || '±'];
    Array.prototype.forEach.call(document.querySelectorAll('#stk-tabla .stk-q'), function (i) { i.placeholder = t.signo === '-' ? '−' : t.signo === '+' ? '+' : ''; });
    motivoNuevo();
  }
  function motivoNuevo() { var f = $('stk-n-fecha'); $('stk-n-motivo-l').hidden = !f || abierto(f.value); }
  function leerCantidades(cont) {
    var o = {}, mal = '';
    Array.prototype.forEach.call(cont.querySelectorAll('input[data-prod]'), function (i) {
      var t = String(i.value || '').trim().replace(/\./g, '').replace(/^\+/, '').replace(/^−/, '-');
      if (!t) return;
      if (!/^-?\d{1,6}$/.test(t)) { mal = mal || i.dataset.prod; return; }
      if (Number(t)) o[i.dataset.prod] = Number(t);
    });
    return { o: o, mal: mal };
  }
  function guardarNuevo() {
    var msg = $('stk-n-msg'), q = leerCantidades($('stk-tabla').querySelector('tr.stk-nueva')), t = tipo($('stk-n-tipo').value) || {};
    var ref = String($('stk-n-ref').value || '').trim(), mot = String($('stk-n-motivo').value || '').trim();
    msg.className = 'ct-msg mal';
    if (q.mal) { msg.textContent = 'Revisá ' + q.mal + ': tiene que ser un número entero.'; return; }
    if (!Object.keys(q.o).length) { msg.textContent = MOTIVOS.sin_cantidades; return; }
    if (t.ref && !ref) { msg.textContent = MOTIVOS.falta_referencia; $('stk-n-ref').focus(); return; }
    if (!$('stk-n-motivo-l').hidden && !mot) { msg.textContent = MOTIVOS.falta_motivo; $('stk-n-motivo').focus(); return; }
    $('stk-n-guardar').disabled = true; msg.className = 'ct-msg'; msg.textContent = 'Guardando…';
    Promise.resolve(sb().rpc('stock_guardar_gestion', { p_id: null, p_sucursal: F.sucursal, p_fecha: $('stk-n-fecha').value, p_concepto: t.nombre || '', p_referencia: ref,
      p_cantidades: q.o, p_obs: String($('stk-n-obs').value || '').trim(), p_motivo: mot })).then(function (r) {
      $('stk-n-guardar').disabled = false;
      var j = r && r.data;
      if (r && r.error) { msg.className = 'ct-msg mal'; msg.textContent = /stock_guardar_gestion/.test(r.error.message || '') ? 'Falta correr stock-sucursales.sql en Supabase.' : 'No se pudo guardar: ' + r.error.message; return; }
      if (!j || !j.ok) { msg.className = 'ct-msg mal'; msg.textContent = MOTIVOS[j && j.motivo] || 'No se pudo guardar.'; return; }
      msg.className = 'ct-msg'; msg.textContent = '';
      $('stk-n-obs').value = ''; $('stk-n-motivo').value = '';
      toast('✓ Movimiento guardado.');
      var f = $('stk-n-fecha').value;
      if (f.slice(0, 7) !== F.mes) { F.mes = f.slice(0, 7); $('stk-f-mes').value = F.mes; }
      recargar();
    });
  }

  // ---------------- Ventana de un movimiento (corregir / anular / historial) ----------------
  function abrir(id) {
    var c = S.filas.find(function (x) { return x.id === id; });
    if (!c) return;
    S.edit = c;
    var e = c, ed = puede() && !e.anulado_en;
    $('stkm-title').textContent = e.sucursal + ' · ' + fF(e.fecha) + ' · ' + (e.referencia || e.concepto);
    $('stkm-sub').innerHTML = 'Cargó ' + esc(e.creado_por) + ' el ' + fFH(e.creado_en) + (abierto(e.fecha) ? '' : ' · <b>🔒 día cerrado</b>: para corregir hay que contar el motivo') +
      (e.anulado_en ? '<div class="ct-anul-txt">Anulado por ' + esc(e.anulado_por) + ': ' + esc(e.motivo_anulacion) + '</div>' : '');
    $('stkm-suc').innerHTML = sucursales().map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('');
    $('stkm-con').innerHTML = tipos().map(function (t) { return '<option>' + esc(t.nombre) + '</option>'; }).join('');
    if (e.concepto && !tipo(e.concepto)) $('stkm-con').insertAdjacentHTML('beforeend', '<option>' + esc(e.concepto) + '</option>');
    $('stkm-suc').value = e.sucursal; $('stkm-fecha').value = e.fecha; $('stkm-con').value = e.concepto; $('stkm-ref').value = e.referencia || '';
    $('stkm-fecha').max = ahoraAR().fecha;
    var prods = (S.listas.productos || []).slice(); Object.keys(e.cantidades || {}).forEach(function (k) { if (prods.indexOf(k) < 0) prods.push(k); });
    $('stkm-grid').innerHTML = prods.map(function (p) {
      var v = (e.cantidades || {})[p];
      return '<label class="stk-celda" title="' + esc(tip(p)) + '"><span>' + esc(p) + '</span><input type="text" inputmode="numeric" data-prod="' + esc(p) + '" value="' + (v ? v : '') + '"' + (ed ? '' : ' disabled') + '></label>';
    }).join('');
    $('stkm-obs').value = e.observaciones || ''; $('stkm-motivo').value = '';
    ['stkm-suc', 'stkm-fecha', 'stkm-con', 'stkm-ref', 'stkm-obs'].forEach(function (k) { $(k).disabled = !ed; });
    $('stkm-save').style.display = ed ? '' : 'none'; $('stkm-anular').style.display = ed ? '' : 'none';
    $('stkm-msg').textContent = '';
    signoModal(); motivoVisible();
    var h = e.historial || [];
    $('stkm-hist').hidden = !h.length;
    $('stkm-hist').innerHTML = '<div class="ct-seg-tit">Historial</div>' + h.slice().reverse().map(function (x) {
      var antes = x.antes ? Object.keys(x.antes.cantidades || {}).map(function (k) { return k + ' ' + x.antes.cantidades[k]; }).join(' · ') : '';
      return '<div class="stk-h"><b>' + esc(x.accion || 'cambio') + '</b> · ' + fFH(x.en) + ' · ' + esc(x.por) + (x.motivo ? '<div>Motivo: ' + esc(x.motivo) + '</div>' : '') +
        (x.antes ? '<div class="stk-antes">Antes: ' + esc(fF(x.antes.fecha)) + ' · ' + esc(x.antes.concepto) + (x.antes.referencia ? ' · ' + esc(x.antes.referencia) : '') + (antes ? ' · ' + esc(antes) : '') + '</div>' : '') + '</div>';
    }).join('');
    $('stk-overlay').classList.add('show');
  }
  function signoModal() { var t = tipo($('stkm-con').value) || {}; $('stkm-signo').textContent = SIGNO_TXT[t.signo || '±'] + (t.ref ? ' Pide referencia: ' + (t.ayuda || '') + '.' : ''); }
  function motivoVisible() {
    var e = S.edit; if (!e) return;
    var cerr = !abierto($('stkm-fecha').value) || !abierto(e.fecha);
    $('stkm-motivo-f').hidden = !cerr || !puede() || !!e.anulado_en;
  }
  function cerrar() { $('stk-overlay').classList.remove('show'); S.edit = null; }
  function guardarModal() {
    var e = S.edit, msg = $('stkm-msg'), q = leerCantidades($('stkm-grid'));
    msg.className = 'ct-msg mal';
    if (q.mal) { msg.textContent = 'Revisá ' + q.mal + ': tiene que ser un número entero.'; return; }
    if (!Object.keys(q.o).length) { msg.textContent = MOTIVOS.sin_cantidades; return; }
    var mot = String($('stkm-motivo').value || '').trim();
    if (!$('stkm-motivo-f').hidden && !mot) { msg.textContent = MOTIVOS.falta_motivo; $('stkm-motivo').focus(); return; }
    $('stkm-save').disabled = true; msg.className = 'ct-msg'; msg.textContent = 'Guardando…';
    Promise.resolve(sb().rpc('stock_guardar_gestion', { p_id: e.id, p_sucursal: $('stkm-suc').value, p_fecha: $('stkm-fecha').value, p_concepto: $('stkm-con').value,
      p_referencia: String($('stkm-ref').value || '').trim(), p_cantidades: q.o, p_obs: String($('stkm-obs').value || '').trim(), p_motivo: mot })).then(function (r) {
      $('stkm-save').disabled = false;
      var j = r && r.data;
      if (r && r.error) { msg.className = 'ct-msg mal'; msg.textContent = 'No se pudo guardar: ' + r.error.message; return; }
      if (!j || !j.ok) { msg.className = 'ct-msg mal'; msg.textContent = MOTIVOS[j && j.motivo] || 'No se pudo guardar.'; return; }
      toast('✓ Movimiento corregido (queda en el historial).');
      cerrar(); recargar();
    });
  }
  function anular() {
    var e = S.edit; if (!e || !e.id) return;
    G.pedirMotivo('Anular el movimiento de stock', 'Queda registrado como anulado (deja de sumar en el stock).', function (motivo) {
      Promise.resolve(sb().rpc('stock_anular_gestion', { p_id: e.id, p_motivo: motivo })).then(function (r) {
        var j = r && r.data;
        if (!j || !j.ok) { toast('No se pudo anular: ' + (MOTIVOS[j && j.motivo] || (r && r.error && r.error.message) || 'error'), 7000); return; }
        toast('Movimiento anulado.'); cerrar(); recargar();
      });
    });
  }

  // ---------------- Personal de sucursales ----------------
  function abrirPersonal() {
    $('stkp-lista').innerHTML = '<p class="fm-hint">Cargando…</p>'; $('stkp-buscar').value = '';
    $('stkp-overlay').classList.add('show');
    Promise.resolve(sb().rpc('stock_personal')).then(function (r) {
      var j = r && r.data;
      if (!j || !j.ok) { $('stkp-lista').innerHTML = '<p class="ct-msg mal">' + (r && r.error ? 'Falta correr stock-sucursales.sql en Supabase.' : 'No tenés permiso.') + '</p>'; return; }
      S.personal = j.empleados || []; pintarPersonal();
    });
  }
  function pintarPersonal() {
    var b = String($('stkp-buscar').value || '').toLowerCase(), sucs = S.listas.sucursales || [];
    var l = (S.personal || []).filter(function (e) { return !b || (e.apellido + ' ' + e.nombre + ' ' + e.legajo + ' ' + (e.sector || '')).toLowerCase().indexOf(b) >= 0; })
      .sort(function (a, c) { return (c.stock_carga - a.stock_carga) || (a.apellido < c.apellido ? -1 : 1); });
    $('stkp-lista').innerHTML = '<table class="day-table stk-pers"><thead><tr><th>Empleado</th><th>Carga el stock de</th><th>Corrige días cerrados</th></tr></thead><tbody>' + l.map(function (e) {
      return '<tr data-leg="' + e.legajo + '"><td><b>' + esc(e.apellido + ', ' + e.nombre) + '</b><small class="ct-sub">Legajo ' + e.legajo + (e.sector ? ' · ' + esc(e.sector) : '') + '</small></td>' +
        '<td>' + (e.por_local ? '<small class="ct-sub" title="Sale de su local asignado en RR.HH. Si le cambiás algo, queda fijo.">por su local de RR.HH.</small>' : '') + '<select class="stkp-suc"><option value="">— no carga —</option>' + sucs.map(function (s) { return '<option' + (e.stock_carga && e.stock_sucursal === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></td>' +
        '<td><label class="cts-act"><input type="checkbox" class="stkp-cor"' + (e.stock_corrige ? ' checked' : '') + (e.stock_carga ? '' : ' disabled') + '> Puede corregir</label></td></tr>';
    }).join('') + '</tbody></table>';
  }
  function cambiarPersonal(tr) {
    var leg = Number(tr.dataset.leg), suc = tr.querySelector('.stkp-suc').value, cor = tr.querySelector('.stkp-cor');
    if (!suc) cor.checked = false; cor.disabled = !suc;
    Promise.resolve(sb().rpc('stock_set_personal', { p_legajo: leg, p_carga: !!suc, p_sucursal: suc, p_corrige: !!suc && cor.checked })).then(function (r) {
      var j = r && r.data;
      if (!j || !j.ok) { toast('No se pudo guardar: ' + ((j && j.motivo) || (r && r.error && r.error.message) || 'error'), 6000); return; }
      var e = (S.personal || []).find(function (x) { return x.legajo === leg; }); if (e) { e.stock_carga = !!suc; e.stock_sucursal = suc; e.stock_corrige = !!suc && cor.checked; }
      toast('✓ Guardado.', 1500);
    });
  }

  // ---------------- Listas ----------------
  var SIGNO_PAL = { '+': 'entra', '-': 'sale', '±': '±' };
  function abrirListas() {
    ['productos', 'sucursales'].forEach(function (k) { $('stkl-' + k).value = (S.listas[k] || []).join('\n'); });
    $('stkl-movimientos').value = tipos().map(function (t) { return [t.nombre, SIGNO_PAL[t.signo] || '±', t.ref ? (t.ayuda || 'Referencia') : '', t.autorizado ? 'autorizado' : ''].join(' | ').replace(/( \| )+$/, ''); }).join('\n');
    $('stkl-msg').textContent = ''; $('stkl-overlay').classList.add('show');
  }
  function leerMovimientos(txt) {
    var vistos = {}, l = [];
    String(txt || '').split(/\n/).forEach(function (x) {
      var p = x.split('|').map(function (y) { return y.trim(); });
      if (!p[0] || vistos[p[0].toLowerCase()]) return; vistos[p[0].toLowerCase()] = 1;
      var s = (p[1] || '').toLowerCase(), signo = /^(entra|\+)/.test(s) ? '+' : /^(sale|-|−)/.test(s) ? '-' : '±';
      var o = { nombre: p[0].slice(0, 60), signo: signo, ref: !!p[2], ayuda: p[2] || 'Opcional' };
      if (/autoriz/i.test(p[3] || '')) o.autorizado = true;
      l.push(o);
    });
    return l;
  }
  function guardarListas() {
    var nuevas = {};
    ['productos', 'sucursales'].forEach(function (k) {
      var vistos = {};
      nuevas[k] = String($('stkl-' + k).value || '').split(/\n/).map(function (x) { return x.trim(); }).filter(function (x) { var n = x.toLowerCase(); if (!x || vistos[n]) return false; vistos[n] = 1; return true; });
    });
    nuevas.movimientos = leerMovimientos($('stkl-movimientos').value);
    if (!nuevas.productos.length || !nuevas.movimientos.length || !nuevas.sucursales.length) { $('stkl-msg').className = 'ct-msg mal'; $('stkl-msg').textContent = 'Ninguna lista puede quedar vacía.'; return; }
    var malo = nuevas.productos.find(function (p) { return !/^[A-Za-z0-9][A-Za-z0-9 .\/-]{0,24}$/.test(p); });
    if (malo) { $('stkl-msg').className = 'ct-msg mal'; $('stkl-msg').textContent = 'El código "' + malo + '" tiene caracteres que no van (solo letras, números, espacio, punto, / y -).'; return; }
    Promise.all(Object.keys(nuevas).map(function (k) { return Promise.resolve(sb().from('stock_listas').update({ valores: nuevas[k], actualizado: new Date().toISOString() }).eq('id', k)); })).then(function (rs) {
      var err = rs.find(function (r) { return r && r.error; });
      if (err) { $('stkl-msg').className = 'ct-msg mal'; $('stkl-msg').textContent = 'No se pudo guardar: ' + err.error.message; return; }
      S.listas = Object.assign(S.listas, nuevas); $('stkl-overlay').classList.remove('show'); toast('✓ Listas guardadas.'); render();
    });
  }

  // ---------------- CSV ----------------
  function csv() {
    var q = function (v) { v = String(v == null ? '' : v); return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var filas, nombre;
    if (F.sucursal) {
      var l = filtradas().filter(function (c) { return !c.anulado_en; }), cols = columnas(), saldo = saldoDe(F.sucursal);
      filas = [['', 'STOCK ACTUAL', ''].concat(cols.map(function (p) { return saldo[p] || 0; }))];
      filas.push(['Fecha', 'Mercadería', 'Tipo'].concat(cols, ['Observaciones', 'Cargó', 'Correcciones']));
      l.forEach(function (c) { filas.push([String(c.fecha).split('-').reverse().join('/'), c.referencia || '', c.concepto].concat(cols.map(function (p) { return (c.cantidades || {})[p] || ''; }), [c.observaciones, c.creado_por, (c.historial || []).length || ''])); });
      nombre = 'stock-' + F.sucursal.replace(/[^A-Za-z0-9]+/g, '-') + '-' + (F.mes || ymd(new Date()));
    } else {
      var P = S.listas.productos || [];
      filas = [['Sucursal'].concat(P)];
      sucursales().forEach(function (s) { var c = saldoDe(s); filas.push([s].concat(P.map(function (p) { return c[p] || 0; }))); });
      nombre = 'stock-general-' + ymd(new Date());
    }
    var blob = new Blob(['\ufeff' + filas.map(function (f) { return f.map(q).join(';'); }).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---------------- Arranque ----------------
  function elegirSucursal(s) { SEL = {}; F.sucursal = s; $('stk-f-suc').value = s; render(); cargarFilas().then(render); }
  function armar() {
    if (!$('view-stock')) return;
    F.mes = ahoraAR().fecha.slice(0, 7); $('stk-f-mes').value = F.mes;
    $('stk-f-suc').addEventListener('change', function () { elegirSucursal(this.value); });
    $('stk-f-con').addEventListener('change', function () { F.concepto = this.value; render(); });
    $('stk-f-mes').addEventListener('change', function () { F.mes = this.value || ahoraAR().fecha.slice(0, 7); cargarFilas().then(render); });
    $('stk-f-anul').addEventListener('change', function () { F.anulados = this.checked; render(); });
    $('stk-tabla').addEventListener('mousedown', function (e) {
      var td = e.target.closest('td[data-sel]'); if (!td || e.button !== 0) return;
      e.preventDefault();
      var k = td.dataset.sel, multi = e.ctrlKey || e.metaKey;
      var base = multi ? Object.assign({}, SEL) : {};
      if (multi && SEL[k]) { delete SEL[k]; pintarSuma(); return; }
      ARR = { k: k, prod: k.split('|').pop(), base: base };
      marcarRango(ARR, k);
    });
    $('stk-tabla').addEventListener('mouseover', function (e) { if (!ARR) return; var td = e.target.closest('td[data-sel]'); if (td) marcarRango(ARR, td.dataset.sel); });
    document.addEventListener('mouseup', function () { ARR = null; });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && Object.keys(SEL).length) limpiarSuma(); });
    document.addEventListener('click', function (e) { if (e.target.id === 'stk-suma-x') limpiarSuma(); });
    $('stk-tabla').addEventListener('click', function (e) {
      if (e.target.closest('td[data-sel]')) return;   // en las cantidades el clic marca para sumar; en la fecha o la mercadería abre el movimiento
      var g = e.target.closest('tr[data-suc]'); if (g) { elegirSucursal(g.dataset.suc); return; }
      var tr = e.target.closest('tr[data-id]'); if (tr) abrir(tr.dataset.id);
    });
    $('stk-tabla').addEventListener('change', function (e) { if (e.target.id === 'stk-n-tipo') tipoNuevo(); if (e.target.id === 'stk-n-fecha') motivoNuevo(); });
    $('stk-tabla').addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.closest('tr.stk-nueva')) { e.preventDefault(); guardarNuevo(); } });
    $('stk-n-guardar').addEventListener('click', guardarNuevo);
    $('stk-csv').addEventListener('click', function () { if (F.vista === 'repo' && window.StockReposicion) window.StockReposicion.csv(); else csv(); });
    $('stk-repo-btn').addEventListener('click', function () {
      F.vista = F.vista === 'repo' ? '' : 'repo';
      render();
      if (F.vista === 'repo' && window.StockReposicion) window.StockReposicion.cargar().then(render);
    });
    $('stkm-cancel').addEventListener('click', cerrar);
    $('stkm-save').addEventListener('click', guardarModal);
    $('stkm-anular').addEventListener('click', anular);
    $('stkm-fecha').addEventListener('change', motivoVisible);
    $('stkm-con').addEventListener('change', signoModal);
    $('stk-personal-btn').addEventListener('click', abrirPersonal);
    $('stkp-cancel').addEventListener('click', function () { $('stkp-overlay').classList.remove('show'); });
    $('stkp-buscar').addEventListener('input', pintarPersonal);
    $('stkp-lista').addEventListener('change', function (e) { var tr = e.target.closest('tr[data-leg]'); if (tr) cambiarPersonal(tr); });
    $('stk-listas-btn').addEventListener('click', abrirListas);
    $('stkl-cancel').addEventListener('click', function () { $('stkl-overlay').classList.remove('show'); });
    $('stkl-save').addEventListener('click', guardarListas);
  }
  function mostrar() { render(); cargarBase().then(function () { return cargarFilas(); }).then(function () { return F.vista === 'repo' && window.StockReposicion ? window.StockReposicion.cargar() : null; }).then(render); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', armar); else armar();
  window.StockSucursales = { mostrar: mostrar, recargar: recargar, render: render, sucursales: sucursales, saldoDe: saldoDe, puede: puede, ahoraAR: ahoraAR, _S: S, _F: F };
  if ($('view-stock') && !$('view-stock').hidden) mostrar();
})();
