/* =====================================================================
   Gestión Anafer — Logística › Stock de sucursales › REPOSICIÓN y ENVÍOS
   ---------------------------------------------------------------------
   Qué mandarle a cada sucursal: con lo vendido en las últimas 4 semanas
   se calcula la venta por día de cada producto. Mínimo = N días de venta
   (3 por defecto) o un mínimo fijo por sucursal y producto.
   A reponer = mínimo − stock actual − lo que ya está en camino.
   Estado: Bajo (le queda menos de 1 día o nada), Atención (debajo del
   mínimo), OK. "Armar envío" crea el remito; cuando la sucursal lo recibe
   en el fichaje, entra solo como "Remito de descarga".
   Base: base-de-datos/stock-reposicion.sql.
   ===================================================================== */
(function () {
  'use strict';
  var G = window.GestionAnafer;
  if (!G) return;
  var esc = G.esc;
  var R = { consumo: {}, dias: {}, ultima: {}, envios: [], cargado: false, error: '', filtro: 'reponer', suc: '', edit: null };
  function $(id) { return document.getElementById(id); }
  function SS() { return window.StockSucursales; }
  function S() { return SS()._S; }
  function puede() { return SS().puede(); }
  function toast(m, ms) { G.showToast(m, ms); }
  function ent(n) { return Number(n || 0).toLocaleString('es-AR'); }
  function dec(n) { return Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 1 }); }
  function fF(f) { return f ? String(f).slice(8, 10) + '/' + String(f).slice(5, 7) : ''; }
  function param() { var p = S().listas.reposicion || {}; return { dias: Number(p.dias) > 0 ? Number(p.dias) : 3, manual: p.manual && typeof p.manual === 'object' ? p.manual : {} }; }
  var MOTIVOS = { sin_permiso: 'Tu perfil no puede armar envíos.', sin_cantidades: 'El envío no tiene cantidades.', sucursal: 'Elegí una sucursal de la lista.',
    ya_recibido: 'Ese envío ya se recibió.', ya_anulado: 'Ese envío está anulado.', no_existe: 'Ese envío ya no existe.', falta_motivo: 'Contá el motivo.' };

  // ---------------- Datos ----------------
  function cargar() {
    var sb = G.sb(); if (!sb) return Promise.resolve();
    var desde = new Date(); desde.setDate(desde.getDate() - 60);
    return Promise.all([
      Promise.resolve(sb.rpc('stock_consumo', { p_dias: 28 })),
      Promise.resolve(sb.from('stock_envios').select('*').order('numero', { ascending: false }).limit(300))
    ]).then(function (rs) {
      var c = rs[0] && rs[0].data, err = (rs[0] && rs[0].error) || (rs[1] && rs[1].error);
      if (err) throw err;
      R.consumo = {}; R.dias = {}; R.ultima = {};
      ((c && c.ok && c.consumo) || []).forEach(function (x) { R.consumo[x.sucursal] = x.ventas || {}; R.dias[x.sucursal] = Number(x.dias) || 28; R.ultima[x.sucursal] = x.ultima; });
      var lim = desde.toISOString().slice(0, 10);
      R.envios = (rs[1].data || []).filter(function (e) { return e.estado === 'enviado' || String(e.fecha) >= lim; });
      R.error = ''; R.cargado = true;
    }).catch(function (e) {
      var m = (e && e.message) || '';
      R.error = /stock_consumo|stock_envios/.test(m) ? 'Falta correr base-de-datos/stock-reposicion.sql en Supabase.' : 'No se pudo leer la reposición: ' + m;
      R.cargado = true;
    });
  }
  function enCamino(suc) {
    var o = {};
    R.envios.forEach(function (e) { if (e.sucursal === suc && e.estado === 'enviado') Object.keys(e.cantidades || {}).forEach(function (k) { o[k] = (o[k] || 0) + Number(e.cantidades[k] || 0); }); });
    return o;
  }
  // Una fila por sucursal y producto con algo que mirar
  function calcular() {
    var P = param(), prods = (S().listas.productos || []), sucs = (S().listas.sucursales || []), filas = [];
    sucs.forEach(function (s) {
      var st = SS().saldoDe(s), ven = R.consumo[s] || {}, dias = R.dias[s] || 28, cam = enCamino(s);
      prods.forEach(function (p) {
        var stock = Number(st[p] || 0), vd = Number(ven[p] || 0) / dias, man = P.manual[s + '|' + p];
        var tieneMan = man !== undefined && man !== null && man !== '';
        var minimo = tieneMan ? Number(man) : Math.ceil(vd * P.dias - 1e-9);
        if (!vd && !stock && !tieneMan && !cam[p]) return;
        var camino = Number(cam[p] || 0), reponer = Math.max(0, minimo - stock - camino);
        var cob = vd > 0 ? stock / vd : null;
        var estado = minimo <= 0 ? 'ok' : (stock <= 0 || (cob !== null && cob < 1)) ? 'bajo' : stock < minimo ? 'aten' : 'ok';
        filas.push({ suc: s, prod: p, stock: stock, vd: vd, cob: cob, minimo: minimo, manual: tieneMan, camino: camino, reponer: reponer, estado: estado });
      });
    });
    return filas;
  }
  function diasSinCargar(s) {
    var u = R.ultima[s] || (S().saldos.find(function (x) { return x.sucursal === s; }) || {}).ultima;
    if (!u) return null;
    var hoy = new Date(SS().ahoraAR().fecha + 'T12:00:00'), d = new Date(String(u).slice(0, 10) + 'T12:00:00');
    return Math.round((hoy - d) / 86400000);
  }

  // ---------------- Pantalla ----------------
  var EST = { bajo: ['bajo', 'Bajo'], aten: ['aten', 'Atención'], ok: ['ok', 'OK'] };
  function render() {
    var cont = $('stk-repo'); if (!cont) return;
    $('stk-titulo').innerHTML = 'Reposición <span class="prov-count" id="stk-count">· qué mandarle a cada sucursal</span>';
    if (!R.cargado) { cont.innerHTML = '<p class="fm-hint">Cargando…</p>'; return; }
    var P = param(), ed = puede(), todas = calcular();
    var rojo = todas.filter(function (f) { return f.estado === 'bajo'; }).length, amar = todas.filter(function (f) { return f.estado === 'aten'; }).length;
    var camino = R.envios.filter(function (e) { return e.estado === 'enviado'; }).length;
    var sinCargar = (S().listas.sucursales || []).filter(function (s) { var d = diasSinCargar(s); return d === null || d >= 2; });
    var filas = todas.filter(function (f) { return (!R.suc || f.suc === R.suc) && (R.filtro === 'todo' || (R.filtro === 'bajo' ? f.estado === 'bajo' : f.reponer > 0 || f.estado !== 'ok')); });
    var porSuc = {};
    filas.forEach(function (f) { (porSuc[f.suc] = porSuc[f.suc] || []).push(f); });
    var orden = { bajo: 0, aten: 1, ok: 2 };
    var cuerpo = (S().listas.sucursales || []).filter(function (s) { return porSuc[s]; }).map(function (s) {
      var l = porSuc[s].sort(function (a, b) { return (orden[a.estado] - orden[b.estado]) || (b.reponer - a.reponer); });
      var n = l.filter(function (f) { return f.reponer > 0; }).length, d = diasSinCargar(s);
      return '<tr class="rep-suc" data-rep-suc="' + esc(s) + '"><td colspan="9">' + esc(s) +
        (d === null ? ' <span class="rep-viejo">· sin movimientos</span>' : d >= 2 ? ' <span class="rep-viejo" title="El cálculo puede estar desactualizado">· ⚠ no carga hace ' + d + ' días</span>' : '') +
        (ed && n ? '<button class="btn primary" data-armar="' + esc(s) + '">🚚 Armar envío (' + n + ')</button>' : '') + '</td></tr>' +
        l.map(function (f) {
          var k = f.suc + '|' + f.prod;
          return '<tr data-rep="' + esc(k) + '"><td class="prod-tip">' + esc(f.prod) + '</td><td class="num' + (f.stock < 0 ? ' neg' : '') + '">' + ent(f.stock) + '</td>' +
            '<td class="num">' + (f.vd ? dec(f.vd) : '—') + '</td><td class="num">' + (f.cob === null ? '—' : f.cob > 99 ? '+99' : dec(f.cob)) + '</td>' +
            '<td class="num">' + ent(f.minimo) + (f.manual ? ' <span title="Mínimo fijo">📌</span>' : '') + '</td>' +
            '<td class="num">' + (ed ? '<input class="rep-man" data-man="' + esc(k) + '" inputmode="numeric" placeholder="auto" value="' + (f.manual ? esc(P.manual[k]) : '') + '">' : (f.manual ? ent(P.manual[k]) : '')) + '</td>' +
            '<td class="num">' + (f.camino ? ent(f.camino) : '') + '</td><td class="num"><b>' + (f.reponer ? ent(f.reponer) : '') + '</b></td>' +
            '<td><span class="rep-est ' + EST[f.estado][0] + '">' + EST[f.estado][1] + '</span></td></tr>';
        }).join('');
    }).join('');
    var sucs = (S().listas.sucursales || []);
    cont.innerHTML = (R.error ? '<div class="ct-aviso">' + esc(R.error) + '</div>' : '') +
      '<div class="rep-kpis"><div class="rep-kpi rojo"><b>' + rojo + '</b>en rojo (menos de 1 día)</div><div class="rep-kpi amar"><b>' + amar + '</b>debajo del mínimo</div>' +
        '<div class="rep-kpi"><b>' + camino + '</b>envíos en camino</div><div class="rep-kpi' + (sinCargar.length ? ' amar' : '') + '"><b>' + sinCargar.length + '</b>sucursales sin cargar hace 2 días o más</div></div>' +
      '<div class="rep-barra fbar">' +
        '<label class="fbar-f"><span>Sucursal</span><select id="rep-suc" class="scope-select"><option value="">Todas</option>' + sucs.map(function (s) { return '<option' + (s === R.suc ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></label>' +
        '<label class="fbar-f"><span>Mostrar</span><select id="rep-filtro" class="scope-select"><option value="reponer"' + (R.filtro === 'reponer' ? ' selected' : '') + '>Lo que hay que reponer</option><option value="bajo"' + (R.filtro === 'bajo' ? ' selected' : '') + '>Solo en rojo</option><option value="todo"' + (R.filtro === 'todo' ? ' selected' : '') + '>Todo</option></select></label>' +
        '<label class="fbar-f"><span>Mínimo = días de venta</span>' + (ed ? '<input type="number" min="1" max="60" step="1" id="rep-dias" class="rep-dias" value="' + P.dias + '">' : '<b>' + P.dias + '</b>') + '</label>' +
      '</div>' +
      '<div class="day-wrap cal-wrap"><table class="day-table rep-table" id="rep-tabla"><thead><tr><th>Producto</th><th class="num">Stock</th><th class="num" title="Promedio de las últimas 4 semanas">Venta por día</th><th class="num">Le alcanza (días)</th>' +
        '<th class="num">Mínimo</th><th class="num" title="Fijalo para lo que casi no rota (cajones, dispenser). Vacío = automático">Mín. fijo</th><th class="num">En camino</th><th class="num">A reponer</th><th>Estado</th></tr></thead><tbody>' +
        (cuerpo || '<tr><td colspan="9" class="stk-vacio">' + (R.filtro === 'todo' ? 'Todavía no hay datos.' : 'No hay nada para reponer. 🎉') + '</td></tr>') + '</tbody></table></div>' +
      '<div class="cq-nota">ⓘ Venta por día = lo que salió en las últimas 4 semanas (ventas del día, facturas, revendedores, consumo y retiros) dividido los días. Mínimo = ' + P.dias + ' días de venta, salvo que tenga un mínimo fijo 📌. A reponer = mínimo − stock − lo que ya está en camino.</div>' +
      pintarEnvios();
    if (window.ProductosAnafer && window.ProductosAnafer.aplicar) window.ProductosAnafer.aplicar(cont);
  }
  function resumenCant(c) { return Object.keys(c || {}).map(function (k) { return esc(k) + ' ' + ent(c[k]); }).join(' · '); }
  function pintarEnvios() {
    var ed = puede();
    var l = R.envios.filter(function (e) { return !R.suc || e.sucursal === R.suc; });
    var EST_E = { enviado: '<span class="rep-est aten">En camino</span>', recibido: '<span class="rep-est ok">Recibido</span>', anulado: '<span class="rep-est bajo">Anulado</span>' };
    return '<div class="compras-section-head" style="margin-top:18px"><h3>Envíos <span class="prov-count">· últimos 60 días y todos los que están en camino</span></h3></div>' +
      '<div class="day-wrap cal-wrap"><table class="day-table rep-table" id="rep-envios"><thead><tr><th>Nº</th><th>Fecha</th><th>Sucursal</th><th>Productos</th><th>Estado</th><th></th></tr></thead><tbody>' +
      (l.length ? l.map(function (e) {
        var dif = e.estado === 'recibido' && JSON.stringify(e.recibido_cantidades || {}) !== JSON.stringify(e.cantidades || {});
        return '<tr data-envio="' + esc(e.id) + '"><td><b>' + e.numero + '</b></td><td>' + fF(e.fecha) + '</td><td>' + esc(e.sucursal) + '</td>' +
          '<td style="white-space:normal">' + resumenCant(e.cantidades) + (dif ? '<div class="rep-viejo">Llegó: ' + resumenCant(e.recibido_cantidades) + (e.recibido_obs ? ' · ' + esc(e.recibido_obs) : '') + '</div>' : '') +
          (e.estado === 'anulado' ? '<div class="rep-viejo">' + esc(e.motivo_anulacion || '') + '</div>' : '') + '</td>' +
          '<td>' + (EST_E[e.estado] || esc(e.estado)) + (e.estado === 'recibido' ? ' <small class="ct-sub">' + esc(String(e.recibido_por || '').replace(/^Legajo \d+ · /, '')) + '</small>' : '') + '</td>' +
          '<td class="rep-env-acc"><button class="btn" data-imprimir="' + esc(e.id) + '" title="Imprimir el remito">🖨</button>' +
            (ed && e.estado === 'enviado' ? '<button class="btn" data-recibir="' + esc(e.id) + '">✓ Recibido</button><button class="btn" data-anular-env="' + esc(e.id) + '">Anular</button>' : '') + '</td></tr>';
      }).join('') : '<tr><td colspan="6" class="stk-vacio">Todavía no hay envíos.</td></tr>') + '</tbody></table></div>';
  }

  // ---------------- Parámetros ----------------
  function guardarParam(nuevo) {
    var sb = G.sb();
    return Promise.resolve(sb.from('stock_listas').update({ valores: nuevo, actualizado: new Date().toISOString() }).eq('id', 'reposicion')).then(function (r) {
      if (r && r.error) { toast('No se pudo guardar: ' + r.error.message, 6000); return false; }
      S().listas.reposicion = nuevo; return true;
    });
  }
  function cambiarDias(v) {
    var n = Math.round(Number(v)); if (!(n >= 1 && n <= 60)) { toast('Poné entre 1 y 60 días.'); render(); return; }
    var P = param(); guardarParam({ dias: n, manual: P.manual }).then(function (ok) { if (ok) toast('✓ Mínimo = ' + n + ' días de venta.', 1800); render(); });
  }
  function cambiarManual(k, v) {
    var P = param(), m = Object.assign({}, P.manual), t = String(v || '').trim();
    if (t === '') delete m[k];
    else { var n = Number(t.replace(/\./g, '')); if (!(n >= 0) || Math.round(n) !== n) { toast('El mínimo fijo tiene que ser un número entero.'); render(); return; } m[k] = n; }
    guardarParam({ dias: P.dias, manual: m }).then(function () { render(); });
  }

  // ---------------- Envío (armar / recibir) ----------------
  function abrirEnvio(modo, suc, cant, envio) {
    R.edit = { modo: modo, suc: suc, envio: envio || null };
    var prods = (S().listas.productos || []).slice();
    Object.keys(cant || {}).forEach(function (k) { if (prods.indexOf(k) < 0) prods.push(k); });
    $('stke-title').textContent = modo === 'recibir' ? 'Recibir el envío Nº ' + envio.numero + ' · ' + suc : 'Envío a ' + suc;
    $('stke-sub').textContent = modo === 'recibir' ? 'Poné lo que llegó. Si llegó distinto, queda anotado. Se carga en la planilla de la sucursal como "Remito de descarga".'
      : 'Viene completado con lo que hay que reponer. Ajustá las cantidades si hace falta. Al crearlo se imprime el remito; cuando la sucursal lo reciba, entra solo en su planilla.';
    $('stke-grid').innerHTML = prods.map(function (p) {
      var v = (cant || {})[p];
      return '<label class="stk-celda"><span>' + esc(p) + '</span><input type="text" inputmode="numeric" data-prod="' + esc(p) + '" value="' + (v ? v : '') + '"></label>';
    }).join('');
    $('stke-obs').value = ''; $('stke-msg').textContent = '';
    $('stke-save').textContent = modo === 'recibir' ? 'Confirmar recepción' : 'Crear envío e imprimir';
    $('stke-overlay').classList.add('show');
  }
  function leerCant() {
    var o = {}, mal = '';
    Array.prototype.forEach.call($('stke-grid').querySelectorAll('input[data-prod]'), function (i) {
      var t = String(i.value || '').trim().replace(/\./g, ''); if (!t) return;
      if (!/^\d{1,6}$/.test(t)) { mal = mal || i.dataset.prod; return; }
      if (Number(t)) o[i.dataset.prod] = Number(t);
    });
    return { o: o, mal: mal };
  }
  function guardarEnvio() {
    var e = R.edit, q = leerCant(), msg = $('stke-msg'), sb = G.sb();
    msg.className = 'ct-msg mal';
    if (q.mal) { msg.textContent = 'Revisá ' + q.mal + ': tiene que ser un número entero, sin signo.'; return; }
    if (!Object.keys(q.o).length) { msg.textContent = MOTIVOS.sin_cantidades; return; }
    $('stke-save').disabled = true; msg.className = 'ct-msg'; msg.textContent = 'Guardando…';
    var obs = String($('stke-obs').value || '').trim();
    var llamada = e.modo === 'recibir' ? sb.rpc('stock_envio_recibir_gestion', { p_id: e.envio.id, p_cantidades: q.o, p_obs: obs })
      : sb.rpc('stock_envio_crear', { p_sucursal: e.suc, p_cantidades: q.o, p_obs: obs });
    Promise.resolve(llamada).then(function (r) {
      $('stke-save').disabled = false;
      var j = r && r.data;
      if (r && r.error) { msg.className = 'ct-msg mal'; msg.textContent = /stock_envio/.test(r.error.message || '') ? 'Falta correr stock-reposicion.sql en Supabase.' : 'No se pudo guardar: ' + r.error.message; return; }
      if (!j || !j.ok) { msg.className = 'ct-msg mal'; msg.textContent = MOTIVOS[j && j.motivo] || 'No se pudo guardar.'; return; }
      $('stke-overlay').classList.remove('show');
      if (e.modo === 'recibir') toast('✓ Envío recibido: se cargó en la planilla de ' + e.suc + '.');
      else { toast('✓ Envío Nº ' + j.numero + ' creado.'); imprimir({ id: j.id, numero: j.numero, sucursal: e.suc, fecha: SS().ahoraAR().fecha, cantidades: q.o, observaciones: obs, estado: 'enviado' }); }
      SS().recargar().then(cargar).then(SS().render);
    });
  }
  function anularEnvio(id) {
    G.pedirMotivo('Anular el envío', 'La sucursal ya no lo va a ver para recibir.', function (motivo) {
      Promise.resolve(G.sb().rpc('stock_envio_anular', { p_id: id, p_motivo: motivo })).then(function (r) {
        var j = r && r.data;
        if (!j || !j.ok) { toast('No se pudo anular: ' + (MOTIVOS[j && j.motivo] || (r && r.error && r.error.message) || 'error'), 6000); return; }
        toast('Envío anulado.'); cargar().then(SS().render);
      });
    });
  }
  function imprimir(e) {
    var filas = Object.keys(e.cantidades || {}).map(function (k) {
      var d = window.ProductosAnafer && window.ProductosAnafer.descripcion ? (window.ProductosAnafer.descripcion(k) || '') : '';
      return [esc(k), esc(d), ent(e.cantidades[k]), e.estado === 'recibido' && e.recibido_cantidades ? ent((e.recibido_cantidades || {})[k] || 0) : ''];
    });
    var tot = Object.keys(e.cantidades || {}).reduce(function (t, k) { return t + Number(e.cantidades[k] || 0); }, 0);
    G.imprimirDocumento({
      tipo: 'Remito de envío a sucursal', numero: 'Nº ' + e.numero, fecha: e.fecha, codigo: 'RO-1901',
      estado: e.estado === 'recibido' ? { texto: 'Recibido', color: '#15803d' } : e.estado === 'anulado' ? null : { texto: 'En camino', color: '#b45309' },
      anulado: e.estado === 'anulado' ? 'Anulado por ' + (e.anulado_por || '') + ': ' + (e.motivo_anulacion || '') : '',
      bloques: [
        { titulo: 'Destino', html: G.impKV([['Sucursal', e.sucursal], ['Observaciones', e.observaciones]]) },
        { titulo: 'Mercadería', html: G.impTabla([{ t: 'Producto' }, { t: 'Descripción' }, { t: 'Enviado', num: true }, { t: 'Recibido', num: true }], filas, ['Total', '', ent(tot), '']) }
      ],
      firmas: ['Despachó', 'Transportó', 'Recibió (sucursal)']
    });
  }

  // ---------------- Arranque ----------------
  function armar() {
    var cont = $('stk-repo'); if (!cont) return;
    cont.addEventListener('change', function (ev) {
      var t = ev.target;
      if (t.id === 'rep-suc') { R.suc = t.value; render(); }
      else if (t.id === 'rep-filtro') { R.filtro = t.value; render(); }
      else if (t.id === 'rep-dias') cambiarDias(t.value);
      else if (t.dataset && t.dataset.man) cambiarManual(t.dataset.man, t.value);
    });
    cont.addEventListener('click', function (ev) {
      var b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.armar) {
        var s = b.dataset.armar, cant = {};
        calcular().forEach(function (f) { if (f.suc === s && f.reponer > 0) cant[f.prod] = f.reponer; });
        abrirEnvio('crear', s, cant);
      } else if (b.dataset.recibir) {
        var e = R.envios.find(function (x) { return x.id === b.dataset.recibir; }); if (e) abrirEnvio('recibir', e.sucursal, e.cantidades, e);
      } else if (b.dataset.anularEnv) anularEnvio(b.dataset.anularEnv);
      else if (b.dataset.imprimir) { var en = R.envios.find(function (x) { return x.id === b.dataset.imprimir; }); if (en) imprimir(en); }
    });
    $('stke-cancel').addEventListener('click', function () { $('stke-overlay').classList.remove('show'); });
    $('stke-save').addEventListener('click', guardarEnvio);
  }
  function csv() {
    var q = function (v) { v = String(v == null ? '' : v); return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var filas = [['Sucursal', 'Producto', 'Stock', 'Venta por día', 'Le alcanza (días)', 'Mínimo', 'Mínimo fijo', 'En camino', 'A reponer', 'Estado']];
    calcular().filter(function (f) { return !R.suc || f.suc === R.suc; }).forEach(function (f) {
      filas.push([f.suc, f.prod, f.stock, String(Math.round(f.vd * 10) / 10).replace('.', ','), f.cob === null ? '' : String(Math.round(f.cob * 10) / 10).replace('.', ','), f.minimo, f.manual ? 'sí' : '', f.camino || '', f.reponer || '', EST[f.estado][1]]);
    });
    var blob = new Blob(['\ufeff' + filas.map(function (f) { return f.map(q).join(';'); }).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'reposicion-' + SS().ahoraAR().fecha + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', armar); else armar();
  window.StockReposicion = { cargar: cargar, render: render, csv: csv, _R: R, _calcular: calcular };
})();
