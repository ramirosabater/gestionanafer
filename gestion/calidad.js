/* =====================================================================
   Gestión Anafer — Módulo CALIDAD
   ---------------------------------------------------------------------
   Pasa a sistema dos hojas de la "TABLA DE CONTROLES DE CALIDAD":
     6 - Reclamos de PT  (RG-0802 Control de producto reclamado)
     9 - NC - PAC        (RG-0801 Seguimiento de no conformidades y PAC)
   y suma Indicadores. Tablas: calidad_reclamos, calidad_pac, calidad_listas
   (ver base-de-datos/calidad.sql).

   Usa lo que expone app.js en window.GestionAnafer (conexión, permisos,
   avisos, memoria del ayudante y Sifoncito). Los registros no se borran:
   se anulan con motivo, igual que los comprobantes.
   ===================================================================== */
(function () {
  'use strict';
  var G = window.GestionAnafer;
  if (!G) return;

  // ---------------- Listas (⚙ → Calidad) ----------------
  // Las opciones salen de la planilla. Los nombres de personas (responsables
  // y controladores) no van en el código: se cargan en ⚙ o con la importación.
  var LISTAS = [
    { id: 'productos', nombre: 'Productos', para: 'Reclamos', def: ['Bx5Azul', 'B8A', 'B12A', 'B20A', 'Bx5Verde', 'B8V', 'B12V', 'B20V', 'Soda Descartable', 'S1500', 'S650', 'Otro'] },
    { id: 'origenes_reclamo', nombre: 'Origen del reclamo', para: 'Reclamos', def: ['Planta', 'Sucursal', 'Distribuidor', 'Reparto', 'Atención al cliente'] },
    { id: 'desvios', nombre: 'Desvío informado', para: 'Reclamos', def: ['Mal gusto', 'Otros', 'Pinchado', 'No pasó repartidor'] },
    { id: 'reclamos_cliente', nombre: 'Reclamo del cliente', para: 'Reclamos', def: ['MG: plastico', 'MG: cloro', 'MG: otro', 'EE: insecto', 'EE: precinto/tapa', 'EE: otro', 'Pierde por tapa', 'Pinchado'] },
    { id: 'desvios_reales', nombre: 'Desvío real', para: 'Reclamos', def: ['SIN GUSTO', 'MG: plastico', 'MG: cloro', 'MG: otro', 'EE: insecto', 'EE: precinto/tapa', 'EE: otro', 'Pierde por tapa', 'Pinchado'] },
    { id: 'envases', nombre: 'Proveedores de envase', para: 'Reclamos', def: ['Pedernera', 'Camillo', 'Poliformas', 'Anciplast'] },
    { id: 'tapas', nombre: 'Proveedores de tapa', para: 'Reclamos', def: ['PRIVA', 'SP Plasticos', 'Mastertap', 'Pedernera', 'sin dato/sin tapa'] },
    { id: 'destinos', nombre: 'Destino del envase', para: 'Reclamos', def: ['A la linea', 'Lavado manual', 'Para devolucion', 'Tirar', 'No aplica'] },
    { id: 'controladores', nombre: 'Controló', para: 'Reclamos', def: [] },
    { id: 'origenes', nombre: 'Origen', para: 'Acciones de mejora', def: ['AUDITORIA INTERNA', 'AUDITORIA EXTERNA/INSPECCIÓN', 'PROCESO (SGC)', 'RECLAMO DE CLIENTE', 'PROVEEDOR', 'PNC'] },
    { id: 'clasificaciones', nombre: 'Clasificación', para: 'Acciones de mejora', def: ['OPORTUNIDAD DE MEJORA', 'OBSERVACIÓN', 'NC MENOR', 'NC MAYOR'] },
    { id: 'procesos', nombre: 'Procesos', para: 'Acciones de mejora', def: ['DIRECCIÓN', 'CALIDAD', 'PRODUCCIÓN', 'SOPLADORA', 'MANTENIMIENTO', 'LOGISTICA/DEPOSITO', 'COMPRAS', 'ADMINISTRACIÓN', 'VENTAS/SUCURSALES', 'RRHH'] },
    { id: 'riesgos', nombre: 'Riesgo', para: 'Acciones de mejora', def: ['ALTO', 'MEDIO', 'BAJO'] },
    { id: 'opciones_riesgo', nombre: 'Opciones para abordar riesgos', para: 'Acciones de mejora', def: ['Cambiar la probabilidad o consecuencia', 'Eliminar el riesgo', 'Evitar el riesgo', 'Compartir o mantener el riesgo mediante decisiones informadas', 'Asumir el riesgo para perseguir una oportunidad'] },
    { id: 'responsables', nombre: 'Responsables', para: 'Acciones de mejora', def: [] },
  ];
  var ESTADOS_RECLAMO = ['Abierto', 'Cerrado justificado', 'Cerrado No justificado'];
  var ESTADOS_PAC = ['Abierta', 'En gestión', 'Cerrada'];
  var RESULTADOS_EFICACIA = ['', 'Efectiva', 'No efectiva', 'No aplica'];
  var MESES = G.MESES || ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  var S = { reclamos: [], pacs: [], listas: {}, cargado: false, cargando: null, ultimaCarga: 0, sinTablas: false,
    editRec: null, editPac: null, pacDesdeReclamos: null, revisado: {} };

  var esc = G.esc, hoy = G.todayStr;
  function $(id) { return document.getElementById(id); }
  function sb() { return G.sb(); }
  function toast(m, ms) { G.showToast(m, ms); }
  function lista(id) {
    var l = S.listas[id];
    if (l && l.length) return l;
    var d = LISTAS.find(function (x) { return x.id === id; });
    return d ? d.def : [];
  }
  function anulado(x) { return !!(x && x.anulado_en); }
  // Quién carga reclamos y desde dónde (⚙ → Calidad): [{ email, origen }]
  function cargadores() { return (S.listas.cargadores || []).filter(function (c) { return c && c.email; }); }
  function origenDe(email) {
    var e = String(email || '').toLowerCase();
    var c = cargadores().find(function (x) { return String(x.email).toLowerCase() === e; });
    return c ? c.origen || '' : '';
  }
  function quien(email) { return String(email || '').split('@')[0]; }
  // Quien está en "Quién carga reclamos" carga solo la 1ª parte (recepción);
  // el control en fábrica (2ª parte, con las fotos) lo completa Calidad.
  function esRecepcion() { return !!origenDe(G.usuario()); }
  function fmtFecha(d) { return d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—'; }
  function codigoPac(p) { return (p.numero || 0) + '-' + String(p.anio || '').slice(-2); }
  function nuevoId(pref) { return pref + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function anioDe(f) { return f ? Number(String(f).slice(0, 4)) : new Date().getFullYear(); }
  function justificado(r) { return r.estado === 'Cerrado justificado'; }
  // En la planilla, el lote que no se lee figura como "BORROSO": no es un lote.
  var TIPOS_REC = { MG: 'Mal gusto (MG)', EE: 'Elemento extraño (EE)' };
  function tipoReclamo(r) {
    var c = String(r.reclamo_cliente || '').trim();
    var m = c.match(/^([A-Za-z]{2})\s*:/);
    if (m && TIPOS_REC[m[1].toUpperCase()]) return TIPOS_REC[m[1].toUpperCase()];
    return c || String(r.desvio || '').trim() || 'Sin tipo cargado';
  }
  function loteValido(l) { return !!l && !/borros|ilegible|^s\/?d$|sin dato|^-+$/i.test(String(l).trim()); }

  // ---------------- Datos ----------------
  function cargar(forzar) {
    if (!sb()) return Promise.resolve();
    if (S.cargando) return S.cargando;
    if (S.cargado && !forzar && Date.now() - S.ultimaCarga < 30000) return Promise.resolve();
    S.cargando = Promise.all([
      G.fetchAllRows('calidad_reclamos'),
      G.fetchAllRows('calidad_pac'),
      Promise.resolve(sb().from('calidad_listas').select('*')),
    ]).then(function (rs) {
      S.sinTablas = !!(rs[0].error || rs[1].error);
      if (!rs[0].error) S.reclamos = rs[0].data || [];
      if (!rs[1].error) S.pacs = (rs[1].data || []).map(function (p) { if (!Array.isArray(p.reclamo_ids)) p.reclamo_ids = []; if (Object.prototype.hasOwnProperty.call(p, 'responsable_legajo')) S.colResp = true; if (Object.prototype.hasOwnProperty.call(p, 'plazo_respuesta')) S.colPlazo = true; return p; });
      if (!rs[2].error) { S.listas = {}; (rs[2].data || []).forEach(function (r) { if (Array.isArray(r.valores)) S.listas[r.id] = r.valores; }); }
      S.cargado = true; S.ultimaCarga = Date.now();
    }).catch(function (e) { console.error('Calidad: error cargando', e); }).then(function () { S.cargando = null; });
    return S.cargando;
  }
  var COLS_REC = ['id', 'numero', 'anio', 'fecha', 'hora', 'producto', 'lote', 'vencimiento', 'vencimiento_ilegible', 'desvio', 'reclamo_cliente', 'desvio_real', 'observaciones', 'envase', 'lote_envase', 'tapa', 'cantidad', 'destino_envase', 'estado', 'controlo', 'pac_id', 'origen', 'cliente', 'comentarios', 'adjuntos', 'control_por', 'control_en', 'creado_por', 'actualizado', 'anulado_en', 'anulado_por', 'motivo_anulacion'];
  var COLS_PAC_RESP = ['responsable_legajo'];
  var COLS_PAC = ['id', 'numero', 'anio', 'fecha', 'origen', 'clasificacion', 'proceso', 'hallazgo', 'riesgo', 'opcion_riesgo', 'causa', 'correccion', 'resp_correccion', 'fecha_correccion', 'accion', 'resp_accion', 'fecha_accion', 'resp_seguimiento', 'fecha_seguimiento', 'comentarios', 'eficacia_criterio', 'eficacia_resultado', 'resp_eficacia', 'fecha_eficacia', 'eficacia_detalle', 'estado', 'reclamo_ids', 'creado_por', 'actualizado', 'anulado_en', 'anulado_por', 'motivo_anulacion'];
  function soloCols(o, cols) { var r = {}; cols.forEach(function (c) { if (o[c] !== undefined) r[c] = (o[c] === '' && /^(fecha|vencimiento|anulado_en)/.test(c)) ? null : o[c]; }); return r; }
  function guardar(tabla, obj, cols, coleccion) {
    obj.actualizado = new Date().toISOString();
    var i = coleccion.findIndex(function (x) { return x.id === obj.id; });
    if (i >= 0) coleccion[i] = obj; else coleccion.push(obj);
    if (!sb()) { toast('Sin conexión: no se pudo guardar.'); return Promise.resolve(false); }
    return Promise.resolve(sb().from(tabla).upsert(soloCols(obj, cols))).then(function (res) {
      if (res && res.error) { toast('No se pudo guardar: ' + res.error.message + (/does not exist|relation/.test(res.error.message) ? ' (¿corriste calidad.sql?)' : ''), 7000); return false; }
      return true;
    });
  }
  function siguienteNumero(col, anio) {
    return col.reduce(function (m, x) { return Number(x.anio) === anio && Number(x.numero) > m ? Number(x.numero) : m; }, 0) + 1;
  }

  // ---------------- Helpers de formulario ----------------
  function llenarSelect(sel, opciones, valor, vacio) {
    var el = typeof sel === 'string' ? $(sel) : sel;
    var ops = opciones.slice();
    if (valor && ops.indexOf(valor) === -1) ops.push(valor); // un valor viejo que ya no está en la lista no se pierde
    el.innerHTML = (vacio != null ? '<option value="">' + esc(vacio) + '</option>' : '') +
      ops.map(function (o) { return '<option value="' + esc(o) + '">' + esc(o === '' ? '—' : o) + '</option>'; }).join('');
    el.value = valor || '';
  }
  function soloLectura(modalId, saveId, anularId, x, puede) {
    var modal = $(modalId);
    var ro = anulado(x) || !puede;
    Array.prototype.forEach.call(modal.querySelectorAll('input, select, textarea'), function (el) { el.disabled = ro; });
    $(saveId).style.display = ro ? 'none' : '';
    $(anularId).style.display = (x && !anulado(x) && puede) ? '' : 'none';
    var b = modal.querySelector('.anulado-banner');
    if (anulado(x)) {
      if (!b) { b = document.createElement('div'); b.className = 'anulado-banner'; modal.querySelector('.sub').insertAdjacentElement('afterend', b); }
      b.textContent = G.anulacionTexto({ anuladoEn: x.anulado_en, anuladoPor: x.anulado_por, motivoAnulacion: x.motivo_anulacion, __genero: modalId === 'reclamo-modal' ? 'o' : 'a' });
    } else if (b) b.remove();
  }
  function descargarCSV(nombre, encabezados, filas) {
    var q = function (t) { return '"' + String(t == null ? '' : t).replace(/"/g, '""') + '"'; };
    var txt = [encabezados.map(q).join(';')].concat(filas.map(function (f) { return f.map(q).join(';'); })).join('\r\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8' }));
    a.download = nombre; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function aniosDe(col) {
    var a = {}; a[new Date().getFullYear()] = true;
    col.forEach(function (x) { if (x.anio) a[x.anio] = true; });
    return Object.keys(a).map(Number).sort(function (x, y) { return y - x; });
  }
  function mensajeSinTablas(tbody, cols) {
    tbody.innerHTML = '<tr class="day-row empty"><td colspan="' + cols + '">' + (S.sinTablas ? 'Falta crear las tablas de Calidad: corré base-de-datos/calidad.sql en Supabase.' : 'Cargando…') + '</td></tr>';
  }

  // =====================================================================
  // RECLAMOS DE PRODUCTO TERMINADO
  // =====================================================================
  var F = { anio: null, mes: '', producto: '', origen: '', desvio: '', estado: '', buscar: '' };
  function armarFiltrosReclamos() {
    var anios = aniosDe(S.reclamos);
    if (F.anio == null) F.anio = anios[0];
    llenarSelect('rq-f-anio', anios.map(String), String(F.anio));
    var m = $('rq-f-mes'); m.innerHTML = '<option value="">Todos los meses</option>' + MESES.map(function (x, i) { return '<option value="' + (i + 1) + '">' + x + '</option>'; }).join(''); m.value = F.mes;
    llenarSelect('rq-f-producto', lista('productos'), F.producto, 'Todos los productos');
    llenarSelect('rq-f-desvio', lista('desvios_reales'), F.desvio, 'Todo desvío real');
    llenarSelect('rq-f-origen', lista('origenes_reclamo'), F.origen, 'Todo origen');
    var e = $('rq-f-estado'); e.innerHTML = '<option value="">Todos los estados</option>' + ESTADOS_RECLAMO.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '<option value="__anulados">Anulados</option>'; e.value = F.estado;
  }
  function reclamosFiltrados() {
    var b = F.buscar.trim().toLowerCase();
    return S.reclamos.filter(function (r) {
      if (Number(r.anio || anioDe(r.fecha)) !== Number(F.anio)) return false;
      if (F.estado === '__anulados') { if (!anulado(r)) return false; }
      else { if (anulado(r)) return false; if (F.estado && r.estado !== F.estado) return false; }
      if (F.mes && Number(String(r.fecha || '').slice(5, 7)) !== Number(F.mes)) return false;
      if (F.producto && r.producto !== F.producto) return false;
      if (F.desvio && r.desvio_real !== F.desvio) return false;
      if (F.origen && (r.origen || '') !== F.origen) return false;
      if (b && [r.lote, r.lote_envase, r.envase, r.tapa, r.observaciones, r.reclamo_cliente, r.controlo, r.cliente, r.creado_por, String(r.numero)].join(' ').toLowerCase().indexOf(b) === -1) return false;
      return true;
    }).sort(function (a, c) { return String(c.fecha || '').localeCompare(String(a.fecha || '')) || (c.numero || 0) - (a.numero || 0); });
  }
  function badgeReclamo(r) {
    if (anulado(r)) return '<span class="cal-badge anulado">Anulado</span>';
    var cls = r.estado === 'Cerrado justificado' ? 'just' : r.estado === 'Cerrado No justificado' ? 'nojust' : 'abierto';
    return '<span class="cal-badge ' + cls + '">' + esc(r.estado || 'Abierto') + '</span>';
  }
  function renderReclamos() {
    setTimeout(G.marcarFiltros, 0);
    var tb = $('rq-body');
    if (!S.cargado || S.sinTablas) { mensajeSinTablas(tb, 15); return; }
    // Quien carga la recepción no ve los reclamos: los sigue Calidad.
    var recep = esRecepcion();
    document.body.classList.toggle('cal-recepcion', recep);
    if (recep) {
      $('rq-count').textContent = '';
      tb.innerHTML = '<tr class="day-row empty"><td colspan="15"><div class="rq-solo-carga">📝 Para cargar un reclamo tocá <b>+ Nuevo reclamo</b>.<br>Después lo sigue Calidad desde el módulo de Calidad.</div></td></tr>';
      return;
    }
    var l = reclamosFiltrados();
    $('rq-count').textContent = '(' + l.length + ')';
    if (!l.length) { tb.innerHTML = '<tr class="day-row empty"><td colspan="15">No hay reclamos con esos filtros.</td></tr>'; return; }
    var MAX = 400;
    tb.innerHTML = l.slice(0, MAX).map(function (r) {
      return '<tr class="day-row' + (anulado(r) ? ' anulado' : '') + '" data-id="' + esc(r.id) + '">' +
        '<td class="num">' + esc(r.numero) + ((r.adjuntos || []).length ? ' <span title="' + r.adjuntos.length + ' adjunto(s)">📷</span>' : '') + '</td><td class="num">' + fmtFecha(r.fecha) + '</td><td>' + esc(r.origen || '') + '</td><td>' + esc(r.cliente || '') + '</td><td>' + esc(r.producto) + '</td><td class="num">' + esc(r.lote) + '</td>' +
        '<td class="num">' + (r.vencimiento_ilegible ? '<span class="fm-hint">borroso</span>' : fmtFecha(r.vencimiento)) + '</td>' +
        '<td>' + esc(r.reclamo_cliente) + '</td><td><b>' + esc(r.desvio_real) + '</b></td><td>' + esc(r.envase) + (r.lote_envase ? ' <span class="fm-hint">' + esc(r.lote_envase) + '</span>' : '') + '</td>' +
        '<td>' + esc(r.tapa) + '</td><td>' + esc(r.destino_envase) + '</td><td>' + badgeReclamo(r) + '</td><td>' + esc(r.controlo) + '</td><td title="' + esc(r.creado_por || '') + '">' + esc(quien(r.creado_por)) + '</td></tr>';
    }).join('') + (l.length > MAX ? '<tr class="day-row empty"><td colspan="15">Se muestran los ' + MAX + ' más recientes de ' + l.length + '. Usá los filtros o el CSV para ver todo.</td></tr>' : '');
  }
  function abrirReclamo(id) {
    var r = id ? S.reclamos.find(function (x) { return x.id === id; }) : null;
    S.editRec = r ? r.id : null;
    $('rq-title').textContent = r ? 'Reclamo Nº ' + r.numero + ' / ' + r.anio : 'Nuevo reclamo';
    // El número que se le va a asignar, en gris (se confirma al guardar).
    var anioHoy = anioDe(hoy());
    $('rq-nro').textContent = r ? '' : 'Nº ' + siguienteNumero(S.reclamos, anioHoy) + ' / ' + anioHoy;
    $('rq-nro').title = r ? '' : 'Número que se le va a asignar (se confirma al guardar)';
    var miOrigen = origenDe(G.usuario());
    $('rq-sub').textContent = r ? ('Cargado por ' + (r.creado_por || '—') + (r.origen ? ' · origen: ' + r.origen : '') +
      (/\(atención al cliente\)$/.test(r.creado_por || '') ? ' · vino de Comercial › Atención al cliente: al cerrarlo, el contacto se resuelve solo con lo que pongas acá' : ''))
      : 'Lo cargás vos (' + G.usuario() + (miOrigen ? ' · ' + miOrigen : '') + ') · se numera al guardar';
    var ahora = new Date();
    var d = r || { fecha: hoy(), hora: String(ahora.getHours()).padStart(2, '0') + ':' + String(ahora.getMinutes()).padStart(2, '0'), cantidad: 1, estado: 'Abierto', origen: miOrigen };
    llenarSelect('rq-origen', lista('origenes_reclamo'), d.origen || '', '—');
    $('rq-clientenom').value = d.cliente || '';
    $('rq-comentarios').value = d.comentarios || '';
    S.fotos = (d.adjuntos || []).slice(); S.fotosBorrar = [];
    $('rq-control-por').textContent = r && r.control_por ? '· controlado por ' + quien(r.control_por) + (r.control_en ? ' el ' + fmtFecha(r.control_en) : '') : '';
    var vistos = {}; $('rq-clientes-dl').innerHTML = S.reclamos.map(function (x) { return x.cliente; }).filter(function (c) { if (!c || vistos[c]) return false; vistos[c] = true; return true; })
      .sort().map(function (c) { return '<option value="' + esc(c) + '">'; }).join('');
    $('rq-fecha').value = d.fecha || ''; $('rq-hora').value = d.hora || '';
    llenarSelect('rq-producto', lista('productos'), d.producto || '', 'Elegir producto');
    $('rq-lote').value = d.lote || ''; $('rq-venc').value = d.vencimiento || ''; $('rq-venc-ilegible').checked = !!d.vencimiento_ilegible;
    $('rq-cantidad').value = d.cantidad != null ? d.cantidad : 1;
    llenarSelect('rq-desvio', lista('desvios'), d.desvio || '', '—');
    llenarSelect('rq-cliente', lista('reclamos_cliente'), d.reclamo_cliente || '', '—');
    llenarSelect('rq-real', lista('desvios_reales'), d.desvio_real || '', 'Todavía no se controló');
    llenarSelect('rq-envase', lista('envases'), d.envase || '', '—');
    $('rq-lote-envase').value = d.lote_envase || '';
    llenarSelect('rq-tapa', lista('tapas'), d.tapa || '', '—');
    llenarSelect('rq-destino', lista('destinos'), d.destino_envase || '', '—');
    llenarSelect('rq-estado', ESTADOS_RECLAMO, d.estado || 'Abierto');
    llenarSelect('rq-controlo', lista('controladores'), d.controlo || '', '—');
    $('rq-obs').value = d.observaciones || '';
    var pac = r && r.pac_id ? S.pacs.find(function (p) { return p.id === r.pac_id; }) : null;
    $('rq-pac-link').innerHTML = pac ? 'Este reclamo está en la <a href="#" id="rq-ir-pac">acción de mejora ' + esc(codigoPac(pac)) + '</a>.' : '';
    if (pac) $('rq-ir-pac').addEventListener('click', function (e) { e.preventDefault(); cerrarReclamo(); G.irA('ncpac'); abrirPac(pac.id); });
    $('rq-venc').disabled = $('rq-venc-ilegible').checked;
    soloLectura('reclamo-modal', 'rq-save', 'rq-anular', r, G.canEdit('reclamos'));
    // A quien tiene un origen asignado se le pone solo (y no lo cambia); el resto lo elige.
    if (!r && miOrigen) $('rq-origen').disabled = true;
    // Recepción: la 2ª parte no se ve al cargar y después se ve solo de lectura.
    var recep = esRecepcion();
    $('rq-parte2').hidden = recep && !r;
    $('rq-parte2').classList.toggle('bloqueada', recep);
    if (recep) Array.prototype.forEach.call($('rq-parte2').querySelectorAll('input, select, textarea'), function (el) { el.disabled = true; });
    var editaFotos = !recep && !anulado(r) && G.canEdit('reclamos');
    $('rq-foto-label').hidden = !editaFotos;
    S.fotosEditables = editaFotos;
    renderFotos();
    if (!anulado(r) && G.canEdit('reclamos')) $('rq-venc').disabled = $('rq-venc-ilegible').checked;
    $('reclamo-overlay').classList.add('show');
  }
  function cerrarReclamo() {
    (S.fotos || []).forEach(function (f) { if (f.preview) URL.revokeObjectURL(f.preview); });
    $('reclamo-overlay').classList.remove('show'); S.editRec = null; G.cerrarSugerenciaSi('cal-rq');
  }
  // ---- Fotos del control (Google Drive) ----
  function renderFotos() {
    var box = $('rq-fotos'), l = S.fotos || [];
    if (!l.length) { box.innerHTML = '<span class="fm-hint">Sin fotos.</span>'; return; }
    box.innerHTML = l.map(function (f, i) {
      var esImg = /^image\//.test(f.contentType || '');
      var cont = f.pending
        ? (f.preview ? '<img src="' + f.preview + '" alt="">' : '📎') + '<span>' + esc(f.name) + ' <span class="fm-hint">(se sube al guardar)</span></span>'
        : (esImg ? '📷 ' : '📎 ') + (f.unidad
          ? '<a href="#" data-abrir="' + i + '" title="Abrir">' + esc(f.name || 'archivo') + '</a>'
          : '<a href="' + esc(f.url) + '" target="_blank" rel="noopener" title="Abrir en Google Drive">' + esc(f.name || 'archivo') + '</a>');
      return '<div class="rq-foto">' + cont + (S.fotosEditables ? '<button type="button" data-i="' + i + '" title="Quitar">✕</button>' : '') + '</div>';
    }).join('');
    box.querySelectorAll('a[data-abrir]').forEach(function (a) {
      a.addEventListener('click', function (ev) { ev.preventDefault(); if (G.driveAbrir) G.driveAbrir(S.fotos[Number(a.dataset.abrir)], 'calidad'); });
    });
    box.querySelectorAll('button[data-i]').forEach(function (b) {
      b.addEventListener('click', function () {
        var f = S.fotos.splice(Number(b.dataset.i), 1)[0];
        if (f && f.preview) URL.revokeObjectURL(f.preview);
        if (f && !f.pending && f.id) S.fotosBorrar.push(f);
        renderFotos();
      });
    });
  }
  // Las fotos del celular se achican (máx. 1920 px, JPEG) para que suban rápido.
  function achicar(file) {
    if (!/^image\/(jpe?g|png|webp|heic|heif)/i.test(file.type) || file.size < 1200000 || !window.createImageBitmap) return Promise.resolve(file);
    return createImageBitmap(file).then(function (bmp) {
      var k = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
      var c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      return new Promise(function (ok) { c.toBlob(function (b) { ok(b && b.size < file.size ? new File([b], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file); }, 'image/jpeg', 0.85); });
    }).catch(function () { return file; });
  }
  $('rq-foto-input').addEventListener('change', function () {
    var files = Array.prototype.slice.call(this.files || []); this.value = '';
    if (!files.length) return;
    if (!G.driveListo || !G.driveListo()) { toast('Sin conexión con la base: no se pueden cargar fotos.', 6000); return; }
    Promise.all(files.map(achicar)).then(function (fs) {
      fs.forEach(function (f) { S.fotos.push({ pending: true, file: f, name: f.name, contentType: f.type || '', sizeBytes: f.size || 0, preview: /^image\//.test(f.type) ? URL.createObjectURL(f) : '' }); });
      renderFotos();
    });
  });
  function subirFotos(r) {
    var carpetas = ['Calidad', 'Reclamos ' + r.anio, 'Reclamo Nº ' + r.numero];
    return Promise.all((S.fotos || []).map(function (f) {
      if (!f.pending) return f;
      return G.driveSubir(f.file, carpetas).then(function (up) { return { id: up.id, url: up.url || '', name: up.name, contentType: up.contentType, sizeBytes: up.sizeBytes, unidad: !!up.unidad, modulo: up.modulo || 'calidad', subido_por: G.usuario(), subido_en: new Date().toISOString() }; });
    }));
  }
  $('rq-venc-ilegible').addEventListener('change', function () { $('rq-venc').disabled = this.checked; if (this.checked) $('rq-venc').value = ''; });
  $('rq-cancel').addEventListener('click', cerrarReclamo);
  $('rq-nuevo').addEventListener('click', function () { abrirReclamo(null); });
  $('rq-body').addEventListener('click', function (e) { var tr = e.target.closest('tr[data-id]'); if (tr) abrirReclamo(tr.dataset.id); });
  $('rq-save').addEventListener('click', function () {
    var previo = S.editRec ? S.reclamos.find(function (x) { return x.id === S.editRec; }) : null;
    // La fecha es siempre la del día en que se carga (no se edita).
    var fecha = previo ? (previo.fecha || hoy()) : hoy(), producto = $('rq-producto').value;
    if (!producto) { toast('Elegí el producto.'); return; }
    var anio = anioDe(fecha);
    var recep = esRecepcion();
    // 1ª parte: recepción del reclamo
    var r = Object.assign({ estado: 'Abierto' }, previo || { id: nuevoId('rec'), creado_por: G.usuario(), anio: anio, numero: siguienteNumero(S.reclamos, anio) }, {
      fecha: fecha, hora: $('rq-hora').value, producto: producto, lote: $('rq-lote').value.trim(),
      vencimiento: $('rq-venc-ilegible').checked ? '' : $('rq-venc').value, vencimiento_ilegible: $('rq-venc-ilegible').checked,
      cantidad: Number($('rq-cantidad').value) || 1, desvio: $('rq-desvio').value, reclamo_cliente: $('rq-cliente').value,
      origen: $('rq-origen').value, cliente: $('rq-clientenom').value.trim(), comentarios: $('rq-comentarios').value.trim(),
    });
    // 2ª parte: control en fábrica (solo Calidad)
    if (!recep) {
      Object.assign(r, {
        desvio_real: $('rq-real').value, envase: $('rq-envase').value, lote_envase: $('rq-lote-envase').value.trim(), tapa: $('rq-tapa').value,
        destino_envase: $('rq-destino').value, estado: $('rq-estado').value || 'Abierto', controlo: $('rq-controlo').value, observaciones: $('rq-obs').value.trim(),
      });
      if (!r.control_por && (r.desvio_real || r.estado !== 'Abierto' || r.controlo)) { r.control_por = G.usuario(); r.control_en = new Date().toISOString(); }
    }
    if (previo && Number(previo.anio) !== anio) { r.anio = anio; r.numero = siguienteNumero(S.reclamos, anio); }
    if (r.estado !== 'Abierto' && !r.desvio_real) { toast('Para cerrar el reclamo cargá el desvío real que se comprobó.'); return; }
    var hayPend = (S.fotos || []).some(function (f) { return f.pending; });
    var btn = $('rq-save'); btn.disabled = true; btn.textContent = hayPend ? 'Subiendo fotos…' : 'Guardando…';
    var borrar = (S.fotosBorrar || []).slice();
    (recep ? Promise.resolve(r.adjuntos || []) : subirFotos(r)).then(function (adj) {
      r.adjuntos = adj;
      return guardar('calidad_reclamos', r, COLS_REC, S.reclamos);
    }, function (e) {
      toast('No se pudieron subir las fotos a Google Drive: ' + (e && e.message || e) + '. No se guardó el reclamo.', 8000);
      return false;
    }).then(function (ok) {
      btn.disabled = false; btn.textContent = 'Guardar';
      if (!ok) return;
      if (G.driveBorrar) borrar.forEach(function (f) { G.driveBorrar(f.id, f.modulo || 'calidad', !!f.unidad); });
      cerrarReclamo();
      if (F.anio !== anio) F.anio = anio;
      armarFiltrosReclamos(); renderReclamos();
      toast(previo ? 'Reclamo guardado.' : 'Reclamo Nº ' + r.numero + ' cargado.');
      if (!previo) revisarLoteRepetido(r);
    });
  });
  $('rq-anular').addEventListener('click', function () {
    var r = S.reclamos.find(function (x) { return x.id === S.editRec; });
    if (!r) return;
    G.pedirMotivo('Anular reclamo Nº ' + r.numero, r.producto + ' · lote ' + (r.lote || '—') + '. Queda registrado como anulado y no cuenta en los indicadores.', function (motivo) {
      var a = Object.assign({}, r, { anulado_en: new Date().toISOString(), anulado_por: G.usuario(), motivo_anulacion: motivo });
      guardar('calidad_reclamos', a, COLS_REC, S.reclamos).then(function (ok) { if (ok) { cerrarReclamo(); renderReclamos(); toast('Reclamo anulado.'); } });
    });
  });
  ['rq-f-anio', 'rq-f-mes', 'rq-f-producto', 'rq-f-origen', 'rq-f-desvio', 'rq-f-estado'].forEach(function (id) {
    $(id).addEventListener('change', function () {
      var k = { 'rq-f-anio': 'anio', 'rq-f-mes': 'mes', 'rq-f-producto': 'producto', 'rq-f-origen': 'origen', 'rq-f-desvio': 'desvio', 'rq-f-estado': 'estado' }[id];
      F[k] = k === 'anio' ? Number(this.value) : this.value; renderReclamos();
    });
  });
  $('rq-f-buscar').addEventListener('input', function () { F.buscar = this.value; renderReclamos(); });
  $('rq-csv').addEventListener('click', function () {
    var l = reclamosFiltrados();
    descargarCSV('reclamos-PT-' + F.anio + '.csv', ['Nº', 'Mes', 'Fecha', 'Producto', 'Lote', 'Hora', 'Vto', 'Desvío', 'Reclamo de cliente', 'Desvío real', 'Observaciones', 'Envase', 'Lote de envase', 'Tapa', 'Cantidad', 'Destino de envase', 'Estado', 'Controló', 'Origen', 'Cliente', 'Cargado por', 'Comentarios (recepción)', 'Controlado por', 'Fotos'],
      l.slice().reverse().map(function (r) {
        return [r.numero, r.fecha ? MESES[Number(r.fecha.slice(5, 7)) - 1] : '', fmtFecha(r.fecha), r.producto, r.lote, r.hora, r.vencimiento_ilegible ? 'BORROSO' : fmtFecha(r.vencimiento), r.desvio, r.reclamo_cliente,
          r.desvio_real, r.observaciones, r.envase, r.lote_envase, r.tapa, r.cantidad, r.destino_envase, anulado(r) ? 'ANULADO' : r.estado, r.controlo, r.origen || '', r.cliente || '', r.creado_por || '', r.comentarios || '', r.control_por || '', (r.adjuntos || []).map(function (a) { return a.url || a.name; }).join(' ')];
      }));
  });

  // =====================================================================
  // NC / PAC
  // =====================================================================
  var FP = { anio: null, estado: '__pendientes', clasif: '', proceso: '', origen: '', buscar: '' };
  function pacVencida(p) {
    if (anulado(p) || p.estado === 'Cerrada') return false;
    var h = hoy();
    return !!((p.fecha_accion && p.fecha_accion < h) || (p.fecha_correccion && p.fecha_correccion < h && !p.accion));
  }
  function eficaciaPendiente(p) {
    return !anulado(p) && p.estado !== 'Cerrada' && !p.eficacia_resultado && p.fecha_eficacia && p.fecha_eficacia <= hoy();
  }
  function armarFiltrosPac() {
    var anios = aniosDe(S.pacs);
    if (FP.anio == null) FP.anio = 0;
    var a = $('pq-f-anio'); a.innerHTML = '<option value="0">Todos los años</option>' + anios.map(function (x) { return '<option value="' + x + '">' + x + '</option>'; }).join(''); a.value = String(FP.anio);
    var e = $('pq-f-estado');
    e.innerHTML = '<option value="__pendientes">Pendientes (abiertas y en gestión)</option><option value="__vencidas">Con acción vencida</option><option value="">Todas</option>' +
      ESTADOS_PAC.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '<option value="__anuladas">Anuladas</option>';
    e.value = FP.estado;
    llenarSelect('pq-f-clasif', lista('clasificaciones'), FP.clasif, 'Toda clasificación');
    llenarSelect('pq-f-proceso', lista('procesos'), FP.proceso, 'Todo proceso');
    llenarSelect('pq-f-origen', lista('origenes'), FP.origen, 'Todo origen');
  }
  function pacsFiltradas() {
    var b = FP.buscar.trim().toLowerCase();
    return S.pacs.filter(function (p) {
      if (FP.anio && Number(p.anio) !== Number(FP.anio)) return false;
      if (FP.estado === '__anuladas') { if (!anulado(p)) return false; }
      else {
        if (anulado(p)) return false;
        if (FP.estado === '__pendientes' && p.estado === 'Cerrada') return false;
        if (FP.estado === '__vencidas' && !pacVencida(p)) return false;
        if (FP.estado && FP.estado.indexOf('__') !== 0 && p.estado !== FP.estado) return false;
      }
      if (FP.clasif && p.clasificacion !== FP.clasif) return false;
      if (FP.proceso && p.proceso !== FP.proceso) return false;
      if (FP.origen && p.origen !== FP.origen) return false;
      if (b && [p.hallazgo, p.causa, p.correccion, p.accion, p.comentarios, codigoPac(p), p.resp_accion].join(' ').toLowerCase().indexOf(b) === -1) return false;
      return true;
    }).sort(function (a, c) { return (Number(c.anio) - Number(a.anio)) || (Number(c.numero) - Number(a.numero)); });
  }
  function badgePac(p) {
    if (anulado(p)) return '<span class="cal-badge anulado">Anulada</span>';
    var cls = p.estado === 'Cerrada' ? 'cerrada' : p.estado === 'En gestión' ? 'gestion' : 'abierto';
    return '<span class="cal-badge ' + cls + '">' + esc(p.estado || 'Abierta') + '</span>';
  }
  function renderPacs() {
    setTimeout(G.marcarFiltros, 0);
    var tb = $('pq-body');
    if (!S.cargado || S.sinTablas) { mensajeSinTablas(tb, 11); return; }
    var l = pacsFiltradas();
    $('pq-count').textContent = '(' + l.length + ')';
    if (!l.length) { tb.innerHTML = '<tr class="day-row empty"><td colspan="11">No hay acciones de mejora con esos filtros.</td></tr>'; return; }
    tb.innerHTML = l.map(function (p) {
      var venc = pacVencida(p);
      var ef = p.eficacia_resultado ? esc(p.eficacia_resultado) : (eficaciaPendiente(p) ? '<span class="cal-vencida">Pendiente</span>' : '<span class="fm-hint">—</span>');
      return '<tr class="day-row' + (anulado(p) ? ' anulado' : '') + '" data-id="' + esc(p.id) + '">' +
        '<td class="num"><b>' + esc(codigoPac(p)) + '</b></td><td class="num">' + fmtFecha(p.fecha) + '</td><td>' + esc(p.origen) + '</td><td>' + esc(p.clasificacion) + '</td><td>' + esc(p.proceso) + '</td>' +
        '<td class="hallazgo" title="' + esc(p.hallazgo) + '">' + esc(p.hallazgo) + '</td>' +
        '<td>' + (p.riesgo ? '<span class="cal-badge ' + esc(String(p.riesgo).toLowerCase()) + '">' + esc(p.riesgo) + '</span>' : '') + '</td>' +
        '<td>' + esc(p.resp_accion) + (p.responsable_legajo ? (p.resp_completo_en ? ' <span title="El responsable completó los puntos 2, 3 y 4">✍</span>' : ' <span title="Esperando al responsable (puntos 2, 3 y 4)">⏳</span>') : '') + '</td><td class="num' + (venc ? ' cal-vencida' : '') + '">' + fmtFecha(p.fecha_accion) + (venc ? ' ⚠' : '') + '</td>' +
        '<td>' + ef + '</td><td>' + badgePac(p) + '</td></tr>';
    }).join('');
  }
  var CAMPOS_PAC = { 'pq-fecha': 'fecha', 'pq-hallazgo': 'hallazgo', 'pq-causa': 'causa', 'pq-correccion': 'correccion', 'pq-fecha-c': 'fecha_correccion', 'pq-accion': 'accion',
    'pq-fecha-ac': 'fecha_accion', 'pq-fecha-seg': 'fecha_seguimiento', 'pq-comentarios': 'comentarios', 'pq-ef-criterio': 'eficacia_criterio', 'pq-fecha-ef': 'fecha_eficacia', 'pq-ef-detalle': 'eficacia_detalle' };
  var SELECTS_PAC = { 'pq-origen': ['origen', 'origenes'], 'pq-clasif': ['clasificacion', 'clasificaciones'], 'pq-proceso': ['proceso', 'procesos'], 'pq-riesgo': ['riesgo', 'riesgos'],
    'pq-opcion': ['opcion_riesgo', 'opciones_riesgo'], 'pq-resp-c': ['resp_correccion', 'responsables'], 'pq-resp-ac': ['resp_accion', 'responsables'],
    'pq-resp-seg': ['resp_seguimiento', 'responsables'], 'pq-resp-ef': ['resp_eficacia', 'responsables'] };
  // Empleados con permiso de Calidad (⚙ → Calidad → Personal de Calidad)
  function cargarPersonal(forzar) {
    if (S.personal && !forzar) return Promise.resolve(S.personal);
    if (!sb() || !sb().rpc) return Promise.resolve([]);
    return Promise.resolve(sb().rpc('calidad_personal')).then(function (res) {
      var d = res && res.data;
      if (res && !res.error && d && d.ok) { S.personal = d.empleados || []; S.colResp = true; }
      else S.personal = S.personal || [];
      return S.personal;
    }).catch(function () { return S.personal || []; });
  }
  function nombreEmp(e) { return e ? (e.apellido || '') + ', ' + (e.nombre || '') : ''; }
  function empPorLegajo(l) { return (S.personal || []).find(function (e) { return Number(e.legajo) === Number(l); }); }
  function llenarResponsable(valor) {
    var sel = $('pq-responsable');
    var l = (S.personal || []).filter(function (e) { return e.calidad_acciones || Number(e.legajo) === Number(valor); });
    sel.innerHTML = '<option value="">— Sin asignar (lo completa Calidad) —</option>' + l.map(function (e) {
      return '<option value="' + e.legajo + '">' + esc(nombreEmp(e)) + ' · leg. ' + e.legajo + (e.sector ? ' · ' + esc(e.sector) : '') + '</option>';
    }).join('');
    if (valor && !l.length) sel.innerHTML += '<option value="' + esc(valor) + '">Legajo ' + esc(valor) + '</option>';
    sel.value = valor ? String(valor) : '';
    var hint = sel.parentNode.querySelector('.pq-sin-personal');
    if (!l.length && !hint) { hint = document.createElement('div'); hint.className = 'fm-hint pq-sin-personal'; sel.parentNode.appendChild(hint); }
    if (hint) hint.textContent = l.length ? '' : 'Nadie tiene todavía el permiso "Responsable de acciones": asignalo en ⚙ → Calidad → Personal de Calidad.';
  }
  // ---- Aviso por mail al responsable (función avisos-calidad) ----
  function avisarAsignacion(p, reenvio) {
    var sbx = sb();
    if (!sbx || !sbx.functions) return Promise.resolve();
    var emp = empPorLegajo(p.responsable_legajo), nom = emp ? nombreEmp(emp) : 'El responsable';
    return Promise.resolve(sbx.functions.invoke('avisos-calidad', { body: { accion: 'asignado', pac_id: p.id } })).then(function (r) {
      if (r && !r.error && r.data) {
        if (r.data.ok) toast((reenvio ? 'Aviso reenviado: ' : 'Le avisamos por mail a ') + (r.data.nombre || nom) + ' (' + r.data.para + ').', 6000);
        else if (r.data.sin_email) toast((r.data.nombre || nom) + ' no tiene email cargado en su ficha: avisale vos (o cargá su email en RR.HH. → ficha del empleado).', 9000);
        return;
      }
      var st = r && r.error && r.error.context && r.error.context.status;
      if (st === 404 || /failed to send|failed to fetch/i.test((r && r.error && r.error.message) || '')) { toast('Los avisos por mail todavía no están activados (falta publicar la función avisos-calidad): avisale vos a ' + nom + '.', 8000); return; }
      return (r.error.context && r.error.context.json ? r.error.context.json().catch(function () { return {}; }) : Promise.resolve({})).then(function (j) {
        toast('No se pudo mandar el mail a ' + nom + ': ' + ((j && j.error) || 'error') + '. Avisale vos.', 9000);
      });
    }).catch(function () { toast('No se pudo mandar el mail a ' + nom + '. Avisale vos.', 7000); });
  }
  var TIPO_AVISO = { asignado: 'asignación', sin_responder: 'recordatorio (sin responder)', accion_vencida: 'recordatorio (fecha vencida)' };
  function mostrarAvisos(p) {
    var est = $('pq-resp-estado'), sbx = sb();
    if (!sbx || !est) return;
    Promise.resolve(sbx.from('calidad_avisos').select('*').eq('pac_id', p.id).order('creado', { ascending: false }).limit(3)).then(function (r) {
      if (!r || r.error || !$('pac-overlay').classList.contains('show') || S.editPac !== p.id) return;
      var viejo = est.querySelector('.pq-avisos'); if (viejo) viejo.remove();
      var l = r.data || [];
      if (!l.length) return;
      var div = document.createElement('span'); div.className = 'pq-avisos';
      div.innerHTML = l.map(function (a) {
        var f = new Date(a.creado), fh = isNaN(f) ? '' : f.toLocaleDateString('es-AR') + ' ' + f.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
        return a.ok ? '✉ ' + esc(TIPO_AVISO[a.tipo] || a.tipo) + ' enviado el ' + fh + ' a ' + esc((a.para || []).join(', '))
          : '<span class="mal">⚠ ' + esc(TIPO_AVISO[a.tipo] || a.tipo) + ' del ' + fh + ' no salió: ' + esc(a.error || '') + '</span>';
      }).join('<br>');
      est.appendChild(div);
    });
  }
  function abrirPac(id, precarga) {
    var p = id ? S.pacs.find(function (x) { return x.id === id; }) : null;
    cargarPersonal().then(function () { if ($('pac-overlay').classList.contains('show')) { var v = $('pq-responsable').value || (p && p.responsable_legajo) || ''; llenarResponsable(v); soloLectura('pac-modal', 'pq-save', 'pq-anular', p, G.canEdit('ncpac')); } });
    S.editPac = p ? p.id : null;
    if (!p) S.pacDesdeReclamos = precarga && precarga.reclamo_ids ? precarga.reclamo_ids.slice() : null;
    var d = p || Object.assign({ fecha: hoy(), estado: 'Abierta' }, precarga || {});
    $('pq-title').textContent = p ? 'Acción de mejora ' + codigoPac(p) : 'Nueva acción de mejora';
    $('pq-sub').textContent = p ? ('RG-0801 · cargada por ' + (p.creado_por || '—')) : 'RG-0801 · se le asigna un número al guardar';
    Object.keys(CAMPOS_PAC).forEach(function (k) { $(k).value = d[CAMPOS_PAC[k]] || ''; });
    Object.keys(SELECTS_PAC).forEach(function (k) { llenarSelect(k, lista(SELECTS_PAC[k][1]), d[SELECTS_PAC[k][0]] || '', '—'); });
    llenarSelect('pq-ef-resultado', RESULTADOS_EFICACIA.slice(1), d.eficacia_resultado || '', 'Pendiente');
    llenarSelect('pq-estado', ESTADOS_PAC, d.estado || 'Abierta');
    llenarResponsable(d.responsable_legajo || '');
    $('pq-plazo').value = d.plazo_respuesta || '';
    $('pq-plazo-f').hidden = !S.colPlazo;
    var est = $('pq-resp-estado');
    if (p && p.responsable_legajo) {
      est.hidden = false;
      est.innerHTML = p.resp_completo_en ? '✍ ' + esc(p.resp_completo_por || 'El responsable') + ' completó los puntos 2, 3 y 4 el ' + fmtFecha(p.resp_completo_en) + '.'
        : '⏳ Esperando que el responsable complete los puntos 2, 3 y 4 desde el fichaje' + (p.plazo_respuesta ? ' (plazo: ' + fmtFecha(p.plazo_respuesta) + ')' : '') + '.' +
          (G.canEdit('ncpac') && !anulado(p) ? '<button type="button" class="pq-reenviar" id="pq-reenviar" title="Le manda de nuevo el mail con la acción asignada">✉ Reenviar aviso</button>' : '');
      var rb = $('pq-reenviar');
      if (rb) rb.addEventListener('click', function () { rb.disabled = true; avisarAsignacion(p, true).then(function () { rb.disabled = false; mostrarAvisos(p); }); });
      mostrarAvisos(p);
    } else est.hidden = true;
    var ids = (p ? p.reclamo_ids : S.pacDesdeReclamos) || [];
    $('pq-reclamos').textContent = ids.length ? 'Reclamos vinculados: ' + ids.map(function (rid) { var r = S.reclamos.find(function (x) { return x.id === rid; }); return r ? 'Nº ' + r.numero : ''; }).filter(Boolean).join(', ') : '';
    soloLectura('pac-modal', 'pq-save', 'pq-anular', p, G.canEdit('ncpac'));
    $('pq-imprimir').style.display = p ? '' : 'none';
    $('pac-overlay').classList.add('show');
  }
  function cerrarPac() { $('pac-overlay').classList.remove('show'); S.editPac = null; S.pacDesdeReclamos = null; }
  $('pq-cancel').addEventListener('click', cerrarPac);
  // al elegir responsable, plazo para responder sugerido: 7 días (se puede cambiar)
  $('pq-responsable').addEventListener('change', function () {
    if (this.value && !$('pq-plazo').value) $('pq-plazo').value = G.sumarDias($('pq-fecha').value || hoy(), 7);
  });
  $('pq-nuevo').addEventListener('click', function () { abrirPac(null); });
  $('pq-body').addEventListener('click', function (e) { var tr = e.target.closest('tr[data-id]'); if (tr) abrirPac(tr.dataset.id); });
  $('pq-save').addEventListener('click', function () {
    var previo = S.editPac ? S.pacs.find(function (x) { return x.id === S.editPac; }) : null;
    var fecha = $('pq-fecha').value;
    if (!fecha) { toast('Poné la fecha.'); return; }
    if (!$('pq-hallazgo').value.trim()) { toast('Describí el hallazgo.'); return; }
    var anio = anioDe(fecha);
    var p = Object.assign({}, previo || { id: nuevoId('pac'), creado_por: G.usuario(), anio: anio, numero: siguienteNumero(S.pacs, anio), reclamo_ids: S.pacDesdeReclamos || [] });
    Object.keys(CAMPOS_PAC).forEach(function (k) { p[CAMPOS_PAC[k]] = $(k).value.trim(); });
    Object.keys(SELECTS_PAC).forEach(function (k) { p[SELECTS_PAC[k][0]] = $(k).value; });
    p.eficacia_resultado = $('pq-ef-resultado').value; p.estado = $('pq-estado').value || 'Abierta';
    var respL = $('pq-responsable').value;
    p.responsable_legajo = respL ? Number(respL) : null;
    if (S.colPlazo) p.plazo_respuesta = p.responsable_legajo ? ($('pq-plazo').value || null) : null;
    // El responsable figura también en la corrección y en la acción si estaban vacías.
    var re = empPorLegajo(respL);
    if (re) { if (!p.resp_correccion) p.resp_correccion = nombreEmp(re); if (!p.resp_accion) p.resp_accion = nombreEmp(re); }
    if (previo && Number(previo.anio) !== anio) { p.anio = anio; p.numero = siguienteNumero(S.pacs, anio); }
    if (p.estado === 'Cerrada' && !p.eficacia_resultado) { toast('Antes de cerrarla, cargá el resultado de la verificación de eficacia (o "No aplica").', 6000); return; }
    var vinculados = previo ? [] : (S.pacDesdeReclamos || []);
    if (p.responsable_legajo && !S.colResp) { toast('Para asignar un responsable falta correr base-de-datos/calidad-empleados.sql en Supabase.', 7000); return; }
    var respNuevo = p.responsable_legajo && (!previo || Number(previo.responsable_legajo || 0) !== p.responsable_legajo);
    guardar('calidad_pac', p, S.colResp ? COLS_PAC.concat(COLS_PAC_RESP, S.colPlazo ? ['plazo_respuesta'] : []) : COLS_PAC, S.pacs).then(function (ok) {
      if (!ok) return;
      if (respNuevo) avisarAsignacion(p);
      vinculados.forEach(function (rid) {
        var r = S.reclamos.find(function (x) { return x.id === rid; });
        if (r) guardar('calidad_reclamos', Object.assign({}, r, { pac_id: p.id }), COLS_REC, S.reclamos);
      });
      cerrarPac(); armarFiltrosPac(); renderPacs();
      toast(previo ? 'Acción de mejora guardada.' : 'Acción de mejora ' + codigoPac(p) + ' creada.');
    });
  });
  $('pq-anular').addEventListener('click', function () {
    var p = S.pacs.find(function (x) { return x.id === S.editPac; });
    if (!p) return;
    G.pedirMotivo('Anular acción de mejora ' + codigoPac(p), 'Queda registrada como anulada y su número no se vuelve a usar.', function (motivo) {
      var a = Object.assign({}, p, { anulado_en: new Date().toISOString(), anulado_por: G.usuario(), motivo_anulacion: motivo });
      guardar('calidad_pac', a, COLS_PAC, S.pacs).then(function (ok) { if (ok) { cerrarPac(); renderPacs(); toast('Acción de mejora anulada.'); } });
    });
  });
  $('pq-imprimir').addEventListener('click', function () {
    var p = S.pacs.find(function (x) { return x.id === S.editPac; });
    if (p) imprimirPac(p);
  });
  ['pq-f-anio', 'pq-f-estado', 'pq-f-clasif', 'pq-f-proceso', 'pq-f-origen'].forEach(function (id) {
    $(id).addEventListener('change', function () {
      var k = { 'pq-f-anio': 'anio', 'pq-f-estado': 'estado', 'pq-f-clasif': 'clasif', 'pq-f-proceso': 'proceso', 'pq-f-origen': 'origen' }[id];
      FP[k] = k === 'anio' ? Number(this.value) : this.value; renderPacs();
    });
  });
  $('pq-f-buscar').addEventListener('input', function () { FP.buscar = this.value; renderPacs(); });
  $('pq-csv').addEventListener('click', function () {
    var l = pacsFiltradas();
    descargarCSV('nc-pac.csv', ['nº', 'Fecha', 'Año', 'Mes', 'Origen', 'Clasificación', 'Proceso', 'Hallazgo', 'Riesgo', 'Opciones para abordar riesgos', 'Causa', 'Corrección', 'Responsable C', 'Fecha límite C',
      'Acción correctiva / de mejora', 'Responsable AC', 'Fecha límite AC', 'Responsable seguimiento', 'Fecha seguimiento AC', 'Comentarios', 'Criterio de eficacia', 'Verificación de eficacia', 'Responsable eficacia', 'Fecha eficacia', 'Detalles eficacia', 'Estado'],
      l.slice().reverse().map(function (p) {
        return [codigoPac(p), fmtFecha(p.fecha), p.anio, p.fecha ? MESES[Number(p.fecha.slice(5, 7)) - 1] : '', p.origen, p.clasificacion, p.proceso, p.hallazgo, p.riesgo, p.opcion_riesgo, p.causa, p.correccion, p.resp_correccion,
          fmtFecha(p.fecha_correccion), p.accion, p.resp_accion, fmtFecha(p.fecha_accion), p.resp_seguimiento, fmtFecha(p.fecha_seguimiento), p.comentarios, p.eficacia_criterio, p.eficacia_resultado || 'Pendiente', p.resp_eficacia,
          fmtFecha(p.fecha_eficacia), p.eficacia_detalle, anulado(p) ? 'ANULADA' : p.estado];
      }));
  });
  function imprimirPac(p) {
    var anul = anulado(p);
    var col = p.estado === 'Cerrada' ? '#16a34a' : p.estado === 'En gestión' ? '#2ba9e0' : '#d48f00';
    var texto = function (t) { return '<div class="texto">' + esc(t || '—') + '</div>'; };
    var vinc = (p.reclamo_ids || []).map(function (rid) { return S.reclamos.find(function (x) { return x.id === rid; }); }).filter(Boolean);
    G.imprimirDocumento({
      tipo: 'Acción de mejora', numero: codigoPac(p), fecha: p.fecha, codigo: 'RG-0801',
      estado: { texto: anul ? 'Anulada' : (p.estado || 'Abierta'), color: anul ? '#e1251b' : col },
      anulado: anul ? G.anulacionTexto({ anuladoEn: p.anulado_en, anuladoPor: p.anulado_por, motivoAnulacion: p.motivo_anulacion }) : null,
      bloques: [
        { titulo: '1 · Hallazgo', html: '<div class="cols">' + G.impKV([['Origen', p.origen], ['Clasificación', p.clasificacion]]) + G.impKV([['Proceso', p.proceso], ['Riesgo', p.riesgo]]) + '</div>' + texto(p.hallazgo) },
        { titulo: '2 · Riesgo y causa', html: G.impKV([['Opción para abordar el riesgo', p.opcion_riesgo], ['Causa', p.causa || '—']]) },
        { titulo: '3 · Corrección', html: texto(p.correccion) + G.impKV([['Responsable', p.resp_correccion], ['Fecha límite', G.impFecha(p.fecha_correccion)]]) },
        { titulo: '4 · Acción correctiva / de mejora', html: texto(p.accion) + G.impKV([['Responsable', p.resp_accion], ['Fecha límite de implementación', G.impFecha(p.fecha_accion)]]) },
        { titulo: '5 · Seguimiento', html: G.impKV([['Responsable', p.resp_seguimiento], ['Fecha', G.impFecha(p.fecha_seguimiento)], ['Comentarios', p.comentarios || '—']]) },
        { titulo: '6 · Verificación de eficacia', html: G.impKV([['Criterio', p.eficacia_criterio || '—'], ['Resultado', p.eficacia_resultado || 'Pendiente'], ['Responsable', p.resp_eficacia], ['Fecha', G.impFecha(p.fecha_eficacia)], ['Detalles', p.eficacia_detalle || '—']]) },
        vinc.length ? { titulo: 'Reclamos vinculados', html: G.impTabla([{ t: 'Nº' }, { t: 'Fecha' }, { t: 'Producto' }, { t: 'Lote' }, { t: 'Desvío real' }],
          vinc.map(function (r) { return [String(r.numero), G.impFecha(r.fecha), esc(r.producto), esc(r.lote), esc(r.desvio_real)]; })) } : null,
      ],
      firmas: ['Responsable de la acción', 'Responsable del SGC', 'Verificó la eficacia'],
    });
  }

  // =====================================================================
  // INDICADORES — mismo estilo que los tableros de Comercial y RR.HH.
  // =====================================================================
  var OK = '#16a34a', MAL = '#e1251b', AMBAR = '#d48f00', GRIS = '#94a1ab';
  var PALETA = ['#223c7e', '#2ba9e0', '#e1251b', '#16a34a', '#d48f00', '#8b5cf6', '#3456a8', '#db2777', '#0d9488', '#94a1ab'];
  var MES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  var FD = { anio: null, desde: 1, hasta: 12, producto: '', origen: '' };
  function armarFiltrosDash() {
    var anios = aniosDe(S.reclamos.concat(S.pacs));
    if (FD.anio == null) {
      FD.anio = anios[0];
      if (FD.anio === new Date().getFullYear()) FD.hasta = new Date().getMonth() + 1; // año en curso: hasta el mes actual
    }
    llenarSelect('cd-anio', anios.map(String), String(FD.anio));
    ['cd-desde', 'cd-hasta'].forEach(function (id) {
      var el = $(id);
      el.innerHTML = MESES.map(function (m, i) { return '<option value="' + (i + 1) + '">' + m.charAt(0).toUpperCase() + m.slice(1) + '</option>'; }).join('');
      el.value = String(id === 'cd-desde' ? FD.desde : FD.hasta);
    });
    llenarSelect('cd-producto', lista('productos'), FD.producto, 'Todos');
    llenarSelect('cd-origen', lista('origenes_reclamo'), FD.origen, 'Todos');
  }
  function enPeriodo(x) {
    if (anulado(x) || !x.fecha) return false;
    var m = Number(String(x.fecha).slice(5, 7));
    return Number(String(x.fecha).slice(0, 4)) === Number(FD.anio) && m >= FD.desde && m <= FD.hasta;
  }
  function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }
  function kpiCard(o) {
    return '<div class="cq-card cq-kpi" style="--c:' + o.c + '"><div class="top"><div class="ico">' + o.ico + '</div><div class="lab">' + o.lab + '</div></div>' +
      '<div class="val"' + (o.vc ? ' style="color:' + o.vc + '"' : '') + '>' + o.val + '</div>' + (o.sub ? '<div class="sub">' + o.sub + '</div>' : '') + (o.extra || '') + '</div>';
  }
  function tag(t, bien) {
    return '<span class="tag" style="background:' + (bien ? 'rgba(22,163,74,.12)' : 'rgba(225,37,27,.12)') + ';color:' + (bien ? OK : MAL) + '">' + t + '</span>';
  }
  function donutSVG(items, size, grosor) {
    var r = (size - grosor) / 2, C = 2 * Math.PI * r, tot = items.reduce(function (s, x) { return s + x.v; }, 0) || 1;
    var gap = items.filter(function (x) { return x.v > 0; }).length > 1 ? 2 : 0, off = 0, segs = '';
    items.forEach(function (x) {
      if (!(x.v > 0)) return;
      var len = x.v / tot * C, vis = Math.max(len - gap, 0.5);
      segs += '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + x.c + '" stroke-width="' + grosor + '" stroke-dasharray="' + vis + ' ' + (C - vis) + '" stroke-dashoffset="' + (-off) + '"><title>' + esc(x.t || '') + '</title></circle>';
      off += len;
    });
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '"><circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="#eef1f4" stroke-width="' + grosor + '"/>' + segs + '</svg>';
  }
  // Dona con el total al centro y leyenda con cantidad y %. colores: {etiqueta: color} opcional.
  function dona(id, filas, centro, colores, max) {
    var el = $(id);
    var tot = filas.reduce(function (s, x) { return s + x.count; }, 0);
    if (!tot) { el.innerHTML = '<div class="cq-empty">Sin datos para el período.</div>'; return; }
    max = max || 7;
    var vis = filas.slice(0, max);
    if (filas.length > max) vis.push({ label: 'Otros', count: filas.slice(max).reduce(function (s, x) { return s + x.count; }, 0) });
    vis.forEach(function (x, i) { x.c = (colores && colores[x.label]) || (x.label === 'Otros' ? GRIS : PALETA[i % PALETA.length]); });
    el.innerHTML = '<div class="cq-donut-wrap"><div class="cq-donut">' +
      donutSVG(vis.map(function (x) { return { v: x.count, c: x.c, t: x.label + ': ' + x.count + ' (' + (x.count / tot * 100).toFixed(1) + '%)' }; }), 180, 28) +
      '<div class="center"><b>' + tot.toLocaleString('es-AR') + '</b><span>' + esc(centro) + '</span></div></div>' +
      '<div class="cq-dleg">' + vis.map(function (x) {
        return '<div class="r"><i style="background:' + x.c + '"></i><span style="color:var(--cq-ink)">' + esc(x.label) + '</span><b>' + x.count.toLocaleString('es-AR') + '</b><span>' + (x.count / tot * 100).toFixed(1) + '%</span></div>';
      }).join('') + '</div></div>';
  }
  // Ranking horizontal: cada fila {label, total, parte, sub}. Barra gris = total, de color = parte.
  function ranking(id, filas, color, valFn) {
    var el = $(id);
    if (!filas.length) { el.innerHTML = '<div class="cq-empty">Sin datos para el período.</div>'; return; }
    var max = Math.max.apply(null, filas.map(function (x) { return Math.max(x.total || 0, x.parte || 0); })) || 1;
    el.innerHTML = filas.map(function (x) {
      return '<div class="cq-hrow" title="' + esc(x.label + (x.sub ? '\n' + x.sub : '')) + '"><div class="hl">' + esc(x.label) + '</div>' +
        '<div class="cq-htrack">' + (x.total != null ? '<div class="b" style="width:' + (x.total / max * 100) + '%;background:#cfd6dd"></div>' : '') +
        '<div class="b" style="width:' + Math.max((x.parte || 0) / max * 100, x.parte ? 1.5 : 0) + '%;background:' + color + '"></div></div>' +
        '<div class="hv" style="color:' + color + '">' + (valFn ? valFn(x) : x.parte) + '</div>' + (x.sub ? '<div class="cq-hsub">' + esc(x.sub) + '</div>' : '') + '</div>';
    }).join('');
  }
  function agrupar(list, keyFn) {
    var o = {};
    list.forEach(function (x) { var k = keyFn(x); if (k == null || k === '') return; (o[k] = o[k] || []).push(x); });
    return o;
  }
  function renderDash() {
    if (!S.cargado) return;
    if (S.sinTablas) { $('cd-kpis').innerHTML = '<div class="cq-empty">Falta crear las tablas de Calidad: corré base-de-datos/calidad.sql en Supabase.</div>'; return; }
    var periodoTxt = (FD.desde === FD.hasta ? MESES[FD.desde - 1] : MESES[FD.desde - 1] + ' a ' + MESES[FD.hasta - 1]) + ' ' + FD.anio;
    $('cd-sub').textContent = (FD.producto || 'Todos los productos') + (FD.origen ? ' · origen ' + FD.origen : '') + ' · ' + periodoTxt + ' · Reclamos de PT (RG-0802) y acciones de mejora (RG-0801)';
    var rec = S.reclamos.filter(function (r) { return enPeriodo(r) && (!FD.producto || r.producto === FD.producto) && (!FD.origen || (r.origen || '') === FD.origen); });
    var just = rec.filter(justificado), nojust = rec.filter(function (r) { return r.estado === 'Cerrado No justificado'; }), abiertos = rec.filter(function (r) { return r.estado === 'Abierto'; });
    var cerrados = just.length + nojust.length;
    var unid = rec.reduce(function (t, r) { return t + (Number(r.cantidad) || 0); }, 0);

    // Variación del último mes con datos contra el anterior
    var porMes = [];
    for (var m = 1; m <= 12; m++) porMes.push(S.reclamos.filter(function (r) { return !anulado(r) && r.fecha && Number(r.fecha.slice(0, 4)) === Number(FD.anio) && Number(r.fecha.slice(5, 7)) === m && (!FD.producto || r.producto === FD.producto) && (!FD.origen || (r.origen || '') === FD.origen); }));
    var ult = -1; for (var i = FD.hasta - 1; i >= FD.desde - 1; i--) { if (porMes[i].length) { ult = i; break; } }
    var variacion = null, varTxt = 'Sin datos';
    if (ult > 0 && porMes[ult - 1].length) { variacion = (porMes[ult].length / porMes[ult - 1].length - 1) * 100; varTxt = MES_CORTO[ult] + ' vs ' + MES_CORTO[ult - 1]; }
    else if (ult >= 0) varTxt = 'Sin datos del mes anterior';
    var meses = ult >= 0 ? (ult - (FD.desde - 1) + 1) : 0;
    var desvioTop = G.tally(just, function (r) { return r.desvio_real; })[0];
    var lotesRep = Object.values(agrupar(just.filter(function (r) { return loteValido(r.lote); }), function (r) { return r.producto + '|' + r.lote; })).filter(function (g) { return g.length >= 2; }).length;

    $('cd-kpis').innerHTML = [
      kpiCard({ c: '#3456a8', ico: '📦', lab: 'Reclamos del período', val: rec.length.toLocaleString('es-AR'), sub: meses ? 'Promedio ' + Math.round(rec.length / meses) + ' por mes' : '' }),
      kpiCard({ c: MAL, ico: '🔎', lab: 'Justificados', val: cerrados ? pct(just.length, cerrados) + '%' : '—', vc: cerrados ? MAL : GRIS, sub: just.length + ' de ' + cerrados + ' cerrados' }),
      kpiCard({ c: OK, ico: '✅', lab: 'No justificados', val: cerrados ? pct(nojust.length, cerrados) + '%' : '—', vc: cerrados ? OK : GRIS, sub: 'El control no encontró el desvío' }),
      kpiCard({ c: AMBAR, ico: '⏳', lab: 'Abiertos', val: abiertos.length, vc: abiertos.length ? AMBAR : OK, sub: abiertos.length ? 'Sin cerrar todavía' : 'Todo cerrado', extra: abiertos.length ? '' : tag('Al día', true) }),
      kpiCard({ c: '#2ba9e0', ico: '🔁', lab: 'Variación vs mes anterior', val: variacion == null ? '—' : (variacion >= 0 ? '+' : '') + variacion.toFixed(0) + '%', vc: variacion == null ? GRIS : (variacion <= 0 ? OK : MAL), sub: varTxt }),
      kpiCard({ c: '#223c7e', ico: '🧴', lab: 'Unidades devueltas', val: unid.toLocaleString('es-AR'), sub: 'Envases reclamados' }),
      kpiCard({ c: '#8b5cf6', ico: '🧪', lab: 'Desvío más frecuente', val: desvioTop ? esc(desvioTop.label) : '—', sub: desvioTop ? desvioTop.count + ' justificados (' + pct(desvioTop.count, just.length) + '%)' : '' }),
      kpiCard({ c: '#db2777', ico: '🏷️', lab: 'Lotes con 2+ justificados', val: lotesRep, vc: lotesRep ? MAL : OK, sub: 'Ver el detalle más abajo' }),
    ].join('');
    $('cd-kpis').querySelector('.cq-kpi:nth-child(7) .val').style.fontSize = '20px';

    // Evolución mensual: barras apiladas justificado / no justificado / abierto
    var Hpx = 200, visM = [];
    for (var k = FD.desde - 1; k <= FD.hasta - 1; k++) visM.push(k);
    var maxV = Math.max.apply(null, visM.map(function (k) { return porMes[k].length; }).concat([1])) * 1.12;
    var ev = '<div class="cq-vchart" style="min-width:' + (visM.length * 42) + 'px">';
    [0.25, 0.5, 0.75, 1].forEach(function (f) { ev += '<div class="cq-vgrid" style="bottom:' + (f * Hpx + 30) + 'px"></div>'; });
    ev += '<div class="cq-vcols">';
    visM.forEach(function (k) {
      var l = porMes[k], j = l.filter(justificado).length, n = l.filter(function (r) { return r.estado === 'Cerrado No justificado'; }).length, a = l.length - j - n;
      var h = l.length / maxV * Hpx;
      var seg = function (v, c) { return v ? '<div style="height:' + (v / l.length * h) + 'px;background:' + c + '"></div>' : ''; };
      ev += '<div class="cq-vcol" title="' + esc(MESES[k] + ' ' + FD.anio + '\nReclamos: ' + l.length + '\nJustificados: ' + j + '\nNo justificados: ' + n + '\nAbiertos: ' + a) + '"><div class="cq-vplot" style="height:' + Hpx + 'px">' +
        (l.length ? '<div class="cq-vlab" style="bottom:' + (h + 6) + 'px">' + l.length + '</div>' : '') +
        '<div class="cq-vstack" style="height:' + h + 'px">' + seg(j, MAL) + seg(n, OK) + seg(a, AMBAR) + '</div></div><div class="cq-vx">' + MES_CORTO[k] + '</div></div>';
    });
    ev += '</div></div>';
    $('cd-evol').innerHTML = rec.length ? ev : '<div class="cq-empty">Sin reclamos en el período.</div>';

    var colDesvio = { 'SIN GUSTO': OK, 'MG: plastico': MAL, 'MG: cloro': '#2ba9e0', 'MG: otro': AMBAR, 'EE: insecto': '#8b5cf6', 'EE: precinto/tapa': '#223c7e', 'EE: otro': '#3456a8' };
    dona('cd-dona-desvio', G.tally(rec.filter(function (r) { return r.desvio_real; }), function (r) { return r.desvio_real; }), 'reclamos controlados', colDesvio);
    dona('cd-dona-producto', G.tally(rec, function (r) { return r.producto; }), 'reclamos');
    // Por origen (quién lo cargó: planta, sucursal, distribuidor…)
    // Reclamos totales por tipo (lo que reclamó el cliente, agrupado MG / EE / …)
    var gt = agrupar(rec, tipoReclamo);
    ranking('cd-tipos', Object.keys(gt).map(function (kk) {
      var l = gt[kk];
      return { label: kk, total: l.length, parte: l.filter(justificado).length };
    }).sort(function (a, b) { return b.total - a.total; }), MAL, function (x) { return x.total + ' <span style="color:var(--muted);font-weight:500">(' + pct(x.total, rec.length) + '%)</span>'; });
    $('cd-tipos-total').textContent = rec.length + ' reclamos del período';
    var porOrigen = agrupar(rec, function (r) { return r.origen || 'Sin origen'; });
    ranking('cd-origen-rk', Object.keys(porOrigen).map(function (kk) {
      var l = porOrigen[kk], c = l.filter(justificado).length;
      return { label: kk, total: l.length, parte: c, sub: l.length + ' reclamos · ' + c + ' justificados' };
    }).sort(function (a, b) { return b.total - a.total; }), '#0d9488', function (x) { return String(x.total); });

    // Reclamado vs confirmado
    var porCliente = agrupar(rec, function (r) { return r.reclamo_cliente; });
    ranking('cd-cliente', Object.keys(porCliente).map(function (kk) {
      var l = porCliente[kk], c = l.filter(justificado).length;
      return { label: kk, total: l.length, parte: c, sub: l.length + ' reclamados · ' + c + ' confirmados (' + pct(c, l.length) + '%)' };
    }).sort(function (a, b) { return b.total - a.total; }), MAL, function (x) { return pct(x.parte, x.total) + '%'; });

    function porProveedor(campo) {
      var g = agrupar(rec, function (r) { return r[campo]; });
      return Object.keys(g).map(function (kk) {
        var l = g[kk], j = l.filter(justificado).length;
        return { label: kk, total: l.length, parte: j, sub: j + ' justificados de ' + l.length + ' reclamos (' + pct(j, l.length) + '%)' };
      }).filter(function (x) { return x.total; }).sort(function (a, b) { return b.parte - a.parte || b.total - a.total; });
    }
    ranking('cd-envase', porProveedor('envase'), '#8b5cf6', function (x) { return x.parte; });
    ranking('cd-tapa', porProveedor('tapa'), AMBAR, function (x) { return x.parte; });

    // Lotes repetidos
    var gl = agrupar(just.filter(function (r) { return loteValido(r.lote); }), function (r) { return r.producto + '|' + r.lote; });
    var lotes = Object.keys(gl).map(function (kk) { return gl[kk]; }).filter(function (g) { return g.length >= 2; }).sort(function (a, b) { return b.length - a.length; }).slice(0, 15);
    var maxL = lotes.length ? lotes[0].length : 1;
    $('cd-lotes').innerHTML = lotes.length ? '<thead><tr><th>Producto</th><th>Lote</th><th class="num">Justificados</th><th>Desvío principal</th><th>Envases</th><th>Último</th><th>Acción de mejora</th></tr></thead><tbody>' +
      lotes.map(function (g) {
        var d = G.tally(g, function (r) { return r.desvio_real; })[0], env = G.tally(g, function (r) { return r.envase; }).map(function (x) { return x.label; }).join(', ');
        var ultimo = g.reduce(function (m, r) { return r.fecha > m ? r.fecha : m; }, '');
        var pac = g.map(function (r) { return r.pac_id; }).filter(Boolean)[0];
        var p = pac && S.pacs.find(function (x) { return x.id === pac; });
        return '<tr><td><b>' + esc(g[0].producto) + '</b></td><td class="num">' + esc(g[0].lote) + '</td>' +
          '<td class="num"><div style="display:flex;align-items:center;gap:8px;justify-content:flex-end"><div style="width:70px;height:6px;border-radius:3px;background:var(--cq-track);overflow:hidden"><div style="height:100%;width:' + (g.length / maxL * 100) + '%;background:' + MAL + '"></div></div><b style="min-width:22px;color:' + MAL + '">' + g.length + '</b></div></td>' +
          '<td>' + esc(d ? d.label : '') + '</td><td>' + esc(env) + '</td><td class="num">' + fmtFecha(ultimo) + '</td>' +
          '<td>' + (p ? '<span class="cal-badge gestion">' + esc(codigoPac(p)) + '</span>' : '<span style="color:var(--cq-muted)">—</span>') + '</td></tr>';
      }).join('') + '</tbody>' : '<tbody><tr><td class="cq-empty">No hay lotes con 2 o más reclamos justificados en el período.</td></tr></tbody>';

    // ---- NC / PAC ----
    var pac = S.pacs.filter(enPeriodo);
    var pendTodas = S.pacs.filter(function (p) { return !anulado(p) && p.estado !== 'Cerrada'; });
    var vencidas = pendTodas.filter(pacVencida);
    var conEf = pac.filter(function (p) { return p.eficacia_resultado === 'Efectiva' || p.eficacia_resultado === 'No efectiva'; });
    var efectivas = conEf.filter(function (p) { return p.eficacia_resultado === 'Efectiva'; }).length;
    var cerradasP = pac.filter(function (p) { return p.estado === 'Cerrada'; }).length;
    $('cd-kpis-pac').innerHTML = [
      kpiCard({ c: '#3456a8', ico: '📋', lab: 'Acciones de mejora del período', val: pac.length, sub: pac.filter(function (p) { return /^NC/.test(p.clasificacion || ''); }).length + ' no conformidades' }),
      kpiCard({ c: OK, ico: '✔️', lab: 'Cerradas', val: pac.length ? pct(cerradasP, pac.length) + '%' : '—', vc: pac.length ? OK : GRIS, sub: cerradasP + ' de ' + pac.length }),
      kpiCard({ c: vencidas.length ? MAL : OK, ico: vencidas.length ? '⚠️' : '📅', lab: 'Con acción vencida', val: vencidas.length, vc: vencidas.length ? MAL : OK, sub: pendTodas.length + ' pendientes en total', extra: vencidas.length ? tag('Requiere seguimiento', false) : tag('Al día', true) }),
      kpiCard({ c: '#8b5cf6', ico: '🎯', lab: 'Eficacia verificada', val: conEf.length ? pct(efectivas, conEf.length) + '%' : '—', vc: conEf.length ? (efectivas === conEf.length ? OK : AMBAR) : GRIS, sub: conEf.length ? efectivas + ' efectivas de ' + conEf.length + ' verificadas' : 'Ninguna verificada en el período' }),
    ].join('');
    dona('cd-dona-estado', G.tally(pac, function (p) { return p.estado; }), 'acciones', { 'Cerrada': OK, 'En gestión': '#2ba9e0', 'Abierta': AMBAR });
    ranking('cd-clasif', G.tally(pac, function (p) { return p.clasificacion; }).map(function (x) { return { label: x.label, parte: x.count }; }), MAL);
    ranking('cd-origen', G.tally(pac, function (p) { return p.origen; }).map(function (x) { return { label: x.label, parte: x.count }; }), '#2ba9e0');
    var gp = agrupar(pac, function (p) { return p.proceso; });
    ranking('cd-proceso', Object.keys(gp).map(function (kk) {
      var l = gp[kk], pe = l.filter(function (p) { return p.estado !== 'Cerrada'; }).length;
      return { label: kk, total: l.length, parte: pe, sub: l.length + ' en total · ' + pe + ' pendientes' };
    }).sort(function (a, b) { return b.total - a.total; }), AMBAR, function (x) { return x.parte + ' / ' + x.total; });
    var hoyS = hoy();
    $('cd-vencidas').innerHTML = vencidas.length ? '<thead><tr><th>Nº</th><th>Hallazgo</th><th>Responsable</th><th class="num">Venció</th><th class="num">Atraso</th></tr></thead><tbody>' +
      vencidas.sort(function (a, b) { return String(a.fecha_accion || a.fecha_correccion).localeCompare(String(b.fecha_accion || b.fecha_correccion)); }).map(function (p) {
        var f = p.fecha_accion || p.fecha_correccion;
        return '<tr class="link" data-pac="' + esc(p.id) + '"><td><b>' + esc(codigoPac(p)) + '</b></td><td style="max-width:190px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="' + esc(p.hallazgo) + '">' + esc(p.hallazgo) + '</td>' +
          '<td>' + esc(p.resp_accion || p.resp_correccion || '—') + '</td><td class="num">' + fmtFecha(f) + '</td><td class="num" style="color:' + MAL + ';font-weight:800">' + G.difDias(f, hoyS) + ' días</td></tr>';
      }).join('') + '</tbody>' : '<tbody><tr><td class="cq-empty">No hay acciones vencidas. 👌</td></tr></tbody>';
    // Muestreo diario (RO-0206): lo dibuja calidad-muestreo.js con los mismos helpers
    if (window.Muestreo && window.Muestreo.dash) window.Muestreo.dash({ anio: FD.anio, desde: FD.desde, hasta: FD.hasta }, { kpiCard: kpiCard, ranking: ranking, tag: tag, MES_CORTO: MES_CORTO });
  }
  $('cd-vencidas').addEventListener('click', function (e) { var tr = e.target.closest('tr[data-pac]'); if (tr) abrirPac(tr.dataset.pac); });
  $('cd-anio').addEventListener('change', function () { FD.anio = Number(this.value); renderDash(); });
  $('cd-desde').addEventListener('change', function () { FD.desde = Number(this.value); if (FD.hasta < FD.desde) FD.hasta = FD.desde; armarFiltrosDash(); renderDash(); });
  $('cd-hasta').addEventListener('change', function () { FD.hasta = Number(this.value); if (FD.desde > FD.hasta) FD.desde = FD.hasta; armarFiltrosDash(); renderDash(); });
  $('cd-producto').addEventListener('change', function () { FD.producto = this.value; renderDash(); });
  $('cd-origen').addEventListener('change', function () { FD.origen = this.value; renderDash(); });
  $('cd-todo').addEventListener('click', function () { FD.desde = 1; FD.hasta = 12; armarFiltrosDash(); renderDash(); });

  // =====================================================================
  // ⚙ → Calidad → Listas
  // =====================================================================
  function renderListas() {
    var cont = $('cal-listas');
    cont.innerHTML = '<div class="fm-hint">Cargando…</div>';
    cargar().then(function () {
      if (S.sinTablas) { cont.innerHTML = '<div class="fm-hint">Falta crear las tablas de Calidad: corré base-de-datos/calidad.sql en Supabase.</div>'; return; }
      cont.innerHTML = '';
      var editaListas = G.canEdit('reclamos') || G.canEdit('ncpac');
      if (editaListas) LISTAS.forEach(function (L) {
        var box = document.createElement('div'); box.className = 'cal-lista'; box.dataset.lista = L.id;
        var valores = lista(L.id).slice();
        function pintar() {
          box.innerHTML = '<h4>' + esc(L.nombre) + ' <span style="font-weight:400;text-transform:none;">· ' + esc(L.para) + '</span></h4><div class="cal-chips">' +
            (valores.length ? valores.map(function (v, i) { return '<span class="cal-chip">' + esc(v) + '<button type="button" data-i="' + i + '" title="Sacar de la lista">✕</button></span>'; }).join('') : '<span class="fm-hint">Vacía</span>') +
            '</div><div class="addrow"><input type="text" maxlength="80" placeholder="Agregar…"><button class="btn" type="button">+</button></div>';
          box.querySelectorAll('.cal-chip button').forEach(function (b) { b.addEventListener('click', function () { valores.splice(Number(b.dataset.i), 1); guardarLista(L.id, valores); pintar(); }); });
          var inp = box.querySelector('input');
          function agregar() { var v = inp.value.trim(); if (!v) return; if (valores.indexOf(v) === -1) { valores.push(v); guardarLista(L.id, valores); } pintar(); box.querySelector('input').focus(); }
          box.querySelector('.addrow button').addEventListener('click', agregar);
          inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') agregar(); });
        }
        pintar();
        cont.appendChild(box);
      });
      cont.appendChild(boxPersonal());
      if (window.Muestreo && (G.canEdit('muestreo') || G.tabPermiso('muestreo') === 'ver')) cont.appendChild(window.Muestreo.boxReferencias());
      if (editaListas) cont.appendChild(boxCargadores());
    });
  }
  // Personal de Calidad: qué empleados cargan reclamos desde el fichaje (1ª parte)
  // y quiénes pueden ser responsables de acciones de mejora (puntos 2, 3 y 4).
  function boxPersonal() {
    var box = document.createElement('div'); box.className = 'cal-lista cal-personal-box'; box.dataset.lista = 'personal';
    var q = '', soloCon = false;
    function pintar() {
      var l = (S.personal || []).filter(function (e) {
        if (soloCon && !e.calidad_reclamos && !e.calidad_acciones && !e.calidad_muestreo) return false;
        return !q || (nombreEmp(e) + ' ' + e.legajo + ' ' + (e.sector || '')).toLowerCase().indexOf(q) !== -1;
      });
      var conR = (S.personal || []).filter(function (e) { return e.calidad_reclamos; }).length, conA = (S.personal || []).filter(function (e) { return e.calidad_acciones; }).length;
      // Muestreo diario: columna solo si ya se corrió calidad-muestreo.sql
      var colMu = (S.personal || []).some(function (e) { return Object.prototype.hasOwnProperty.call(e, 'calidad_muestreo'); });
      var conM = (S.personal || []).filter(function (e) { return e.calidad_muestreo; }).length;
      box.innerHTML = '<h4>Personal de Calidad <span style="font-weight:400;text-transform:none;">· entran con su legajo y PIN desde el fichaje o el link "Reclamos y acciones de mejora" del ingreso</span></h4>' +
        (!S.colResp ? '<div class="fm-hint">Falta correr <b>base-de-datos/calidad-empleados.sql</b> en Supabase para asignar estos permisos.</div>' :
        '<div class="fm-hint" style="margin-bottom:6px;">' + conR + ' cargan reclamos · ' + conA + ' son responsables de acciones de mejora' + (colMu ? ' · ' + conM + ' cargan el muestreo diario' : '') + '. Los que cargan reclamos no ven los reclamos después: los sigue Calidad.</div>' +
        '<div class="addrow" style="margin-bottom:6px;"><input type="search" class="pers-q" placeholder="Buscar empleado…" value="' + esc(q) + '"><label class="cal-check" style="white-space:nowrap;"><input type="checkbox" class="pers-solo"' + (soloCon ? ' checked' : '') + '> Solo con permiso</label></div>' +
        '<div class="cal-personal"><table><thead><tr><th>Empleado</th><th>Sector</th><th class="c">📝 Carga reclamos</th><th>Origen de sus reclamos</th><th class="c">🛠 Responsable de acciones</th>' + (colMu ? '<th class="c">🧪 Carga el muestreo</th>' : '') + '</tr></thead><tbody>' +
        (l.length ? l.map(function (e) {
          return '<tr data-leg="' + e.legajo + '"><td>' + esc(nombreEmp(e)) + ' <span class="fm-hint">leg. ' + e.legajo + '</span></td><td>' + esc(e.sector || '') + '</td>' +
            '<td class="c"><input type="checkbox" class="p-rec"' + (e.calidad_reclamos ? ' checked' : '') + '></td>' +
            '<td><select class="p-ori"><option value="">Lo elige al cargar</option>' + lista('origenes_reclamo').map(function (o) { return '<option' + (o === e.calidad_origen ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select></td>' +
            '<td class="c"><input type="checkbox" class="p-acc"' + (e.calidad_acciones ? ' checked' : '') + '></td>' +
            (colMu ? '<td class="c"><input type="checkbox" class="p-mue"' + (e.calidad_muestreo ? ' checked' : '') + '></td>' : '') + '</tr>';
        }).join('') : '<tr><td colspan="6" class="fm-hint">No hay empleados que coincidan.</td></tr>') + '</tbody></table></div>');
      var iq = box.querySelector('.pers-q');
      if (iq) iq.addEventListener('input', function () { q = this.value.toLowerCase().trim(); var pos = this.selectionStart; pintar(); var n = box.querySelector('.pers-q'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} });
      var so = box.querySelector('.pers-solo');
      if (so) so.addEventListener('change', function () { soloCon = this.checked; pintar(); });
      box.querySelectorAll('tr[data-leg]').forEach(function (tr) {
        var e = empPorLegajo(tr.dataset.leg);
        function grabar() {
          var nuevo = { r: tr.querySelector('.p-rec').checked, a: tr.querySelector('.p-acc').checked, o: tr.querySelector('.p-ori').value };
          if (!G.canEdit('reclamos') && !G.canEdit('ncpac')) { toast('Tu perfil no puede cambiar estos permisos.'); pintar(); return; }
          Promise.resolve(sb().rpc('calidad_set_personal', { p_legajo: Number(e.legajo), p_reclamos: nuevo.r, p_acciones: nuevo.a, p_origen: nuevo.o })).then(function (res) {
            var d = res && res.data;
            if (res && !res.error && d && d.ok) {
              e.calidad_reclamos = nuevo.r; e.calidad_acciones = nuevo.a; e.calidad_origen = nuevo.o;
              toast(nombreEmp(e) + ': ' + (nuevo.r || nuevo.a ? [nuevo.r ? 'carga reclamos' + (nuevo.o ? ' (' + nuevo.o + ')' : '') : '', nuevo.a ? 'responsable de acciones' : ''].filter(Boolean).join(' y ') : 'sin permisos de Calidad') + '.');
            } else { toast('No se pudo guardar el permiso' + (d && d.motivo === 'sin_permiso' ? ': tu perfil necesita Editar en Reclamos o Acciones de mejora.' : '.')); }
            pintar();
          });
        }
        tr.querySelectorAll('.p-rec, .p-acc, .p-ori').forEach(function (el) { el.addEventListener('change', grabar); });
        var mu = tr.querySelector('.p-mue');
        if (mu) mu.addEventListener('change', function () {
          var val = mu.checked;
          if (!G.canEdit('muestreo') && !G.canEdit('reclamos') && !G.canEdit('ncpac')) { toast('Tu perfil no puede cambiar estos permisos.'); pintar(); return; }
          Promise.resolve(sb().rpc('calidad_set_muestreo', { p_legajo: Number(e.legajo), p_muestreo: val })).then(function (res) {
            var d = res && res.data;
            if (res && !res.error && d && d.ok) { e.calidad_muestreo = val; toast(nombreEmp(e) + (val ? ': carga el muestreo diario desde el fichaje.' : ': ya no carga el muestreo diario.')); }
            else toast('No se pudo guardar el permiso' + (d && d.motivo === 'sin_permiso' ? ': tu perfil necesita Editar en Muestreo diario.' : '.'));
            pintar();
          });
        });
      });
    }
    box.innerHTML = '<h4>Personal de Calidad</h4><div class="fm-hint">Cargando empleados…</div>';
    cargarPersonal(true).then(pintar);
    return box;
  }
  // Quién carga reclamos y desde dónde: el origen se le pone solo a cada reclamo que carga.
  function boxCargadores() {
    var box = document.createElement('div'); box.className = 'cal-lista cal-cargadores'; box.dataset.lista = 'cargadores';
    var filas = cargadores().map(function (c) { return { email: c.email, origen: c.origen || '' }; });
    var emails = [];
    function opcionesOrigen(sel) { return '<option value="">— origen —</option>' + lista('origenes_reclamo').map(function (o) { return '<option' + (o === sel ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join(''); }
    function pintar() {
      box.innerHTML = '<h4>Usuarios de Gestión que cargan reclamos <span style="font-weight:400;text-transform:none;">· (con email) cargan solo la recepción (1ª parte), el origen se pone solo y no ven la lista de reclamos</span></h4>' +
        (filas.length ? filas.map(function (f, i) {
          return '<div class="cal-carg"><span class="em" title="' + esc(f.email) + '">' + esc(f.email) + '</span><select data-i="' + i + '">' + opcionesOrigen(f.origen) + '</select><button type="button" class="btn" data-x="' + i + '" title="Sacar">✕</button></div>';
        }).join('') : '<div class="fm-hint">Nadie asignado todavía: cada uno elige el origen al cargar.</div>') +
        '<div class="addrow"><input type="email" list="cal-carg-dl" placeholder="email de quien carga…"><datalist id="cal-carg-dl">' + emails.map(function (e) { return '<option value="' + esc(e) + '">'; }).join('') + '</datalist>' +
        '<select class="nuevo-origen">' + opcionesOrigen('') + '</select><button class="btn" type="button">+</button></div>';
      box.querySelectorAll('select[data-i]').forEach(function (sel) { sel.addEventListener('change', function () { filas[Number(sel.dataset.i)].origen = sel.value; guardarLista('cargadores', filas); }); });
      box.querySelectorAll('button[data-x]').forEach(function (b) { b.addEventListener('click', function () { filas.splice(Number(b.dataset.x), 1); guardarLista('cargadores', filas); pintar(); }); });
      var inp = box.querySelector('.addrow input'), so = box.querySelector('.nuevo-origen');
      box.querySelector('.addrow button').addEventListener('click', function () {
        var e = inp.value.trim().toLowerCase();
        if (!e) return;
        if (!so.value) { toast('Elegí el origen de esa persona.'); return; }
        var ya = filas.find(function (f) { return f.email === e; });
        if (ya) ya.origen = so.value; else filas.push({ email: e, origen: so.value });
        guardarLista('cargadores', filas); pintar();
      });
    }
    pintar();
    if (sb()) Promise.resolve(sb().from('usuarios').select('email')).then(function (res) {
      if (res && !res.error) { emails = (res.data || []).map(function (u) { return u.email; }).filter(Boolean).sort(); pintar(); }
    }).catch(function () {});
    return box;
  }
  function guardarLista(id, valores) {
    S.listas[id] = valores.slice();
    if (!sb()) return;
    Promise.resolve(sb().from('calidad_listas').upsert({ id: id, valores: valores })).then(function (res) { if (res && res.error) toast('No se pudo guardar la lista: ' + res.error.message); });
  }

  // =====================================================================
  // SIFONCITO: sugerencias de calidad
  // =====================================================================
  // a) Al cargar un reclamo: si el mismo lote (o el mismo lote de envase)
  //    ya junta 3 o más reclamos, propone abrir una NC/PAC con todo armado.
  function resumenDesvios(rs) {
    var t = G.tally(rs, function (r) { return r.desvio_real || r.reclamo_cliente || r.desvio; });
    return t.map(function (x) { return x.count + ' ' + x.label; }).join(', ');
  }
  function revisarLoteRepetido(r) {
    if (!G.canEdit('ncpac')) return;
    var vig = S.reclamos.filter(function (x) { return !anulado(x) && x.estado !== 'Cerrado No justificado'; });
    var grupos = [];
    if (loteValido(r.lote) && r.producto) grupos.push({ clave: 'cal-lote:' + r.producto + '|' + r.lote, que: 'el lote <b>' + esc(r.lote) + '</b> de <b>' + esc(r.producto) + '</b>',
      rs: vig.filter(function (x) { return x.producto === r.producto && x.lote === r.lote; }), origen: 'RECLAMO DE CLIENTE', proceso: 'PRODUCCIÓN',
      hall: 'Reclamos repetidos del lote ' + r.lote + ' de ' + r.producto });
    if (r.envase && loteValido(r.lote_envase)) grupos.push({ clave: 'cal-envase:' + r.envase + '|' + r.lote_envase, que: 'los envases de <b>' + esc(r.envase) + '</b> lote <b>' + esc(r.lote_envase) + '</b>',
      rs: vig.filter(function (x) { return x.envase === r.envase && x.lote_envase === r.lote_envase; }), origen: 'PROVEEDOR', proceso: 'COMPRAS',
      hall: 'Reclamos repetidos con envases de ' + r.envase + ' lote ' + r.lote_envase });
    G.memListo().then(function () {
      var g = grupos.find(function (x) { return x.rs.length >= 3 && !x.rs.some(function (y) { return y.pac_id; }) && G.memPuede(x.clave); });
      if (!g) return;
      var detalle = resumenDesvios(g.rs);
      G.sugerir(G.conMemoria({ id: 'cal-rq:' + g.clave, titulo: 'Sifoncito: esto se repite',
        texto: 'Ya van <b>' + g.rs.length + ' reclamos</b> con ' + g.que + ' (' + esc(detalle) + '). ¿Abrís una acción de mejora para investigarlo? Te la dejo armada.',
        textoNunca: 'No para este lote',
        botones: [{ texto: 'Abrir acción de mejora', pri: true, accion: function () {
          abrirPac(null, { origen: g.origen, clasificacion: 'NC MENOR', proceso: g.proceso, riesgo: 'MEDIO',
            hallazgo: g.hall + ': ' + g.rs.length + ' reclamos (Nº ' + g.rs.map(function (x) { return x.numero; }).join(', ') + '). Desvíos: ' + detalle + '.',
            reclamo_ids: g.rs.map(function (x) { return x.id; }) });
        } }] }, g.clave, 14));
    });
  }
  // b) Al entrar a NC/PAC: acciones vencidas y eficacia sin verificar.
  function revisarPacsPendientes() {
    if (S.revisado.pac) return;
    S.revisado.pac = true;
    G.memListo().then(function () {
      if (!G.memPuede('cal-pac-vencidas')) return;
      var vencidas = S.pacs.filter(pacVencida), efic = S.pacs.filter(function (p) { return eficaciaPendiente(p) && !pacVencida(p); });
      // Las que el responsable completó (puntos 2, 3 y 4) en los últimos 30 días y Calidad todavía no siguió
      var hace30 = new Date(Date.now() - 30 * 864e5).toISOString();
      var compl = S.pacs.filter(function (p) { return !anulado(p) && p.estado !== 'Cerrada' && p.resp_completo_en && p.resp_completo_en >= hace30 && !p.fecha_seguimiento && !pacVencida(p) && !eficaciaPendiente(p); });
      if (!vencidas.length && !efic.length && !compl.length) return;
      var ul = document.createElement('ul'); ul.className = 'sug-lista';
      compl.concat(vencidas).concat(efic).slice(0, 8).forEach(function (p) {
        var li = document.createElement('li');
        var v = pacVencida(p), c = compl.indexOf(p) !== -1;
        li.innerHTML = '<span><b>' + esc(codigoPac(p)) + '</b> · ' + esc(String(p.hallazgo || '').slice(0, 70)) + '<small>' +
          (c ? '✍ ' + esc(String(p.resp_completo_por || 'El responsable').replace(/^Legajo \d+ · /, '')) + ' completó los puntos 2, 3 y 4 el ' + fmtFecha(p.resp_completo_en) + ': revisalo y seguí con el seguimiento' : v ? 'Acción vencida el ' + fmtFecha(p.fecha_accion || p.fecha_correccion) + ' · ' + esc(p.resp_accion || p.resp_correccion || 'sin responsable') : 'Verificar eficacia (desde el ' + fmtFecha(p.fecha_eficacia) + ') · ' + esc(p.resp_eficacia || 'sin responsable')) +
          '</small></span><button type="button">Abrir</button>';
        li.querySelector('button').addEventListener('click', function () { window.AyudaAnafer.cerrarSugerencia(); abrirPac(p.id); });
        ul.appendChild(li);
      });
      var partes = [];
      if (compl.length) partes.push('<b>' + compl.length + '</b> que su responsable ya completó');
      if (vencidas.length) partes.push('<b>' + vencidas.length + '</b> con la acción vencida');
      if (efic.length) partes.push('<b>' + efic.length + '</b> esperando la verificación de eficacia');
      G.sugerir(G.conMemoria({ id: 'cal-pac-vencidas', titulo: 'Sifoncito: acciones de mejora pendientes', texto: 'Hay ' + partes.join(' y ') + ':', cuerpo: ul,
        textoAhoraNo: 'Mañana me recordás', textoNunca: 'No me avises más de esto' }, 'cal-pac-vencidas', 1));
    });
  }
  // c) Al entrar a Reclamos: los que siguen abiertos hace más de una semana.
  function revisarReclamosAbiertos() {
    if (S.revisado.rec) return;
    S.revisado.rec = true;
    G.memListo().then(function () {
      if (!G.memPuede('cal-rq-abiertos')) return;
      var limite = G.sumarDias(hoy(), -7);
      var ab = S.reclamos.filter(function (r) { return !anulado(r) && r.estado === 'Abierto' && r.fecha && r.fecha <= limite; });
      if (!ab.length) return;
      G.sugerir(G.conMemoria({ id: 'cal-rq-abiertos', titulo: 'Sifoncito: reclamos sin cerrar',
        texto: 'Hay <b>' + ab.length + ' reclamo' + (ab.length > 1 ? 's' : '') + '</b> abierto' + (ab.length > 1 ? 's' : '') + ' hace más de una semana (el más viejo, Nº ' + ab.sort(function (a, b) { return a.fecha.localeCompare(b.fecha); })[0].numero + ' del ' + fmtFecha(ab[0].fecha) + '). ¿Los vemos?',
        textoAhoraNo: 'Mañana me recordás', textoNunca: 'No me avises más de esto',
        botones: [{ texto: 'Ver los abiertos', pri: true, accion: function () { F.estado = 'Abierto'; F.anio = Number(ab[0].anio || anioDe(ab[0].fecha)); F.mes = ''; armarFiltrosReclamos(); renderReclamos(); G.marcarFiltros(); } }] }, 'cal-rq-abiertos', 1));
    });
  }

  // ✕ Limpiar: vuelve a los filtros de entrada
  document.querySelectorAll('.fbar-limpiar[data-limpiar]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.limpiar === 'rq') { F = { anio: null, mes: '', producto: '', desvio: '', estado: '', buscar: '' }; $('rq-f-buscar').value = ''; armarFiltrosReclamos(); renderReclamos(); }
      if (b.dataset.limpiar === 'pq') { FP = { anio: null, estado: '__pendientes', clasif: '', proceso: '', origen: '', buscar: '' }; $('pq-f-buscar').value = ''; armarFiltrosPac(); renderPacs(); }
      G.marcarFiltros();
    });
  });

  // ---------------- Entrada a cada pestaña ----------------
  function mostrar(v) {
    if (v === 'reclamos') { if (!S.cargado) mensajeSinTablas($('rq-body'), 12); }
    if (v === 'ncpac') { if (!S.cargado) mensajeSinTablas($('pq-body'), 11); }
    cargar().then(function () {
      if (G.vista() !== v) return;
      if (v === 'reclamos') { armarFiltrosReclamos(); renderReclamos(); if (!S.sinTablas) revisarReclamosAbiertos(); }
      if (v === 'ncpac') { armarFiltrosPac(); renderPacs(); if (!S.sinTablas) revisarPacsPendientes(); }
      G.marcarFiltros();
      if (v === 'calidash') { armarFiltrosDash(); renderDash(); }
    });
  }

  window.Calidad = { mostrar: mostrar, renderListas: renderListas, abrirReclamo: abrirReclamo, abrirPac: abrirPac, recargar: function () { return cargar(true); } };
})();
