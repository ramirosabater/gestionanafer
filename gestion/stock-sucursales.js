/* =====================================================================
   Gestión Anafer — Logística › STOCK DE SUCURSALES (RO-1901)
   ---------------------------------------------------------------------
   Reemplaza la planilla PLANILLA_STOCK: cada sucursal carga desde el
   fichaje (legajo + PIN) la fecha, la "mercadería" (concepto) y la cantidad
   de cada producto. Hasta las 10 h del día siguiente se corrige libremente;
   después el día queda cerrado y solo corrigen (con motivo) los empleados con
   el tilde "Corrige días cerrados" y quien tiene este permiso en Editar.
   Todo cambio queda en el historial de la carga. No se borra: se anula.
   Base: base-de-datos/stock-sucursales.sql (tabla stock_cargas; se escribe
   solo con las funciones stock_guardar_gestion / stock_anular_gestion).
   ===================================================================== */
(function () {
  'use strict';
  var G = window.GestionAnafer;
  if (!G) return;

  var S = { filas: [], listas: { productos: [], conceptos: [], sucursales: [] }, cargado: false, cargando: null, error: '', edit: null, todos: false };
  var F = { sucursal: '', mes: '', concepto: '' };
  var esc = G.esc;
  var MOTIVOS = { dia_cerrado: 'Ese día ya está cerrado.', falta_motivo: 'Para corregir un día cerrado contá el motivo.', sin_cantidades: 'No cargaste ninguna cantidad.',
    concepto: 'Elegí la mercadería.', sucursal: 'Elegí la sucursal.', fecha: 'Revisá la fecha (no puede ser futura).', sin_permiso: 'Tu perfil no puede corregir el stock.', no_existe: 'Esa carga ya no existe (¿la anularon?).' };
  function $(id) { return document.getElementById(id); }
  function sb() { return G.sb(); }
  function toast(m, ms) { G.showToast(m, ms); }
  function puede() { return G.canEdit('stock'); }
  function d2(n) { return String(n).padStart(2, '0'); }
  function ymd(d) { return d.getFullYear() + '-' + d2(d.getMonth() + 1) + '-' + d2(d.getDate()); }
  function fF(f) { return f ? String(f).slice(8, 10) + '/' + String(f).slice(5, 7) : ''; }
  function fFH(iso) { var d = new Date(iso); return isNaN(d) ? '' : d2(d.getDate()) + '/' + d2(d.getMonth() + 1) + ' ' + d2(d.getHours()) + ':' + d2(d.getMinutes()); }
  function ent(n) { return Number(n || 0).toLocaleString('es-AR'); }
  // Hora argentina: abierto = hoy, o ayer hasta las 10 h (lo mismo que controla la base)
  function ahoraAR() { var s = new Date().toLocaleString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', hour12: false }); return { fecha: s.slice(0, 10), hora: s.slice(12, 17) }; }
  function abierto(f) {
    var a = ahoraAR(); if (f === a.fecha) return true;
    var ayer = new Date(a.fecha + 'T12:00:00'); ayer.setDate(ayer.getDate() - 1);
    return f === ymd(ayer) && a.hora < '10:00';
  }
  function tip(cod) { return window.ProductosAnafer && window.ProductosAnafer.descripcion ? (window.ProductosAnafer.descripcion(cod) || '') : ''; }

  // ---------------- Datos ----------------
  function cargar(forzar) {
    if (!sb()) return Promise.resolve();
    if (S.cargando) return S.cargando;
    if (S.cargado && !forzar) return Promise.resolve();
    var desde = new Date(); desde.setMonth(desde.getMonth() - 14); desde.setDate(1);
    var todas = [];
    function pagina(from) {
      return Promise.resolve(sb().from('stock_cargas').select('*').gte('fecha', ymd(desde)).order('fecha').order('id').range(from, from + 999)).then(function (r) {
        if (r.error) throw r.error;
        todas = todas.concat(r.data || []);
        return (r.data || []).length < 1000 ? todas : pagina(from + 1000);
      });
    }
    S.cargando = Promise.all([pagina(0), Promise.resolve(sb().from('stock_listas').select('*'))]).then(function (rs) {
      S.filas = rs[0]; S.error = ''; S.cargado = true;
      (rs[1].data || []).forEach(function (l) { S.listas[l.id] = Array.isArray(l.valores) ? l.valores : []; });
    }).catch(function (e) {
      var m = (e && e.message) || '';
      S.error = /stock_cargas|stock_listas/.test(m) && /not find|does not exist|schema cache/i.test(m) ? 'Falta crear el stock de sucursales en Supabase: corré base-de-datos/stock-sucursales.sql.' : 'No se pudo leer el stock: ' + m;
      S.cargado = true;
    }).then(function () { S.cargando = null; });
    return S.cargando;
  }

  // ---------------- Planilla ----------------
  function filtradas() {
    return S.filas.filter(function (c) {
      if (c.anulado_en && !F.anulados) return false;
      if (F.sucursal && c.sucursal !== F.sucursal) return false;
      if (F.mes && String(c.fecha).slice(0, 7) !== F.mes) return false;
      if (F.concepto && c.concepto !== F.concepto) return false;
      return true;
    }).sort(function (a, b) { return a.fecha === b.fecha ? (a.sucursal < b.sucursal ? -1 : a.sucursal > b.sucursal ? 1 : (a.creado_en < b.creado_en ? -1 : 1)) : (a.fecha < b.fecha ? -1 : 1); });
  }
  function columnas(l) {
    var P = S.listas.productos || [];
    if (S.todos) return P;
    var usados = {}; l.forEach(function (c) { Object.keys(c.cantidades || {}).forEach(function (k) { usados[k] = 1; }); });
    var cols = P.filter(function (p) { return usados[p]; });
    Object.keys(usados).forEach(function (k) { if (cols.indexOf(k) < 0) cols.push(k); });   // códigos que ya no están en la lista
    return cols;
  }
  function render() {
    if (!$('view-stock') || $('view-stock').hidden) return;
    $('stk-aviso').hidden = !S.error; $('stk-aviso').textContent = S.error;
    ['stk-nuevo', 'stk-personal-btn', 'stk-listas-btn'].forEach(function (id) { $(id).style.display = puede() ? '' : 'none'; });
    llenarFiltros();
    // control del día: qué sucursales cargaron hoy
    var hoy = ahoraAR().fecha, hoyCargas = {};
    S.filas.forEach(function (c) { if (!c.anulado_en && c.fecha === hoy) hoyCargas[c.sucursal] = (hoyCargas[c.sucursal] || 0) + 1; });
    $('stk-hoy').innerHTML = '<span class="stk-hoy-t">Hoy ' + fF(hoy) + ':</span> ' + (S.listas.sucursales || []).map(function (s) {
      return '<span class="stk-chip ' + (hoyCargas[s] ? 'ok' : 'falta') + '" title="' + (hoyCargas[s] ? hoyCargas[s] + ' carga(s) hoy' : 'Todavía no cargó hoy') + '">' + (hoyCargas[s] ? '✓ ' : '· ') + esc(s) + '</span>';
    }).join('');
    var l = filtradas(), cols = columnas(l), varias = !F.sucursal;
    $('stk-count').textContent = l.length ? '· ' + l.length + ' carga' + (l.length === 1 ? '' : 's') : '';
    var head = '<tr><th>Fecha</th>' + (varias ? '<th>Sucursal</th>' : '') + '<th>Mercadería</th>' +
      cols.map(function (p) { return '<th class="num prod-tip" title="' + esc(tip(p)) + '">' + esc(p) + '</th>'; }).join('') + '<th>Cargó</th><th></th></tr>';
    var cuerpo = l.map(function (c) {
      var cerr = !abierto(c.fecha), mod = (c.historial || []).length;
      return '<tr class="day-row' + (c.anulado_en ? ' anulada' : '') + '" data-id="' + esc(c.id) + '"><td>' + fF(c.fecha) + '</td>' + (varias ? '<td>' + esc(c.sucursal) + '</td>' : '') +
        '<td>' + esc(c.concepto) + (c.observaciones ? ' <span title="' + esc(c.observaciones) + '">💬</span>' : '') + '</td>' +
        cols.map(function (p) { var v = (c.cantidades || {})[p]; return '<td class="num">' + (v ? ent(v) : '') + '</td>'; }).join('') +
        '<td class="stk-quien">' + esc(String(c.creado_por || '').replace(/^Legajo \d+ · /, '')) + '</td>' +
        '<td class="stk-marcas">' + (c.anulado_en ? '<span class="stk-tag anul" title="' + esc('Anulada: ' + c.motivo_anulacion) + '">Anulada</span>' : '') +
          (mod && !c.anulado_en ? '<span class="stk-tag mod" title="Tiene correcciones: abrila para ver el historial">✎ ' + mod + '</span>' : '') + (cerr ? '<span title="Día cerrado">🔒</span>' : '') + '</td></tr>';
    }).join('');
    // totales por mercadería
    var tot = {};
    l.filter(function (c) { return !c.anulado_en; }).forEach(function (c) { var t = tot[c.concepto] || (tot[c.concepto] = {}); Object.keys(c.cantidades || {}).forEach(function (k) { t[k] = (t[k] || 0) + Number(c.cantidades[k] || 0); }); });
    var pie = Object.keys(tot).map(function (k) {
      return '<tr class="stk-tot"><td' + (varias ? ' colspan="2"' : '') + '>Total</td><td>' + esc(k) + '</td>' + cols.map(function (p) { return '<td class="num">' + (tot[k][p] ? ent(tot[k][p]) : '') + '</td>'; }).join('') + '<td colspan="2"></td></tr>';
    }).join('');
    $('stk-tabla').innerHTML = '<thead>' + head + '</thead><tbody>' + (cuerpo || '<tr><td colspan="' + (cols.length + 5) + '" class="stk-vacio">' + (S.cargado ? 'No hay cargas con estos filtros.' : 'Cargando…') + '</td></tr>') + '</tbody>' + (pie ? '<tfoot>' + pie + '</tfoot>' : '');
    if (window.ProductosAnafer && window.ProductosAnafer.aplicar) window.ProductosAnafer.aplicar($('stk-tabla'));
    G.marcarFiltros && G.marcarFiltros();
  }
  function llenarFiltros() {
    var suc = $('stk-f-suc'), con = $('stk-f-con'), vs = suc.value, vc = con.value;
    suc.innerHTML = '<option value="">Todas</option>' + (S.listas.sucursales || []).map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('');
    con.innerHTML = '<option value="">Todas</option>' + (S.listas.conceptos || []).map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('');
    suc.value = vs; con.value = vc;
  }

  // ---------------- Ventana de una carga ----------------
  function abrir(id) {
    var c = id ? S.filas.find(function (x) { return x.id === id; }) : null;
    S.edit = c || { id: '', sucursal: F.sucursal || '', fecha: ahoraAR().fecha, concepto: (S.listas.conceptos || [])[0] || '', cantidades: {}, observaciones: '', historial: [] };
    var e = S.edit, ed = puede() && !e.anulado_en;
    $('stkm-title').textContent = c ? 'Stock · ' + e.sucursal + ' · ' + fF(e.fecha) + ' · ' + e.concepto : 'Nueva carga de stock';
    $('stkm-sub').innerHTML = c ? 'Cargó ' + esc(e.creado_por) + ' el ' + fFH(e.creado_en) + (abierto(e.fecha) ? '' : ' · <b>🔒 día cerrado</b>: para corregir hay que contar el motivo') +
      (e.anulado_en ? '<div class="ct-anul-txt">Anulada por ' + esc(e.anulado_por) + ': ' + esc(e.motivo_anulacion) + '</div>' : '') : 'Desde Gestión se puede cargar cualquier día; si el día está cerrado, contá el motivo.';
    $('stkm-suc').innerHTML = (S.listas.sucursales || []).map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('');
    $('stkm-con').innerHTML = (S.listas.conceptos || []).map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('');
    if (e.concepto && (S.listas.conceptos || []).indexOf(e.concepto) < 0) $('stkm-con').insertAdjacentHTML('beforeend', '<option>' + esc(e.concepto) + '</option>');
    $('stkm-suc').value = e.sucursal || (S.listas.sucursales || [])[0] || ''; $('stkm-fecha').value = e.fecha; $('stkm-con').value = e.concepto;
    $('stkm-fecha').max = ahoraAR().fecha;
    var prods = (S.listas.productos || []).slice(); Object.keys(e.cantidades || {}).forEach(function (k) { if (prods.indexOf(k) < 0) prods.push(k); });
    $('stkm-grid').innerHTML = prods.map(function (p) {
      var v = (e.cantidades || {})[p];
      return '<label class="stk-celda" title="' + esc(tip(p)) + '"><span>' + esc(p) + '</span><input type="text" inputmode="numeric" data-prod="' + esc(p) + '" value="' + (v ? v : '') + '"' + (ed ? '' : ' disabled') + '></label>';
    }).join('');
    $('stkm-obs').value = e.observaciones || ''; $('stkm-motivo').value = '';
    ['stkm-suc', 'stkm-fecha', 'stkm-con', 'stkm-obs'].forEach(function (k) { $(k).disabled = !ed; });
    $('stkm-save').style.display = ed ? '' : 'none'; $('stkm-anular').style.display = ed && c ? '' : 'none';
    $('stkm-msg').textContent = '';
    motivoVisible();
    var h = e.historial || [];
    $('stkm-hist').hidden = !h.length;
    $('stkm-hist').innerHTML = '<div class="ct-seg-tit">Historial</div>' + h.slice().reverse().map(function (x) {
      var antes = x.antes ? Object.keys(x.antes.cantidades || {}).map(function (k) { return k + ' ' + x.antes.cantidades[k]; }).join(' · ') : '';
      return '<div class="stk-h"><b>' + esc(x.accion || 'cambio') + '</b> · ' + fFH(x.en) + ' · ' + esc(x.por) + (x.motivo ? '<div>Motivo: ' + esc(x.motivo) + '</div>' : '') +
        (x.antes ? '<div class="stk-antes">Antes: ' + esc(fF(x.antes.fecha)) + ' · ' + esc(x.antes.concepto) + (antes ? ' · ' + esc(antes) : '') + '</div>' : '') + '</div>';
    }).join('');
    $('stk-overlay').classList.add('show');
  }
  function motivoVisible() {
    var e = S.edit; if (!e) return;
    var cerr = !abierto($('stkm-fecha').value) || (e.id && !abierto(e.fecha));
    $('stkm-motivo-f').hidden = !cerr || !puede() || !!e.anulado_en;
  }
  function cerrar() { $('stk-overlay').classList.remove('show'); S.edit = null; }
  function leerCantidades() {
    var o = {}, mal = '';
    Array.prototype.forEach.call($('stkm-grid').querySelectorAll('input[data-prod]'), function (i) {
      var t = String(i.value || '').trim().replace(/\./g, '');
      if (!t) return;
      if (!/^-?\d{1,6}$/.test(t)) { mal = mal || i.dataset.prod; return; }
      if (Number(t)) o[i.dataset.prod] = Number(t);
    });
    return { o: o, mal: mal };
  }
  function guardarModal() {
    var e = S.edit, msg = $('stkm-msg'), q = leerCantidades();
    msg.className = 'ct-msg mal';
    if (q.mal) { msg.textContent = 'Revisá ' + q.mal + ': tiene que ser un número entero.'; return; }
    if (!Object.keys(q.o).length) { msg.textContent = MOTIVOS.sin_cantidades; return; }
    var mot = String($('stkm-motivo').value || '').trim();
    if (!$('stkm-motivo-f').hidden && !mot) { msg.textContent = MOTIVOS.falta_motivo; $('stkm-motivo').focus(); return; }
    $('stkm-save').disabled = true; msg.className = 'ct-msg'; msg.textContent = 'Guardando…';
    Promise.resolve(sb().rpc('stock_guardar_gestion', { p_id: e.id || null, p_sucursal: $('stkm-suc').value, p_fecha: $('stkm-fecha').value, p_concepto: $('stkm-con').value,
      p_cantidades: q.o, p_obs: String($('stkm-obs').value || '').trim(), p_motivo: mot })).then(function (r) {
      $('stkm-save').disabled = false;
      var j = r && r.data;
      if (r && r.error) { msg.className = 'ct-msg mal'; msg.textContent = /stock_guardar_gestion/.test(r.error.message || '') ? 'Falta correr stock-sucursales.sql en Supabase.' : 'No se pudo guardar: ' + r.error.message; return; }
      if (!j || !j.ok) { msg.className = 'ct-msg mal'; msg.textContent = MOTIVOS[j && j.motivo] || 'No se pudo guardar.'; return; }
      toast(e.id ? '✓ Carga corregida (queda en el historial).' : '✓ Carga guardada.');
      cerrar(); cargar(true).then(render);
    });
  }
  function anular() {
    var e = S.edit; if (!e || !e.id) return;
    G.pedirMotivo('Anular la carga de stock', 'Queda registrada como anulada (no suma en los totales).', function (motivo) {
      Promise.resolve(sb().rpc('stock_anular_gestion', { p_id: e.id, p_motivo: motivo })).then(function (r) {
        var j = r && r.data;
        if (!j || !j.ok) { toast('No se pudo anular: ' + (MOTIVOS[j && j.motivo] || (r && r.error && r.error.message) || 'error'), 7000); return; }
        toast('Carga anulada.'); cerrar(); cargar(true).then(render);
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
        '<td><select class="stkp-suc"><option value="">— no carga —</option>' + sucs.map(function (s) { return '<option' + (e.stock_carga && e.stock_sucursal === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></td>' +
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
  function abrirListas() {
    ['productos', 'conceptos', 'sucursales'].forEach(function (k) { $('stkl-' + k).value = (S.listas[k] || []).join('\n'); });
    $('stkl-msg').textContent = ''; $('stkl-overlay').classList.add('show');
  }
  function guardarListas() {
    var nuevas = {};
    ['productos', 'conceptos', 'sucursales'].forEach(function (k) {
      var vistos = {};
      nuevas[k] = String($('stkl-' + k).value || '').split(/\n/).map(function (x) { return x.trim(); }).filter(function (x) { var n = x.toLowerCase(); if (!x || vistos[n]) return false; vistos[n] = 1; return true; });
    });
    if (!nuevas.productos.length || !nuevas.conceptos.length || !nuevas.sucursales.length) { $('stkl-msg').className = 'ct-msg mal'; $('stkl-msg').textContent = 'Ninguna lista puede quedar vacía.'; return; }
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
    var l = filtradas().filter(function (c) { return !c.anulado_en; }), cols = columnas(l);
    var q = function (v) { v = String(v == null ? '' : v); return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var filas = [['Fecha', 'Sucursal', 'Mercadería'].concat(cols, ['Observaciones', 'Cargó', 'Correcciones'])];
    l.forEach(function (c) { filas.push([String(c.fecha).split('-').reverse().join('/'), c.sucursal, c.concepto].concat(cols.map(function (p) { return (c.cantidades || {})[p] || ''; }), [c.observaciones, c.creado_por, (c.historial || []).length || ''])); });
    var blob = new Blob(['\ufeff' + filas.map(function (f) { return f.map(q).join(';'); }).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'stock-sucursales-' + (F.mes || ymd(new Date())) + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---------------- Arranque ----------------
  function armar() {
    if (!$('view-stock')) return;
    F.mes = ahoraAR().fecha.slice(0, 7); $('stk-f-mes').value = F.mes;
    $('stk-f-suc').addEventListener('change', function () { F.sucursal = this.value; render(); });
    $('stk-f-con').addEventListener('change', function () { F.concepto = this.value; render(); });
    $('stk-f-mes').addEventListener('change', function () { F.mes = this.value; render(); });
    $('stk-f-anul').addEventListener('change', function () { F.anulados = this.checked; render(); });
    $('stk-todos').addEventListener('change', function () { S.todos = this.checked; render(); });
    $('stk-tabla').addEventListener('click', function (e) { var tr = e.target.closest('tr[data-id]'); if (tr) abrir(tr.dataset.id); });
    $('stk-nuevo').addEventListener('click', function () { abrir(null); });
    $('stk-csv').addEventListener('click', csv);
    $('stkm-cancel').addEventListener('click', cerrar);
    $('stkm-save').addEventListener('click', guardarModal);
    $('stkm-anular').addEventListener('click', anular);
    $('stkm-fecha').addEventListener('change', motivoVisible);
    $('stk-personal-btn').addEventListener('click', abrirPersonal);
    $('stkp-cancel').addEventListener('click', function () { $('stkp-overlay').classList.remove('show'); });
    $('stkp-buscar').addEventListener('input', pintarPersonal);
    $('stkp-lista').addEventListener('change', function (e) { var tr = e.target.closest('tr[data-leg]'); if (tr) cambiarPersonal(tr); });
    $('stk-listas-btn').addEventListener('click', abrirListas);
    $('stkl-cancel').addEventListener('click', function () { $('stkl-overlay').classList.remove('show'); });
    $('stkl-save').addEventListener('click', guardarListas);
  }
  function mostrar() { render(); cargar().then(render); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', armar); else armar();
  window.StockSucursales = { mostrar: mostrar, recargar: function () { return cargar(true).then(render); }, _S: S };
  if ($('view-stock') && !$('view-stock').hidden) mostrar();
})();
