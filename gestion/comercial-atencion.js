/* =====================================================================
   Tablero comercial · Atención al cliente
   ---------------------------------------------------------------------
   Dos cuadros del tablero de control de la oficina comercial:
   * Dispenser FC: sale solo de la facturación (productos 32 venta de
     máquina F/C, 36 y 63 canillas y repuestos, 37 servicio técnico). Si un
     mes no tiene facturación cargada, usa lo importado de la planilla.
     "Pedido serv. téc." se carga a mano.
   * Llamadas del sistema: DP, RS, BP, NPR y pedidos por llamada, redes,
     email y WhatsApp. Se cargan a mano, un mes a la vez.
   Tabla: comercial_atencion_mes (base-de-datos/comercial-atencion.sql).
   La página llama a AtencionComercial.cargar(ctx) al leer los datos y a
   AtencionComercial.render(ctx) cada vez que cambian los filtros.
   ===================================================================== */
(function () {
  'use strict';
  var MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  var MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  // Productos de Dispenser FC (código → grupo). Las descripciones son las de productos.js.
  var DFC = { '32': 'venta', '36': 'repuestos', '63': 'repuestos', '37': 'servicios' };
  var LLAMADAS = [
    { k: 'll_dp', l: 'DP', t: 'Disconformidad producto' }, { k: 'll_rs', l: 'RS', t: 'Reclamo servicio' }, { k: 'll_bp', l: 'BP', t: 'Bidón pinchado' }, { k: 'll_npr', l: 'NPR', t: 'No pasó repartidor' },
    { k: 'll_pp_llamada', l: 'PP llamada', t: 'Pedidos por llamada' }, { k: 'll_pp_redes', l: 'PP redes', t: 'Pedidos por redes sociales' },
    { k: 'll_pp_email', l: 'PP email', t: 'Pedidos por email' }, { k: 'll_pp_wpp', l: 'PP WhatsApp', t: 'Pedidos por WhatsApp' },
  ];
  var S = { filas: [], error: '', ctx: null, serv: {}, llam: {} };   // del registro de contactos, por mes ('2026-11'): serv = pedidos de servicio técnico; llam = llamadas del sistema
  var CANAL_PP = { llamada: 'll_pp_llamada', redes: 'll_pp_redes', email: 'll_pp_email', whatsapp: 'll_pp_wpp' };
  // Un contacto del registro, en los códigos del sistema de ventas:
  // NPR no pasó repartidor · BP bidón pinchado · DP disconformidad producto
  // (los reclamos que pasaron a Calidad) · RS el resto de los reclamos ·
  // PP pedidos según el canal.
  function codigoLlamada(c) {
    if (c.tipo === 'reclamo') {
      var m = String(c.motivo || '').toLowerCase();
      if (/no pas[oó] (el )?repartidor/.test(m)) return 'll_npr';
      if (/pinchad/.test(m)) return 'll_bp';
      if (c.reclamo_id) return 'll_dp';
      return 'll_rs';
    }
    if (c.tipo === 'pedido') return CANAL_PP[c.canal] || '';
    return '';
  }

  function norm(t) { return String(t == null ? '' : t).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim(); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function n(v) { return Number(v) || 0; }
  function ent(v) { return Math.round(n(v)).toLocaleString('es-AR'); }
  function plata(v) { return '$' + Math.round(n(v)).toLocaleString('es-AR'); }
  function $(id) { return document.getElementById(id); }

  // Código de producto de una fila de facturación: por la clave, o por la
  // descripción / abreviatura de la lista de productos.
  var porNombre = null;
  function codigoDe(clave, producto) {
    var c = String(clave == null ? '' : clave).trim().replace(/^0+(?=\d)/, '');
    if (DFC[c]) return c;
    if (!porNombre) {
      porNombre = {};
      var L = (window.ProductosAnafer && window.ProductosAnafer.lista) || [];
      L.forEach(function (p) { if (DFC[p[0]]) { porNombre[norm(p[1])] = p[0]; if (p[2]) porNombre[norm(p[2])] = p[0]; } });
    }
    var k = norm(producto);
    if (porNombre[k]) return porNombre[k];
    var m = k.match(/^(\d+)\b/);   // "32 VENTA MAQUINA…"
    return m && DFC[m[1]] ? m[1] : '';
  }
  // Pedidos de servicio técnico del mes: del registro de contactos si hay; si no, lo cargado a mano.
  function pedidosServ(anio, mes) {
    var k = anio + '-' + String(mes).padStart(2, '0');
    if (S.serv[k] != null) return { n: S.serv[k], registro: true };
    var f = filaDe(anio, mes);
    return f && f.pedido_serv_tec != null ? { n: n(f.pedido_serv_tec), registro: false } : null;
  }
  function filaDe(anio, mes) { // mes 1..12
    var p = anio + '-' + String(mes).padStart(2, '0') + '-01';
    for (var i = 0; i < S.filas.length; i++) if (String(S.filas[i].periodo).slice(0, 10) === p) return S.filas[i];
    return null;
  }
  // Dispenser FC del año elegido, mes a mes (índice 0..11).
  function dispenser(ctx) {
    var out = [];
    for (var i = 0; i < 12; i++) out.push({ venta: 0, repuestos: 0, servicios: 0, total: 0, conFact: false, origen: '' });
    (ctx.prod || []).forEach(function (r) {
      if (ctx.unidad && ctx.unidad !== 'Compañía' && ctx.normU(r.unidad) !== ctx.normU(ctx.unidad)) return;
      var c = codigoDe(r.clave, r.producto); if (!c) return;
      var e = out[(r.mes || 1) - 1]; if (!e) return;
      var q = n(r.real2026_qty), m = n(r.real2026_monto);
      if (!q && !m) return;
      e[DFC[c]] += q; e.total += m; e.conFact = true;
    });
    // ¿El mes tiene facturación cargada (aunque no haya vendido dispensers)?
    var hayFact = ctx.mesesConFacturacion || [];
    out.forEach(function (e, i) {
      if (e.conFact || hayFact.indexOf(i) >= 0) { e.origen = 'facturación'; return; }
      var f = (!ctx.unidad || ctx.unidad === 'Compañía') ? filaDe(ctx.anio, i + 1) : null;
      if (f && (f.dfc_venta != null || f.dfc_repuestos != null || f.dfc_servicios != null || f.dfc_total != null)) {
        e.venta = n(f.dfc_venta); e.repuestos = n(f.dfc_repuestos); e.servicios = n(f.dfc_servicios); e.total = n(f.dfc_total); e.origen = 'planilla';
      }
    });
    return out;
  }

  function mini(lab, val, sub, color) {
    return '<div class="tile" style="padding:9px 11px"><div class="l">' + lab + '</div><div class="v" style="font-size:20px' + (color ? ';color:' + color : '') + '">' + val + '</div>' + (sub ? '<div class="muted" style="margin-top:2px">' + sub + '</div>' : '') + '</div>';
  }
  function barra(v, max, color) {
    return '<span class="at-bar"><i style="width:' + (max ? Math.max(v / max * 100, v ? 3 : 0) : 0) + '%;background:' + color + '"></i></span>';
  }

  function render(ctx) {
    S.ctx = ctx;
    var dE = $('atDisp'), lE = $('atLlam');
    if (!dE || !lE) return;
    var meses = []; for (var i = ctx.desde; i <= ctx.hasta; i++) meses.push(i);
    var periodo = MESES[ctx.desde] + (ctx.hasta !== ctx.desde ? ' a ' + MESES[ctx.hasta] : '') + ' ' + ctx.anio;
    var faltaTabla = S.error ? '<div class="empty" style="color:#b45309">' + esc(S.error) + '</div>' : '';

    // ---------- Dispenser FC ----------
    var D = dispenser(ctx), tv = 0, tr = 0, ts = 0, tt = 0, tp = 0, hayP = false, maxT = 0, origenes = {};
    meses.forEach(function (i) {
      var e = D[i], f = filaDe(ctx.anio, i + 1);
      tv += e.venta; tr += e.repuestos; ts += e.servicios; tt += e.total; maxT = Math.max(maxT, e.total);
      var ps = pedidosServ(ctx.anio, i + 1);
      if (ps) { tp += ps.n; hayP = true; if (ps.registro) origenes.registro = 1; }
      if (e.origen) origenes[e.origen] = 1;
    });
    var filasD = meses.filter(function (i) { return D[i].origen || pedidosServ(ctx.anio, i + 1); });
    $('atDispSub').textContent = (ctx.unidad && ctx.unidad !== 'Compañía' ? ctx.unidad + ' · ' : '') + periodo + ' · ' +
      (origenes.facturación || origenes.planilla ? 'según ' + ['facturación', 'planilla'].filter(function (o) { return origenes[o]; }).join(' y ') : 'sale de la facturación (productos 32, 36/63 y 37)');
    dE.innerHTML = faltaTabla + (filasD.length
      ? '<div class="tiles at-tiles">' +
          mini('Máquinas vendidas', ent(tv), 'cód. 32') + mini('Repuestos', ent(tr), 'cód. 36/63') + mini('Servicios', ent(ts), 'cód. 37') +
          mini('Facturación', plata(tt), 'los tres juntos', 'var(--blue)') + mini('Pedidos serv. téc.', hayP ? ent(tp) : '—', origenes.registro ? 'del registro de contactos' : 'carga manual') +
        '</div><div class="scrollx"><table class="at-tab"><thead><tr><th>Mes</th><th class="num" title="Venta de máquina frío/calor (cód. 32)">Venta (32)</th>' +
          '<th class="num" title="Canillas y repuestos (cód. 36 y 63)">Repuestos (36/63)</th><th class="num" title="Servicio técnico / saneo (cód. 37)">Servicios (37)</th>' +
          '<th class="num">Total $</th><th class="num" title="Pedidos de servicio técnico (carga manual)">Pedido serv. téc.</th></tr></thead><tbody>' +
        filasD.map(function (i) {
          var e = D[i], ps = pedidosServ(ctx.anio, i + 1);
          return '<tr><td>' + MESES[i] + (e.origen === 'planilla' ? ' <span class="at-orig" title="Este mes no tiene facturación cargada: se muestra lo de la planilla">planilla</span>' : '') + '</td>' +
            '<td class="num">' + (e.origen ? ent(e.venta) : '—') + '</td><td class="num">' + (e.origen ? ent(e.repuestos) : '—') + '</td><td class="num">' + (e.origen ? ent(e.servicios) : '—') + '</td>' +
            '<td class="num"><div class="cbar">' + barra(e.total, maxT, 'var(--blue)') + '<b>' + (e.origen ? plata(e.total) : '—') + '</b></div></td>' +
            '<td class="num"' + (ps && ps.registro ? ' title="Contado del registro de contactos (servicio técnico)"' : '') + '>' + (ps ? ent(ps.n) + (ps.registro ? ' <span class="at-orig at-reg">registro</span>' : '') : '—') + '</td></tr>';
        }).join('') +
        '</tbody><tfoot><tr><td>Total</td><td class="num">' + ent(tv) + '</td><td class="num">' + ent(tr) + '</td><td class="num">' + ent(ts) + '</td><td class="num">' + plata(tt) + '</td><td class="num">' + (hayP ? ent(tp) : '—') + '</td></tr></tfoot></table></div>'
      : '<div class="empty">Sin ventas de dispenser F/C en el período.</div>');

    // ---------- Llamadas del sistema ----------
    // si el mes tiene contactos en el registro, salen de ahí; si no, de la carga manual
    var fuentes = {};
    var filasL = meses.map(function (i) {
      var reg = S.llam[ctx.anio + '-' + String(i + 1).padStart(2, '0')];
      if (reg) { fuentes.registro = 1; return { i: i, f: reg, registro: true }; }
      return { i: i, f: filaDe(ctx.anio, i + 1) };
    }).filter(function (x) { return x.f && LLAMADAS.some(function (c) { return x.f[c.k] != null; }); });
    filasL.forEach(function (x) { if (!x.registro) fuentes.manual = 1; });
    var tot = {}, totG = 0, maxL = 0;
    LLAMADAS.forEach(function (c) { tot[c.k] = 0; });
    filasL.forEach(function (x) { var s = 0; LLAMADAS.forEach(function (c) { tot[c.k] += n(x.f[c.k]); s += n(x.f[c.k]); }); x.total = s; totG += s; maxL = Math.max(maxL, s); });
    $('atLlamSub').textContent = periodo + ' · toda la compañía · ' + (fuentes.registro && fuentes.manual ? 'registro de contactos y carga manual' : fuentes.registro ? 'del registro de contactos' : 'carga manual');
    var ult = filasL[filasL.length - 1], prom = filasL.length ? totG / filasL.length : 0;
    lE.innerHTML = faltaTabla + (filasL.length
      ? '<div class="tiles at-tiles">' +
          mini('Total del período', ent(totG), filasL.length + ' mes' + (filasL.length === 1 ? '' : 'es')) +
          mini('Promedio por mes', ent(prom), '') +
          mini('Por WhatsApp', totG ? Math.round(tot.ll_pp_wpp / totG * 100) + '%' : '—', ent(tot.ll_pp_wpp) + ' pedidos', '#16a34a') +
          mini('Último mes', ent(ult.total), MESES_L[ult.i]) +
        '</div><div class="scrollx"><table class="at-tab"><thead><tr><th>Mes</th>' +
          LLAMADAS.map(function (c) { return '<th class="num"' + (c.t ? ' title="' + esc(c.t) + '"' : '') + '>' + esc(c.l) + '</th>'; }).join('') + '<th class="num">Total</th></tr></thead><tbody>' +
        filasL.map(function (x) {
          return '<tr><td>' + MESES[x.i] + (x.registro ? ' <span class="at-orig at-reg" title="Contado del registro de contactos">registro</span>' : '') + '</td>' + LLAMADAS.map(function (c) { return '<td class="num">' + (x.f[c.k] == null ? '—' : ent(x.f[c.k])) + '</td>'; }).join('') +
            '<td class="num"><div class="cbar">' + barra(x.total, maxL, 'var(--sky)') + '<b>' + ent(x.total) + '</b></div></td></tr>';
        }).join('') +
        '</tbody><tfoot><tr><td>Total</td>' + LLAMADAS.map(function (c) { return '<td class="num">' + ent(tot[c.k]) + '</td>'; }).join('') + '<td class="num">' + ent(totG) + '</td></tr></tfoot></table></div>' +
        '<div class="muted at-ref">' + LLAMADAS.slice(0, 4).map(function (c) { return '<b>' + c.l + '</b> ' + c.t.toLowerCase(); }).join(' · ') + ' · <b>PP</b> pedidos por cada canal.' +
          (fuentes.registro ? ' Los meses con <i>registro</i> salen solos del Registro de contactos.' : '') + '</div>'
      : '<div class="empty">Todavía no hay llamadas cargadas para el período. Tocá <b>✎ Cargar mes</b>.</div>');
  }

  // ---------- Lectura ----------
  function cargar(ctx) {
    return ctx.sbFetch(ctx.url + '/rest/v1/comercial_atencion_mes?select=*&order=periodo', { headers: ctx.H() })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (!x.ok) {
          var m = (x.j && (x.j.message || x.j.hint)) || '';
          S.error = /comercial_atencion_mes/.test(m) && /not find|does not exist|no existe|schema cache/i.test(m)
            ? 'Falta crear la tabla de Atención al cliente en Supabase (correr base-de-datos/comercial-atencion.sql).'
            : 'No se pudieron leer los datos de Atención al cliente.';
          S.filas = [];
        } else { S.error = ''; S.filas = Array.isArray(x.j) ? x.j : []; }
      })
      .catch(function () { S.error = 'No se pudieron leer los datos de Atención al cliente.'; S.filas = []; })
      .then(function () { return contarServicios(ctx); });
  }
  // Servicio técnico del registro de contactos, por mes (si la tabla existe y el perfil la puede ver)
  function contarServicios(ctx) {
    var desde = (new Date().getFullYear() - 2) + '-01-01';
    var todas = [];
    function pagina(off) {
      return ctx.sbFetch(ctx.url + '/rest/v1/comercial_contactos?select=fecha,tipo,canal,motivo,reclamo_id&anulado_en=is.null&fecha=gte.' + desde + '&order=fecha,id&limit=1000&offset=' + off, { headers: ctx.H() })
        .then(function (r) { return r.ok ? r.json() : []; })
        .then(function (l) { l = Array.isArray(l) ? l : []; todas = todas.concat(l); return l.length === 1000 ? pagina(off + 1000) : todas; });
    }
    return pagina(0).then(function (l) {
        S.serv = {}; S.llam = {};
        l.forEach(function (c) {
          var d = new Date(c.fecha); if (isNaN(d)) return;
          var k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
          if (c.tipo === 'servicio') S.serv[k] = (S.serv[k] || 0) + 1;
          var e = S.llam[k] || (S.llam[k] = (function () { var o = {}; LLAMADAS.forEach(function (x) { o[x.k] = 0; }); return o; })());
          var cod = codigoLlamada(c); if (cod) e[cod]++;
        });
      }).catch(function () { S.serv = {}; S.llam = {}; });
  }

  // ---------- Carga manual de un mes ----------
  var CAMPOS = [{ k: 'pedido_serv_tec', l: 'Pedidos de servicio técnico (si no está en el registro de contactos)', grupo: 'Dispenser FC' }].concat(
    LLAMADAS.map(function (c) { return { k: c.k, l: c.t ? c.l + ' — ' + c.t : c.l, grupo: 'Llamadas del sistema' }; }));
  function abrirCarga() {
    var ctx = S.ctx; if (!ctx) return;
    var hoy = new Date(), sel = $('atMes');
    var opciones = [];
    for (var a = ctx.anio + (ctx.anio < hoy.getFullYear() ? 1 : 0); a >= ctx.anio - 1; a--)
      for (var m = 12; m >= 1; m--) {
        if (a > hoy.getFullYear() || (a === hoy.getFullYear() && m > hoy.getMonth() + 1)) continue;
        opciones.push('<option value="' + a + '-' + String(m).padStart(2, '0') + '-01">' + MESES_L[m - 1] + ' ' + a + '</option>');
      }
    sel.innerHTML = opciones.join('');
    // por defecto: el primer mes sin llamadas cargadas, o el mes pasado
    var pas = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
    var defecto = pas.getFullYear() + '-' + String(pas.getMonth() + 1).padStart(2, '0') + '-01';
    if (sel.querySelector('option[value="' + defecto + '"]')) sel.value = defecto;
    llenarForm();
    $('atMsg').textContent = '';
    $('atOverlay').classList.add('show');
    setTimeout(function () { var p = $('at_' + CAMPOS[1].k); if (p) p.focus(); }, 30);
  }
  function llenarForm() {
    var p = $('atMes').value, f = filaDe(+p.slice(0, 4), +p.slice(5, 7)) || {};
    CAMPOS.forEach(function (c) { $('at_' + c.k).value = f[c.k] == null ? '' : f[c.k]; });
    sumarForm();
  }
  function sumarForm() {
    var s = 0; LLAMADAS.forEach(function (c) { s += n($('at_' + c.k).value); });
    $('atTotal').textContent = ent(s);
  }
  function cerrarCarga() { $('atOverlay').classList.remove('show'); }
  function guardar() {
    var ctx = S.ctx, msg = $('atMsg'), btn = $('atGuardar');
    var fila = { periodo: $('atMes').value }, mal = '';
    CAMPOS.forEach(function (c) {
      var t = String($('at_' + c.k).value).trim();
      if (t === '') { fila[c.k] = null; return; }
      if (!/^\d+$/.test(t.replace(/\./g, ''))) { mal = mal || c.l.split(' — ')[0]; return; }
      fila[c.k] = parseInt(t.replace(/\./g, ''), 10);
    });
    if (mal) { msg.style.color = '#e1251b'; msg.textContent = 'Revisá "' + mal + '": tiene que ser un número entero.'; return; }
    btn.disabled = true; msg.style.color = '#5c6b78'; msg.textContent = 'Guardando…';
    ctx.sbFetch(ctx.url + '/rest/v1/comercial_atencion_mes?on_conflict=periodo', {
      method: 'POST', headers: Object.assign({}, ctx.H(), { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify([fila]),
    }).then(function (r) {
      if (r.ok) return;
      return r.text().then(function (t) { var m = t; try { m = JSON.parse(t).message || t; } catch (e) { /* texto */ }
        throw new Error(/row-level security|permission/i.test(m) ? 'Tu perfil no puede cargar datos en Comercial.' : /comercial_atencion_mes/.test(m) ? 'Falta crear la tabla en Supabase (comercial-atencion.sql).' : m); });
    }).then(function () { return cargar(ctx); }).then(function () {
      cerrarCarga(); render(ctx);
      var g = $('atAviso'); if (g) { g.style.color = '#16a34a'; g.textContent = '✓ Guardado ' + MESES_L[+fila.periodo.slice(5, 7) - 1] + ' ' + fila.periodo.slice(0, 4) + '.'; }
    }).catch(function (e) { msg.style.color = '#e1251b'; msg.textContent = 'No se pudo guardar: ' + e.message; })
      .then(function () { btn.disabled = false; });
  }
  function armarForm() {
    var g = '', ult = '';
    CAMPOS.forEach(function (c) {
      if (c.grupo !== ult) { g += '<div class="at-grupo">' + c.grupo + '</div>'; ult = c.grupo; }
      g += '<div class="field at-f"><label for="at_' + c.k + '">' + esc(c.l) + '</label><input id="at_' + c.k + '" inputmode="numeric" autocomplete="off" placeholder="—"></div>';
    });
    $('atCampos').innerHTML = g;
    CAMPOS.forEach(function (c) { $('at_' + c.k).addEventListener('input', sumarForm); });
    $('atMes').addEventListener('change', llenarForm);
    $('atCargar').addEventListener('click', abrirCarga);
    $('atCancelar').addEventListener('click', cerrarCarga);
    $('atGuardar').addEventListener('click', guardar);
    $('atOverlay').addEventListener('keydown', function (e) { if (e.key === 'Escape') cerrarCarga(); if (e.key === 'Enter' && e.target.tagName === 'INPUT') guardar(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', armarForm); else armarForm();

  window.AtencionComercial = { cargar: cargar, render: render, codigoDe: codigoDe, _estado: S };
})();
