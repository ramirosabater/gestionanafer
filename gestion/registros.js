/* =====================================================================
   Gestión Anafer — REGISTROS EDITABLES (SGC-Dirección y Calidad)
   ---------------------------------------------------------------------
   Un mismo motor para planillas del SGC: cada registro (registros_def) trae
   su título, código, revisión, cláusula ISO y columnas; las filas
   (registros_filas) guardan los datos por columna. Desde la pantalla se
   cargan y corrigen las filas (con historial de lo que había antes) y, con
   permiso de edición, se cambian las columnas y las listas (⚙ Columnas),
   sin tocar código. Nada se borra: se anula con motivo.
   Usos: SGC · Dirección (pestaña sgc, seis registros con submenú) y
   Calidad › Reclamos a proveedores (recprov) y Análisis (analisis).
   Base: base-de-datos/registros.sql.
   ===================================================================== */
(function () {
  'use strict';
  var G = window.GestionAnafer;
  if (!G) return;
  var esc = G.esc;
  var DEF = {}, FILAS = {}, CARGANDO = {}, ERROR = '';
  var VISTA = {};   // por vista: { regs:[ids], actual, buscar, filtros:{k:v}, anio, anulados, celda }
  function $(id) { return document.getElementById(id); }
  function toast(m, ms) { G.showToast(m, ms); }
  function quien() { try { return (G.usuario && G.usuario()) || ''; } catch (e) { return ''; } }
  function puede(def) { return !!def && G.canEdit(def.permiso); }
  function hoyISO() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function fF(v) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : (v == null ? '' : String(v)); }
  function cols(def) { return (def.columnas || []).filter(function (c) { return c && c.k && !c.oculta; }); }
  function col(def, k) { return (def.columnas || []).find(function (c) { return c.k === k; }); }

  // ---------------- Cálculos ----------------
  // fecha de un texto: 2027-04-01, 01/04/2027 o 1/4/27
  function aFecha(v) {
    var s = String(v == null ? '' : v).trim(), m;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return new Date(+m[1], +m[2] - 1, +m[3]);
    if ((m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/.exec(s))) { var a = +m[3]; if (a < 100) a += 2000; return new Date(a, +m[2] - 1, +m[1]); }
    return null;
  }
  function valor(def, d, c) {
    if (!c) return '';
    if (c.tipo !== 'calc') return d[c.k] == null ? '' : d[c.k];
    var k = c.calc || {};
    if (k.op === 'mult') {
      var r = 1, ok = true;
      (k.de || []).forEach(function (x) { var n = Number(valor(def, d, col(def, x)) || d[x]); if (!(n > 0)) ok = false; r *= n; });
      return ok ? r : '';
    }
    if (k.op === 'nivel') {
      var n = Number(valor(def, d, col(def, k.de)));
      if (!(n > 0)) return '';
      var e = (k.escala || []).find(function (x) { return n >= x[0] && n <= x[1]; });
      return e ? e[2] : '';
    }
    if (k.op === 'dias') {
      var f = aFecha(d[k.de]); if (!f) return '';
      var h = aFecha(hoyISO());
      return Math.round((f - h) / 86400000);
    }
    return '';
  }
  function color(def, c, v) {
    if (!c || v === '' || v == null) return '';
    if (c.colores && c.colores[v]) return c.colores[v];
    if (c.tipo === 'calc' && c.calc && c.calc.op === 'nivel') { var e = (c.calc.escala || []).find(function (x) { return x[2] === v; }); return e ? e[3] || '' : ''; }
    if (c.tipo === 'calc' && c.calc && c.calc.op === 'mult') {
      var n = Number(v), niv = (def.columnas || []).find(function (x) { return x.tipo === 'calc' && x.calc && x.calc.op === 'nivel' && x.calc.de === c.k; });
      if (niv) { var e2 = (niv.calc.escala || []).find(function (x) { return n >= x[0] && n <= x[1]; }); return e2 ? e2[3] || '' : ''; }
    }
    if (c.tipo === 'calc' && c.calc && c.calc.op === 'dias') { var a = c.calc.aviso || 30; return v < 0 ? '#b91c1c' : v <= a ? '#b45309' : ''; }
    return '';
  }
  function formato(def, c, v, corto) {
    if (v === '' || v == null) return '';
    if (c.tipo === 'fecha') return esc(fF(v));
    if (c.tipo === 'calc' && c.calc && c.calc.op === 'dias') return v < 0 ? 'vencido hace ' + (-v) + ' d' : v + ' d';
    var t = String(v);
    if (corto && t.length > 140) return '<span title="' + esc(t) + '">' + esc(t.slice(0, 137)) + '…</span>';
    return esc(t).replace(/\n/g, '<br>');
  }
  function celda(def, c, d, corto) {
    var v = valor(def, d, c), co = color(def, c, v), h = formato(def, c, v, corto);
    if (!h) return '';
    return co ? '<span class="reg-tag" style="--c:' + co + '">' + h + '</span>' : h;
  }

  // ---------------- IDs correlativos ----------------
  function idRegex(formato) {
    var s = String(formato || '').replace(/[.*+?^${}()|[\]\\]/g, function (m) { return m === '{' || m === '}' ? m : '\\' + m; });
    var grupos = [];
    s = s.replace(/\{(AAAA|AA|N+)\}/g, function (_, g) { grupos.push(g); return g === 'AAAA' ? '(\\d{4})' : g === 'AA' ? '(\\d{2})' : '(\\d+)'; });
    return { re: new RegExp('^' + s + '$', 'i'), grupos: grupos };
  }
  function idPartes(formato, v) {
    var r = idRegex(formato), m = r.re.exec(String(v || '').trim());
    if (!m) return null;
    var o = { anio: null, n: 0 };
    r.grupos.forEach(function (g, i) { var x = Number(m[i + 1]); if (g === 'AAAA') o.anio = x; else if (g === 'AA') o.anio = 2000 + x; else o.n = x; });
    return o;
  }
  function siguienteId(def) {
    var c = (def.columnas || []).find(function (x) { return x.tipo === 'id'; });
    if (!c || !c.formato) return '';
    var anio = new Date().getFullYear(), conAnio = /\{AA(AA)?\}/.test(c.formato), max = 0;
    (FILAS[def.id] || []).forEach(function (f) {
      var p = idPartes(c.formato, (f.datos || {})[c.k]);
      if (p && (!conAnio || p.anio === anio) && p.n > max) max = p.n;
    });
    return c.formato.replace(/\{AAAA\}/g, String(anio)).replace(/\{AA\}/g, String(anio).slice(2)).replace(/\{(N+)\}/g, function (_, n) { return String(max + 1).padStart(n.length, '0'); });
  }
  function claveOrden(def, f) {
    var o = (def.opciones || {}).orden, c = o && col(def, o), v = c ? (f.datos || {})[o] : '';
    if (c && c.tipo === 'id') { var p = idPartes(c.formato, v); if (p) return [p.anio || 0, p.n]; }
    return [String(v || ''), f.creado_en || ''];
  }

  // ---------------- Datos ----------------
  function cargarDefs(ids) {
    var faltan = ids.filter(function (i) { return !DEF[i]; });
    if (!faltan.length) return Promise.resolve();
    return Promise.resolve(G.sb().from('registros_def').select('*').in('id', faltan)).then(function (r) {
      if (r.error) throw r.error;
      (r.data || []).forEach(function (d) { DEF[d.id] = d; });
      ERROR = '';
    }).catch(function (e) {
      var m = (e && e.message) || '';
      ERROR = /registros_def/.test(m) ? 'Falta correr base-de-datos/registros.sql en Supabase.' : 'No se pudieron leer los registros: ' + m;
    });
  }
  function cargarFilas(id, forzar) {
    if (FILAS[id] && !forzar) return Promise.resolve();
    if (CARGANDO[id]) return CARGANDO[id];
    var todas = [];
    function pagina(desde) {
      return Promise.resolve(G.sb().from('registros_filas').select('*').eq('registro', id).order('creado_en').range(desde, desde + 999)).then(function (r) {
        if (r.error) throw r.error;
        todas = todas.concat(r.data || []);
        return (r.data || []).length < 1000 ? todas : pagina(desde + 1000);
      });
    }
    CARGANDO[id] = pagina(0).then(function (l) { FILAS[id] = l; }).catch(function (e) { ERROR = 'No se pudieron leer las filas: ' + ((e && e.message) || ''); FILAS[id] = FILAS[id] || []; })
      .then(function () { CARGANDO[id] = null; });
    return CARGANDO[id];
  }

  // ---------------- Pantalla ----------------
  function filtradas(def, V) {
    var b = String(V.buscar || '').toLowerCase().trim(), ff = (def.opciones || {}).filtro_fecha;
    var l = (FILAS[def.id] || []).filter(function (f) {
      var d = f.datos || {};
      if (f.anulado_en && !V.anulados) return false;
      if (V.anio && ff && String(d[ff] || '').slice(0, 4) !== String(V.anio)) return false;
      for (var k in V.filtros) { if (V.filtros[k] !== '' && String(valor(def, d, col(def, k))) !== V.filtros[k]) return false; }
      if (V.celda && (String(d[V.celda.p]) !== String(V.celda.pv) || String(d[V.celda.i]) !== String(V.celda.iv))) return false;
      if (V.pendiente) { var pk = (def.opciones || {}).pendiente; if (pk && d[pk.k]) return false; }
      if (b) { var txt = cols(def).map(function (c) { return String(valor(def, d, c)); }).join(' ').toLowerCase(); if (txt.indexOf(b) < 0) return false; }
      return true;
    });
    var o = (def.opciones || {}).orden, oc = o && col(def, o), desc = oc && oc.tipo === 'fecha';
    l.sort(function (a, c) {
      var x = claveOrden(def, a), y = claveOrden(def, c);
      var r = x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0;
      return desc ? -r : r;
    });
    return l;
  }
  function render(vid) {
    var V = VISTA[vid], root = $(vid) && $(vid).querySelector('.reg-root');
    if (!V || !root) return;
    if (ERROR && !V.regs.some(function (i) { return DEF[i]; })) { root.innerHTML = '<div class="ct-aviso">' + esc(ERROR) + '</div>'; return; }
    var def = DEF[V.actual];
    if (!def) { root.innerHTML = '<p class="fm-hint">Cargando…</p>'; return; }
    var ed = puede(def), O = def.opciones || {}, todas = (FILAS[def.id] || []).filter(function (f) { return !f.anulado_en; });
    var l = FILAS[def.id] ? filtradas(def, V) : null;
    var tabs = V.regs.length > 1 ? '<div class="settings-tabs subtabs reg-tabs">' + V.regs.filter(function (i) { return DEF[i]; }).map(function (i) {
      return '<button class="stabbtn' + (i === V.actual ? ' active' : '') + '" data-reg-tab="' + esc(i) + '">' + esc(DEF[i].titulo) + ' <small>' + esc(DEF[i].codigo) + '</small></button>';
    }).join('') + '</div>' : '';
    var anios = [];
    if (O.filtro_fecha) todas.forEach(function (f) { var a = String((f.datos || {})[O.filtro_fecha] || '').slice(0, 4); if (/^\d{4}$/.test(a) && anios.indexOf(a) < 0) anios.push(a); });
    anios.sort().reverse();
    var resumen = (O.resumen || []).map(function (k) {
      var c = col(def, k); if (!c || c.oculta) return '';
      var cuenta = {};
      todas.forEach(function (f) { if (V.anio && O.filtro_fecha && String((f.datos || {})[O.filtro_fecha] || '').slice(0, 4) !== String(V.anio)) return; var v = String(valor(def, f.datos || {}, c)); if (v !== '') cuenta[v] = (cuenta[v] || 0) + 1; });
      var orden = (c.op || (c.calc && c.calc.escala ? c.calc.escala.map(function (e) { return e[2]; }) : [])).slice();
      Object.keys(cuenta).forEach(function (v) { if (orden.indexOf(v) < 0) orden.push(v); });
      return '<div class="reg-res"><span class="reg-res-t">' + esc(c.t) + '</span>' + orden.filter(function (v) { return cuenta[v]; }).map(function (v) {
        var co = color(def, c, v), act = V.filtros[k] === v;
        return '<button class="reg-chip' + (act ? ' activo' : '') + '" data-fk="' + esc(k) + '" data-fv="' + esc(v) + '"' + (co ? ' style="--c:' + co + '"' : '') + '>' + esc(v) + ' <b>' + cuenta[v] + '</b></button>';
      }).join('') + '</div>';
    }).join('');
    var matriz = [O.matriz, O.matriz2].filter(Boolean).map(function (m) { return pintarMatriz(def, m, V, todas); }).join('');
    var filtrosLista = (O.resumen || []).map(function (k) {
      var c = col(def, k); if (!c || c.oculta) return '';
      var vals = (c.op || (c.calc && c.calc.escala ? c.calc.escala.map(function (e) { return e[2]; }) : [])).slice();
      todas.forEach(function (f) { var v = String(valor(def, f.datos || {}, c)); if (v && vals.indexOf(v) < 0) vals.push(v); });
      return '<label class="fbar-f"><span>' + esc(c.t) + '</span><select class="scope-select" data-filtro="' + esc(k) + '"><option value="">Todos</option>' + vals.map(function (v) { return '<option' + (V.filtros[k] === v ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('') + '</select></label>';
    }).join('');
    var tcols = cols(def).filter(function (c) { return c.tabla; });
    var MAX = V.todo ? 100000 : 300;
    var cuerpo = l === null ? '<tr><td colspan="' + (tcols.length + 1) + '" class="stk-vacio">Cargando…</td></tr>'
      : !l.length ? '<tr><td colspan="' + (tcols.length + 1) + '" class="stk-vacio">' + (todas.length ? 'No hay filas con esos filtros.' : 'Todavía no hay nada cargado.' + (ed ? ' Tocá <b>+ Nuevo</b>.' : '')) + '</td></tr>'
      : l.slice(0, MAX).map(function (f) {
        var d = f.datos || {}, pk = O.pendiente, pend = pk && !d[pk.k];
        return '<tr class="day-row' + (f.anulado_en ? ' anulada' : '') + '" data-fila="' + esc(f.id) + '">' + tcols.map(function (c) { return '<td class="' + (c.tipo === 'largo' ? 'reg-largo' : c.tipo === 'id' || c.tipo === 'fecha' ? 'reg-nw' : '') + '">' + celda(def, c, d, true) + '</td>'; }).join('') +
          '<td class="stk-marcas">' + (f.anulado_en ? '<span class="stk-tag anul" title="' + esc(f.motivo_anulacion || '') + '">Anulado</span>' : '') + ((f.historial || []).length ? '<span class="stk-tag mod" title="Tiene cambios: abrilo para ver el historial">✎ ' + f.historial.length + '</span>' : '') + (pend && !f.anulado_en ? '<span class="stk-tag pend">' + esc(pk.texto || 'Pendiente') + '</span>' : '') + '</td></tr>';
      }).join('') + (l.length > MAX ? '<tr><td colspan="' + (tcols.length + 1) + '"><button class="btn" data-reg-todo="1">Ver las ' + l.length + ' filas</button></td></tr>' : '');
    var pendientes = O.pendiente ? todas.filter(function (f) { return !(f.datos || {})[O.pendiente.k]; }).length : 0;
    root.innerHTML = tabs +
      '<div class="reg-head"><div><h3>' + esc(def.titulo) + ' <span class="prov-count">' + esc(def.codigo) + (def.revision ? ' · Rev. ' + esc(def.revision) : '') + (l ? ' · ' + l.length + (l.length === 1 ? ' fila' : ' filas') : '') + '</span></h3>' +
        (def.norma ? '<div class="reg-norma">ISO 9001:2026 · ' + esc(def.norma) + '</div>' : '') + (def.descripcion ? '<div class="reg-desc">' + esc(def.descripcion) + '</div>' : '') + '</div>' +
        '<div class="cal-acciones">' + (ed ? '<button class="btn" data-reg-cols="1" title="Cambiar título, código, revisión, columnas y listas">⚙ Columnas</button>' : '') +
          '<button class="btn" data-reg-csv="1">⬇ CSV</button>' + (ed ? '<button class="btn primary" data-reg-nuevo="1">+ Nuevo</button>' : '') + '</div></div>' +
      (ERROR ? '<div class="ct-aviso">' + esc(ERROR) + '</div>' : '') +
      (resumen || matriz ? '<div class="reg-resumen">' + resumen + matriz + '</div>' : '') +
      '<div class="fbar">' +
        '<label class="fbar-f reg-buscar"><span>Buscar</span><input type="search" class="prov-search" data-reg-buscar="1" value="' + esc(V.buscar || '') + '" placeholder="Cualquier texto"></label>' +
        (anios.length ? '<label class="fbar-f"><span>Año</span><select class="scope-select" data-reg-anio="1"><option value="">Todos</option>' + anios.map(function (a) { return '<option' + (String(V.anio) === a ? ' selected' : '') + '>' + a + '</option>'; }).join('') + '</select></label>' : '') +
        filtrosLista +
        (O.pendiente ? '<label class="fbar-f stk-chk"><input type="checkbox" data-reg-pend="1"' + (V.pendiente ? ' checked' : '') + '> ' + esc(O.pendiente.texto || 'Pendientes') + ' (' + pendientes + ')</label>' : '') +
        '<label class="fbar-f stk-chk"><input type="checkbox" data-reg-anul="1"' + (V.anulados ? ' checked' : '') + '> Ver anulados</label>' +
        (V.celda ? '<button class="btn" data-reg-sincelda="1">✕ Quitar el filtro de la matriz</button>' : '') +
      '</div>' +
      '<div class="day-wrap cal-wrap reg-wrap"><table class="day-table reg-table"><thead><tr>' + tcols.map(function (c) { return '<th>' + esc(c.t) + '</th>'; }).join('') + '<th></th></tr></thead><tbody>' + cuerpo + '</tbody></table></div>' +
      '<div class="cq-nota">ⓘ Tocá una fila para ver todo y corregirla: cada cambio guarda lo que había antes (✎). Nada se borra: se anula con el motivo.' + (ed ? ' Con <b>⚙ Columnas</b> se cambian los títulos, las columnas y las opciones de las listas, por ejemplo al revisarlo con la Dirección.' : '') + '</div>';
    G.marcarFiltros && G.marcarFiltros();
  }
  function pintarMatriz(def, m, V, todas) {
    var cuenta = {}, total = 0;
    todas.forEach(function (f) { var d = f.datos || {}, p = Number(d[m.p]), i = Number(d[m.i]); if (p >= 1 && p <= 5 && i >= 1 && i <= 5) { cuenta[p + '|' + i] = (cuenta[p + '|' + i] || 0) + 1; total++; } });
    if (!total) return '';
    var niv = (def.columnas || []).find(function (x) { return x.tipo === 'calc' && x.calc && x.calc.op === 'nivel'; });
    var h = '<div class="reg-matriz"><div class="reg-res-t">' + esc(m.titulo || 'Matriz') + ' · P (filas) × I (columnas)</div><table><tr><th></th>' + [1, 2, 3, 4, 5].map(function (i) { return '<th>' + i + '</th>'; }).join('') + '</tr>';
    for (var p = 5; p >= 1; p--) {
      h += '<tr><th>' + p + '</th>';
      for (var i = 1; i <= 5; i++) {
        var n = cuenta[p + '|' + i] || 0, e = niv ? (niv.calc.escala || []).find(function (x) { return p * i >= x[0] && p * i <= x[1]; }) : null;
        var act = V.celda && V.celda.p === m.p && String(V.celda.pv) === String(p) && String(V.celda.iv) === String(i);
        h += '<td style="--c:' + (e && e[3] ? e[3] : '#94a3b8') + '" class="' + (n ? 'con' : '') + (act ? ' activo' : '') + '"' + (n ? ' data-mp="' + esc(m.p) + '" data-mi="' + esc(m.i) + '" data-pv="' + p + '" data-iv="' + i + '" title="P ' + p + ' × I ' + i + ' = ' + (p * i) + '"' : '') + '>' + (n || '') + '</td>';
      }
      h += '</tr>';
    }
    return h + '</table></div>';
  }

  // ---------------- Ficha (alta / corrección) ----------------
  var EDIT = null;
  function overlay() {
    if ($('reg-overlay')) return;
    document.body.insertAdjacentHTML('beforeend',
      '<div class="overlay" id="reg-overlay"><div class="modal wide modal-lg"><h3 id="reg-m-titulo"></h3><div class="sub" id="reg-m-sub"></div>' +
      '<div class="modal-scroll-body"><div class="reg-form" id="reg-m-form"></div><div id="reg-m-hist"></div><div class="ct-msg" id="reg-m-msg"></div></div>' +
      '<div class="modal-actions"><div class="left"><button class="btn" id="reg-m-cancel">Cancelar</button><button class="btn" id="reg-m-anular" style="color:var(--danger);">Anular</button></div><button class="btn primary" id="reg-m-save">Guardar</button></div></div></div>' +
      '<div class="overlay" id="regc-overlay"><div class="modal wide modal-lg"><h3>Columnas del registro</h3><div class="sub">Cambiá lo que haga falta y guardá. Quitar una columna solo la oculta: lo que ya estaba cargado no se pierde.</div>' +
      '<div class="modal-scroll-body"><div class="reg-form" id="regc-def"></div><div id="regc-cols"></div><button class="btn" id="regc-add">+ Agregar columna</button><div class="ct-msg" id="regc-msg"></div></div>' +
      '<div class="modal-actions"><div class="left"><button class="btn" id="regc-cancel">Cancelar</button></div><button class="btn primary" id="regc-save">Guardar columnas</button></div></div></div>');
    $('reg-m-cancel').addEventListener('click', function () { $('reg-overlay').classList.remove('show'); EDIT = null; });
    $('reg-m-save').addEventListener('click', guardar);
    $('reg-m-anular').addEventListener('click', anular);
    $('reg-m-form').addEventListener('input', recalcular);
    $('regc-cancel').addEventListener('click', function () { $('regc-overlay').classList.remove('show'); });
    $('regc-save').addEventListener('click', guardarCols);
    $('regc-add').addEventListener('click', function () { COLS.push({ k: '', t: 'Nueva columna', tipo: 'texto', tabla: false, nueva: true }); pintarCols(); });
    $('regc-cols').addEventListener('click', clickCols);
    $('regc-cols').addEventListener('input', inputCols);
    $('regc-cols').addEventListener('change', inputCols);
  }
  function campo(def, c, d, ed) {
    var v = d[c.k] == null ? '' : d[c.k], dis = ed ? '' : ' disabled', id = 'reg-f-' + c.k;
    var lab = '<label for="' + id + '">' + esc(c.t) + (c.oblig ? ' *' : '') + '</label>';
    if (c.tipo === 'calc') return '<div class="field"><label>' + esc(c.t) + '</label><div class="reg-calc" data-calc="' + esc(c.k) + '">' + (celda(def, c, d) || '—') + '</div></div>';
    if (c.tipo === 'largo') return '<div class="field reg-full">' + lab + '<textarea id="' + id + '" data-k="' + esc(c.k) + '" rows="3"' + dis + '>' + esc(v) + '</textarea></div>';
    if (c.tipo === 'fecha') return '<div class="field">' + lab + '<input type="date" id="' + id + '" data-k="' + esc(c.k) + '" value="' + esc(/^\d{4}-\d{2}-\d{2}/.test(String(v)) ? String(v).slice(0, 10) : '') + '"' + dis + '>' + (v && !/^\d{4}-\d{2}-\d{2}/.test(String(v)) ? '<small class="fm-hint">Estaba como “' + esc(v) + '”</small>' : '') + '</div>';
    if (c.tipo === 'numero') return '<div class="field">' + lab + '<input type="number" step="any" id="' + id + '" data-k="' + esc(c.k) + '" value="' + esc(v) + '"' + dis + '></div>';
    if (c.tipo === 'lista' && !c.libre) {
      var op = (c.op || []).slice(); if (v !== '' && op.indexOf(String(v)) < 0) op.push(String(v));
      return '<div class="field">' + lab + '<select id="' + id + '" data-k="' + esc(c.k) + '"' + dis + '><option value="">—</option>' + op.map(function (o) { return '<option' + (String(v) === o ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select></div>';
    }
    if (c.tipo === 'lista') {
      var sug = (c.op || []).slice();
      (FILAS[def.id] || []).forEach(function (f) { var x = (f.datos || {})[c.k]; if (x && sug.indexOf(String(x)) < 0) sug.push(String(x)); });
      return '<div class="field">' + lab + '<input type="text" id="' + id + '" data-k="' + esc(c.k) + '" list="' + id + '-l" value="' + esc(v) + '"' + dis + ' placeholder="Elegí o escribí"><datalist id="' + id + '-l">' + sug.map(function (o) { return '<option value="' + esc(o) + '">'; }).join('') + '</datalist></div>';
    }
    return '<div class="field">' + lab + '<input type="text" id="' + id + '" data-k="' + esc(c.k) + '" value="' + esc(v) + '"' + dis + '></div>';
  }
  function abrir(vid, filaId) {
    overlay();
    var def = DEF[VISTA[vid].actual], f = filaId ? (FILAS[def.id] || []).find(function (x) { return x.id === filaId; }) : null;
    var d = f ? Object.assign({}, f.datos) : {}, ed = puede(def) && !(f && f.anulado_en);
    if (!f) { cols(def).forEach(function (c) { if (c.tipo === 'id') d[c.k] = siguienteId(def); if (c.tipo === 'fecha' && c.oblig) d[c.k] = hoyISO(); }); }
    EDIT = { vid: vid, def: def, fila: f };
    $('reg-m-titulo').textContent = (f ? '' : 'Nuevo · ') + def.titulo + ' (' + def.codigo + ')';
    $('reg-m-sub').innerHTML = f ? 'Cargado por ' + esc(f.creado_por || '—') + ' el ' + esc(fF(String(f.creado_en || '').slice(0, 10))) + (f.actualizado_en ? ' · último cambio ' + esc(fF(String(f.actualizado_en).slice(0, 10))) + ' (' + esc(f.actualizado_por || '') + ')' : '') +
      (f && f.anulado_en ? '<div class="ct-anul-txt">Anulado por ' + esc(f.anulado_por || '') + ': ' + esc(f.motivo_anulacion || '') + '</div>' : '') : esc(def.descripcion || '');
    $('reg-m-form').innerHTML = cols(def).map(function (c) { return campo(def, c, d, ed); }).join('');
    var h = (f && f.historial) || [];
    $('reg-m-hist').innerHTML = h.length ? '<div class="ct-seg-tit">Historial de cambios</div>' + h.slice().reverse().map(function (x) {
      var dif = Object.keys(x.antes || {}).filter(function (k) { return JSON.stringify((x.antes || {})[k]) !== JSON.stringify((f.datos || {})[k]); });
      return '<div class="stk-h"><b>' + esc(fF(String(x.en || '').slice(0, 10))) + '</b> · ' + esc(x.por || '') + (dif.length ? '<div class="stk-antes">Antes: ' + dif.slice(0, 6).map(function (k) { var c = col(def, k); return esc(c ? c.t : k) + ': “' + esc(String((x.antes || {})[k] || '').slice(0, 120)) + '”'; }).join(' · ') + '</div>' : '') + '</div>';
    }).join('') : '';
    $('reg-m-save').style.display = ed ? '' : 'none';
    $('reg-m-anular').style.display = ed && f ? '' : 'none';
    $('reg-m-msg').textContent = '';
    $('reg-overlay').classList.add('show');
  }
  function leer() {
    var d = Object.assign({}, EDIT.fila ? EDIT.fila.datos : {});
    Array.prototype.forEach.call($('reg-m-form').querySelectorAll('[data-k]'), function (i) {
      var v = String(i.value || '').trim();
      var c = col(EDIT.def, i.dataset.k);
      if (c && c.tipo === 'fecha' && !v && d[c.k] && !/^\d{4}-\d{2}-\d{2}/.test(String(d[c.k]))) return;   // conserva un texto viejo ("Mensual")
      if (c && c.tipo === 'numero' && v !== '') v = Number(v);
      if (v === '') delete d[i.dataset.k]; else d[i.dataset.k] = v;
    });
    return d;
  }
  function recalcular() {
    if (!EDIT) return;
    var d = leer();
    Array.prototype.forEach.call($('reg-m-form').querySelectorAll('[data-calc]'), function (el) { el.innerHTML = celda(EDIT.def, col(EDIT.def, el.dataset.calc), d) || '—'; });
  }
  function guardar() {
    var e = EDIT, d = leer(), msg = $('reg-m-msg'), def = e.def;
    var falta = cols(def).filter(function (c) { return c.oblig && c.tipo !== 'calc' && (d[c.k] == null || d[c.k] === ''); });
    msg.className = 'ct-msg mal';
    if (falta.length) { msg.textContent = 'Completá: ' + falta.map(function (c) { return c.t; }).join(', ') + '.'; return; }
    var cid = cols(def).find(function (c) { return c.tipo === 'id'; });
    if (cid && d[cid.k] && (FILAS[def.id] || []).some(function (f) { return f.id !== (e.fila && e.fila.id) && !f.anulado_en && String((f.datos || {})[cid.k]).toLowerCase() === String(d[cid.k]).toLowerCase(); })) { msg.textContent = 'Ya hay otra fila con ' + cid.t + ' “' + d[cid.k] + '”.'; return; }
    $('reg-m-save').disabled = true; msg.className = 'ct-msg'; msg.textContent = 'Guardando…';
    var sb = G.sb(), q;
    if (e.fila) q = sb.from('registros_filas').update({ datos: d, actualizado_por: quien() }).eq('id', e.fila.id);
    else q = sb.from('registros_filas').insert({ id: 'reg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), registro: def.id, datos: d, creado_por: quien() });
    Promise.resolve(q).then(function (r) {
      $('reg-m-save').disabled = false;
      if (r && r.error) { msg.className = 'ct-msg mal'; msg.textContent = 'No se pudo guardar: ' + r.error.message; return; }
      $('reg-overlay').classList.remove('show'); EDIT = null;
      toast(e.fila ? '✓ Cambios guardados (queda en el historial).' : '✓ Cargado.');
      cargarFilas(def.id, true).then(function () { render(e.vid); });
    });
  }
  function anular() {
    var e = EDIT; if (!e || !e.fila) return;
    G.pedirMotivo('Anular la fila', 'Queda registrada como anulada y deja de contar.', function (motivo) {
      Promise.resolve(G.sb().from('registros_filas').update({ anulado_en: new Date().toISOString(), anulado_por: quien(), motivo_anulacion: motivo }).eq('id', e.fila.id)).then(function (r) {
        if (r && r.error) { toast('No se pudo anular: ' + r.error.message, 6000); return; }
        $('reg-overlay').classList.remove('show'); EDIT = null; toast('Anulado.');
        cargarFilas(e.def.id, true).then(function () { render(e.vid); });
      });
    });
  }

  // ---------------- ⚙ Columnas (editar la definición) ----------------
  var COLS = [], CDEF = null, CVID = null;
  var TIPOS = [['texto', 'Texto corto'], ['largo', 'Texto largo'], ['fecha', 'Fecha'], ['numero', 'Número'], ['lista', 'Lista'], ['id', 'Número de registro (automático)']];
  function abrirCols(vid) {
    overlay();
    CVID = vid; CDEF = DEF[VISTA[vid].actual];
    COLS = JSON.parse(JSON.stringify(CDEF.columnas || []));
    $('regc-def').innerHTML = [['titulo', 'Título'], ['codigo', 'Código'], ['revision', 'Revisión'], ['norma', 'Cláusula ISO 9001:2026']].map(function (x) {
      return '<div class="field"><label>' + x[1] + '</label><input type="text" data-def="' + x[0] + '" value="' + esc(CDEF[x[0]] || '') + '"></div>';
    }).join('') + '<div class="field reg-full"><label>Descripción</label><textarea data-def="descripcion" rows="2">' + esc(CDEF.descripcion || '') + '</textarea></div>';
    $('regc-msg').textContent = '';
    pintarCols();
    $('regc-overlay').classList.add('show');
  }
  function pintarCols() {
    $('regc-cols').innerHTML = '<table class="day-table reg-cols"><thead><tr><th></th><th>Título</th><th>Tipo</th><th>Opciones de la lista (una por renglón)</th><th>En el listado</th><th>Obligatoria</th><th></th></tr></thead><tbody>' + COLS.map(function (c, i) {
      var calc = c.tipo === 'calc';
      return '<tr data-i="' + i + '" class="' + (c.oculta ? 'anulada' : '') + '"><td class="reg-mover"><button class="btn" data-mov="-1" title="Subir">↑</button><button class="btn" data-mov="1" title="Bajar">↓</button></td>' +
        '<td><input type="text" data-c="t" value="' + esc(c.t) + '"></td>' +
        '<td>' + (calc ? '<span class="fm-hint" title="Se calcula solo">Cálculo automático</span>' : '<select data-c="tipo">' + TIPOS.map(function (t) { return '<option value="' + t[0] + '"' + (c.tipo === t[0] ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select>' +
          (c.tipo === 'id' ? '<input type="text" data-c="formato" value="' + esc(c.formato || '') + '" title="{AAAA} año, {AA} año corto, {N} / {NN} / {NNN} número" placeholder="Ej: RSG-{AAAA}-{NN}">' : '') +
          (c.tipo === 'lista' ? '<label class="reg-libre"><input type="checkbox" data-c="libre"' + (c.libre ? ' checked' : '') + '> admite otros valores</label>' : '')) + '</td>' +
        '<td>' + (c.tipo === 'lista' ? '<textarea data-c="op" rows="3">' + esc((c.op || []).join('\n')) + '</textarea>' : '') + '</td>' +
        '<td><input type="checkbox" data-c="tabla"' + (c.tabla ? ' checked' : '') + '></td>' +
        '<td>' + (calc ? '' : '<input type="checkbox" data-c="oblig"' + (c.oblig ? ' checked' : '') + '>') + '</td>' +
        '<td><button class="btn" data-quitar="1">' + (c.oculta ? 'Volver a mostrar' : 'Quitar') + '</button></td></tr>';
    }).join('') + '</tbody></table>';
  }
  function inputCols(ev) {
    var tr = ev.target.closest('tr[data-i]'), k = ev.target.dataset.c; if (!tr || !k) return;
    var c = COLS[+tr.dataset.i];
    if (k === 'op') c.op = String(ev.target.value || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
    else if (ev.target.type === 'checkbox') c[k] = ev.target.checked;
    else c[k] = ev.target.value;
    if (k === 'tipo' && ev.type === 'change') { if (c.tipo === 'lista' && !c.op) c.op = []; pintarCols(); }
  }
  function clickCols(ev) {
    var b = ev.target.closest('button'), tr = ev.target.closest('tr[data-i]'); if (!b || !tr) return;
    var i = +tr.dataset.i;
    if (b.dataset.mov) { var j = i + Number(b.dataset.mov); if (j < 0 || j >= COLS.length) return; var x = COLS[i]; COLS[i] = COLS[j]; COLS[j] = x; pintarCols(); }
    else if (b.dataset.quitar) {
      if (COLS[i].nueva) COLS.splice(i, 1); else COLS[i].oculta = !COLS[i].oculta;
      pintarCols();
    }
  }
  function clave(t, usadas) {
    var b = String(t || 'col').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'col', k = b, n = 2;
    while (usadas[k]) k = b + '_' + n++;
    usadas[k] = 1; return k;
  }
  function guardarCols() {
    var msg = $('regc-msg'), usadas = {};
    COLS.forEach(function (c) { if (c.k) usadas[c.k] = 1; });
    var mal = COLS.find(function (c) { return !String(c.t || '').trim(); });
    if (mal) { msg.className = 'ct-msg mal'; msg.textContent = 'Todas las columnas necesitan título.'; return; }
    var lista = COLS.find(function (c) { return c.tipo === 'lista' && !c.oculta && !c.libre && !(c.op || []).length; });
    if (lista) { msg.className = 'ct-msg mal'; msg.textContent = 'La lista “' + lista.t + '” no tiene opciones (o tildá “admite otros valores”).'; return; }
    var nuevas = COLS.map(function (c) { var o = Object.assign({}, c); if (!o.k) o.k = clave(o.t, usadas); delete o.nueva; o.t = String(o.t).trim(); return o; });
    var cambios = { columnas: nuevas, actualizado: new Date().toISOString(), actualizado_por: quien() };
    Array.prototype.forEach.call($('regc-def').querySelectorAll('[data-def]'), function (i) { cambios[i.dataset.def] = String(i.value || '').trim(); });
    msg.className = 'ct-msg'; msg.textContent = 'Guardando…';
    Promise.resolve(G.sb().from('registros_def').update(cambios).eq('id', CDEF.id)).then(function (r) {
      if (r && r.error) { msg.className = 'ct-msg mal'; msg.textContent = 'No se pudo guardar: ' + r.error.message; return; }
      Object.assign(CDEF, cambios);
      $('regc-overlay').classList.remove('show'); toast('✓ Columnas guardadas.');
      render(CVID);
    });
  }

  // ---------------- CSV ----------------
  function csv(vid) {
    var V = VISTA[vid], def = DEF[V.actual]; if (!def) return;
    var q = function (v) { v = String(v == null ? '' : v); return /[";\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var cs = cols(def), filas = [cs.map(function (c) { return c.t; })];
    filtradas(def, V).forEach(function (f) { filas.push(cs.map(function (c) { var v = valor(def, f.datos || {}, c); return c.tipo === 'fecha' ? fF(v) : v; })); });
    var blob = new Blob(['\ufeff' + filas.map(function (f) { return f.map(q).join(';'); }).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = (def.codigo || def.id) + '-' + def.titulo.replace(/[^A-Za-z0-9]+/g, '-') + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---------------- Arranque ----------------
  function armarVista(vid) {
    var el = $(vid); if (!el || el.dataset.regArmado) return;
    el.dataset.regArmado = '1';
    el.addEventListener('click', function (ev) {
      var V = VISTA[vid], t = ev.target;
      var b = t.closest('[data-reg-tab]'); if (b) { V.actual = b.dataset.regTab; V.filtros = {}; V.celda = null; V.anio = ''; V.todo = false; render(vid); cargarFilas(V.actual).then(function () { render(vid); }); return; }
      if (t.closest('[data-reg-nuevo]')) { abrir(vid, null); return; }
      if (t.closest('[data-reg-cols]')) { abrirCols(vid); return; }
      if (t.closest('[data-reg-csv]')) { csv(vid); return; }
      if (t.closest('[data-reg-todo]')) { V.todo = true; render(vid); return; }
      if (t.closest('[data-reg-sincelda]')) { V.celda = null; render(vid); return; }
      var ch = t.closest('[data-fk]'); if (ch) { V.filtros[ch.dataset.fk] = V.filtros[ch.dataset.fk] === ch.dataset.fv ? '' : ch.dataset.fv; render(vid); return; }
      var mc = t.closest('[data-mp]'); if (mc) { var nuevo = { p: mc.dataset.mp, i: mc.dataset.mi, pv: mc.dataset.pv, iv: mc.dataset.iv }; V.celda = V.celda && V.celda.p === nuevo.p && V.celda.pv === nuevo.pv && V.celda.iv === nuevo.iv ? null : nuevo; render(vid); return; }
      var tr = t.closest('tr[data-fila]'); if (tr) abrir(vid, tr.dataset.fila);
    });
    el.addEventListener('change', function (ev) {
      var V = VISTA[vid], t = ev.target;
      if (t.dataset.filtro) { V.filtros[t.dataset.filtro] = t.value; render(vid); }
      else if (t.dataset.regAnio) { V.anio = t.value; render(vid); }
      else if (t.dataset.regAnul) { V.anulados = t.checked; render(vid); }
      else if (t.dataset.regPend) { V.pendiente = t.checked; render(vid); }
    });
    el.addEventListener('input', function (ev) {
      if (!ev.target.dataset.regBuscar) return;
      var V = VISTA[vid], pos = ev.target.selectionStart;
      V.buscar = ev.target.value; clearTimeout(V.timer);
      V.timer = setTimeout(function () { render(vid); var i = $(vid).querySelector('[data-reg-buscar]'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (e) { /* nada */ } } }, 250);
    });
  }
  // vid = id del contenedor de la vista (con un .reg-root adentro); regs = ids de registros o un grupo ('sgc')
  function mostrar(vid, regs) {
    armarVista(vid);
    var V = VISTA[vid] = VISTA[vid] || { regs: [], actual: '', buscar: '', filtros: {}, anio: '', anulados: false };
    var porGrupo = typeof regs === 'string';
    var primero = porGrupo ? Promise.resolve(G.sb().from('registros_def').select('*').eq('grupo', regs).order('orden')).then(function (r) {
      if (r.error) throw r.error;
      (r.data || []).forEach(function (d) { DEF[d.id] = d; });
      V.regs = (r.data || []).map(function (d) { return d.id; });
    }).catch(function (e) { var m = (e && e.message) || ''; ERROR = /registros_def/.test(m) ? 'Falta correr base-de-datos/registros.sql en Supabase.' : 'No se pudieron leer los registros: ' + m; })
      : (V.regs = regs, cargarDefs(regs));
    render(vid);
    return Promise.resolve(primero).then(function () {
      if (!V.actual || V.regs.indexOf(V.actual) < 0) V.actual = V.regs[0] || '';
      render(vid);
      return V.actual ? cargarFilas(V.actual, true) : null;
    }).then(function () { render(vid); });
  }
  window.Registros = { mostrar: mostrar, _render: render, _DEF: DEF, _FILAS: FILAS, _valor: valor, _siguienteId: siguienteId };
})();
