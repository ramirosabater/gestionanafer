/* =====================================================================
   Gestión Anafer — Atención al cliente › REGISTRO DE CONTACTOS
   ---------------------------------------------------------------------
   La oficina comercial anota cada contacto con un cliente (llamada,
   WhatsApp, redes, email o mostrador): pedido, reclamo, servicio técnico
   de dispenser, consulta, alta o baja. Sirve para:
     * Seguimiento: lo que queda pendiente (reclamos, servicio técnico…)
       con los días que lleva abierto, a quién se derivó y cómo se resolvió.
     * Estadísticas: por tipo, canal, motivo, día y hora, tiempo de
       resolución y clientes que más se contactan.
   Los reclamos de producto pasan solos a Calidad (Reclamos de PT) con la
   función contacto_a_calidad (base-de-datos/comercial-contactos.sql).
   Tabla comercial_contactos. No se borran: se anulan con motivo.
   ===================================================================== */
(function () {
  'use strict';
  var G = window.GestionAnafer;
  if (!G) return;

  var CANALES = [
    { id: 'llamada', l: 'Llamada', i: '📞' }, { id: 'whatsapp', l: 'WhatsApp', i: '💬' }, { id: 'redes', l: 'Redes', i: '📱' },
    { id: 'email', l: 'Email', i: '✉️' }, { id: 'mostrador', l: 'Mostrador', i: '🏢' }, { id: 'otro', l: 'Otro', i: '•' },
  ];
  // pend: si por defecto queda pendiente (para seguimiento)
  var TIPOS = [
    { id: 'pedido', l: 'Pedido', i: '🛒', color: '#2563eb', pend: false, motivos: ['Pedido de reparto', 'Pedido extra / urgente', 'Cambio de día o cantidad', 'Suspensión temporal', 'Compra de dispenser', 'Repuestos / canillas'] },
    { id: 'reclamo', l: 'Reclamo', i: '⚠️', color: '#dc2626', pend: true, motivos: ['No pasó el repartidor', 'Demora en la entrega', 'Faltante o error en la entrega', 'Facturación / cobro', 'Atención del personal'] },
    { id: 'servicio', l: 'Servicio técnico', i: '🔧', color: '#7c3aed', pend: true, motivos: ['No enfría', 'No calienta', 'Pierde agua', 'Saneo / limpieza', 'Instalación', 'Retiro del equipo', 'Canilla rota'] },
    { id: 'consulta', l: 'Consulta', i: '❓', color: '#0891b2', pend: false, motivos: ['Precios', 'Productos', 'Días y horarios de reparto', 'Facturación / saldo', 'Dispenser (comodato o compra)'] },
    { id: 'alta', l: 'Alta', i: '➕', color: '#16a34a', pend: false, motivos: ['Recomendación', 'Redes sociales', 'Vio el camión', 'Volvió a ser cliente', 'Mudanza (nueva dirección)'] },
    { id: 'baja', l: 'Baja', i: '➖', color: '#ea580c', pend: false, motivos: ['Precio', 'Se muda', 'Se pasa a otra empresa', 'Ya no consume', 'Mala atención', 'Calidad del producto', 'Problemas con el reparto'] },
    { id: 'otro', l: 'Otro', i: '•', color: '#64748b', pend: false, motivos: [] },
  ];
  var ESTADOS = { pendiente: 'Pendiente', en_curso: 'En curso', resuelto: 'Resuelto' };
  var SECTORES_DEF = ['Reparto', 'Servicio técnico', 'Calidad', 'Administración', 'Cobranzas', 'Ventas', 'Gerencia'];
  var MOTIVO_PRODUCTO = 'Producto (calidad del agua o envase)';   // de los primeros contactos (antes de los motivos de Calidad)
  var PROD_OTRO = 'Otro problema del producto';
  // A quién se deriva por defecto (se puede cambiar)
  var DERIVAR_DEF = { 'No pasó el repartidor': 'Reparto', 'Demora en la entrega': 'Reparto', 'Faltante o error en la entrega': 'Reparto', 'Facturación / cobro': 'Cobranzas' };
  function derivarDef(tipo, motivo, esProd) { return esProd ? 'Calidad' : tipo === 'servicio' ? 'Servicio técnico' : tipo === 'reclamo' ? (DERIVAR_DEF[motivo] || '') : ''; }
  // Desvío informado de Calidad según el reclamo del cliente
  function desvioDe(reclamo) { var r = String(reclamo || '').toUpperCase(); return /^MG/.test(r) ? 'Mal gusto' : /PINCHAD/.test(r) ? 'Pinchado' : 'Otros'; }
  function esMotivoProducto(m) { return m === MOTIVO_PRODUCTO || m === PROD_OTRO || ((S.listas && S.listas.reclamos) || RECL_DEF).indexOf(m) >= 0; }
  var PROD_DEF = ['Bx5Azul', 'B8A', 'B12A', 'B20A', 'Bx5Verde', 'B8V', 'B12V', 'B20V', 'Soda Descartable', 'S1500', 'S650', 'Otro'];
  var RECL_DEF = ['MG: plastico', 'MG: cloro', 'MG: otro', 'EE: insecto', 'EE: precinto/tapa', 'EE: otro', 'Pierde por tapa', 'Pinchado'];
  var DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  var COLS = ['id', 'fecha', 'canal', 'tipo', 'motivo', 'cliente', 'cliente_codigo', 'telefono', 'direccion', 'unidad', 'detalle', 'derivado_a', 'estado', 'resolucion', 'adjuntos', 'anulado_en', 'anulado_por', 'motivo_anulacion'];

  var S = { nuevos: [], modalAdj: [], modalBorrar: [], sectores: [], filas: [], cargado: false, cargando: null, ultima: 0, sinTabla: false, error: '', modo: 'registro', edit: null, canal: 'llamada', tipo: '', listas: null, recl: {}, ver: 50 };
  var F = { desde: '', hasta: '', tipo: '', canal: '', estado: '', buscar: '', periodo: 'mes' };
  var esc = G.esc;
  function $(id) { return document.getElementById(id); }
  function sb() { return G.sb(); }
  function toast(m, ms) { G.showToast(m, ms); }
  function puede() { return G.canEdit('contactos'); }
  function tipoDe(id) { return TIPOS.find(function (t) { return t.id === id; }) || TIPOS[TIPOS.length - 1]; }
  function canalDe(id) { return CANALES.find(function (c) { return c.id === id; }) || CANALES[CANALES.length - 1]; }
  function nuevoId() { return 'cto_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function anulado(c) { return !!(c && c.anulado_en); }
  function norm(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim(); }
  function d2(n) { return String(n).padStart(2, '0'); }
  function ymd(d) { return d.getFullYear() + '-' + d2(d.getMonth() + 1) + '-' + d2(d.getDate()); }
  function local(c) { return new Date(c.fecha); }
  function fFecha(iso) { var d = new Date(iso); return isNaN(d) ? '—' : d2(d.getDate()) + '/' + d2(d.getMonth() + 1) + '/' + String(d.getFullYear()).slice(2) + ' ' + d2(d.getHours()) + ':' + d2(d.getMinutes()); }
  function dtLocal(d) { return ymd(d) + 'T' + d2(d.getHours()) + ':' + d2(d.getMinutes()); }
  // días que lleva abierto (o que tardó en resolverse)
  function dias(c) { var fin = c.estado === 'resuelto' && c.resuelto_en ? new Date(c.resuelto_en) : new Date(); return Math.max(0, (fin - new Date(c.fecha)) / 864e5); }
  function txtDias(d) { return d < 1 ? (Math.round(d * 24) || 1) + ' h' : Math.round(d) + ' día' + (Math.round(d) === 1 ? '' : 's'); }

  // ---------------- Datos ----------------
  function cargar(forzar) {
    if (!sb()) return Promise.resolve();
    if (S.cargando) return S.cargando;
    if (S.cargado && !forzar && Date.now() - S.ultima < 30000) return Promise.resolve();
    var desde = new Date(); desde.setMonth(desde.getMonth() - 13); desde.setDate(1); desde.setHours(0, 0, 0, 0);
    var todas = [];
    function pagina(from) {
      return Promise.resolve(sb().from('comercial_contactos').select('*').or('fecha.gte.' + desde.toISOString() + ',estado.neq.resuelto').order('fecha').order('id').range(from, from + 999)).then(function (r) {
        if (r.error) throw r.error;
        todas = todas.concat(r.data || []);
        return (r.data || []).length < 1000 ? todas : pagina(from + 1000);
      });
    }
    S.cargando = pagina(0).then(function (l) {
      S.filas = l; S.sinTabla = false; S.error = ''; S.cargado = true; S.ultima = Date.now();
      return Promise.all([reclamosCalidad(), cargarSectores(), listasCalidad()]);
    }).catch(function (e) {
      var m = (e && e.message) || '';
      S.sinTabla = /comercial_contactos/.test(m) && /not find|does not exist|schema cache/i.test(m);
      S.error = S.sinTabla ? 'Falta crear el registro de contactos en Supabase: corré base-de-datos/comercial-contactos.sql.' : 'No se pudieron leer los contactos: ' + m;
      S.cargado = true;
    }).then(function () { S.cargando = null; });
    return S.cargando;
  }
  function cargarSectores() {
    return Promise.resolve(sb().from('comercial_sectores').select('*').order('orden')).then(function (r) {
      S.sinSectores = !!(r && r.error);
      S.sectores = r && !r.error ? (r.data || []) : SECTORES_DEF.map(function (n, i) { return { nombre: n, emails: [], orden: i + 1, activo: true }; });
      llenarSectores();
    }).catch(function () { /* quedan los de siempre */ });
  }
  function ponerSector(id, v) {
    var el = $(id); if (!el) return;
    if (v && !Array.prototype.some.call(el.options, function (o) { return o.value === v; })) el.insertAdjacentHTML('beforeend', '<option value="' + esc(v) + '">' + esc(v) + '</option>');
    el.value = v || '';
  }
  function sectoresActivos() { return (S.sectores.length ? S.sectores : SECTORES_DEF.map(function (n) { return { nombre: n, emails: [], activo: true }; })).filter(function (x) { return x.activo !== false; }); }
  function sectorDe(nombre) { return S.sectores.find(function (x) { return norm(x.nombre) === norm(nombre); }) || null; }
  function llenarSectores() {
    ['ct-derivar', 'ctm-derivar'].forEach(function (id) {
      var el = $(id); if (!el) return;
      var v = el.value, l = sectoresActivos().map(function (x) { return x.nombre; });
      if (v && l.indexOf(v) < 0) l.push(v);
      el.innerHTML = '<option value="">— nadie —</option>' + l.map(function (n) { var sct = sectorDe(n); return '<option value="' + esc(n) + '">' + esc(n) + (sct && !(sct.emails || []).length ? ' (sin email)' : '') + '</option>'; }).join('');
      el.value = v;
    });
  }
  // Número y estado del reclamo en Calidad (quien carga contactos puede no ver Calidad)
  function reclamosCalidad() {
    var ids = S.filas.filter(function (c) { return c.reclamo_id; }).map(function (c) { return c.reclamo_id; });
    if (!ids.length) return Promise.resolve();
    return Promise.resolve(sb().rpc('contactos_reclamos_calidad', { p_ids: ids })).then(function (r) {
      if (r && !r.error) (r.data || []).forEach(function (x) { S.recl[x.id] = x; });
    }).catch(function () { /* sin dato de Calidad */ });
  }
  function listasCalidad() {
    if (S.listas) return Promise.resolve(S.listas);
    S.listas = { productos: PROD_DEF, reclamos: RECL_DEF };
    return Promise.all([sb().rpc('calidad_lista', { p_id: 'productos' }), sb().rpc('calidad_lista', { p_id: 'reclamos_cliente' })].map(function (p) { return Promise.resolve(p).catch(function () { return {}; }); }))
      .then(function (rs) {
        if (rs[0] && Array.isArray(rs[0].data) && rs[0].data.length) S.listas.productos = rs[0].data;
        if (rs[1] && Array.isArray(rs[1].data) && rs[1].data.length) S.listas.reclamos = rs[1].data;
        return S.listas;
      });
  }
  function soloCols(o) { var r = {}; COLS.forEach(function (k) { if (o[k] !== undefined) r[k] = o[k]; }); return r; }
  function guardar(obj) {
    if (!sb()) { toast('Sin conexión: no se pudo guardar.'); return Promise.resolve(null); }
    return Promise.resolve(sb().from('comercial_contactos').upsert(soloCols(obj)).select('*')).then(function (res) {
      if (res && res.error) {
        var m = res.error.message || '';
        toast('No se pudo guardar: ' + (/row-level security|permission/i.test(m) ? 'tu perfil no puede cargar contactos.' : /comercial_contactos/.test(m) ? 'falta correr comercial-contactos.sql en Supabase.' : m), 7000);
        return null;
      }
      var fila = (res && res.data && res.data[0]) || obj;
      var i = S.filas.findIndex(function (x) { return x.id === fila.id; });
      if (i >= 0) S.filas[i] = fila; else S.filas.push(fila);
      return fila;
    });
  }
  function aCalidad(c, d) {
    return Promise.resolve(sb().rpc('contacto_a_calidad', { p_id: c.id, p_producto: d.producto, p_reclamo: d.reclamo || '', p_lote: d.lote || '', p_cantidad: Number(d.cantidad) || 1, p_desvio: desvioDe(d.reclamo) })).then(function (r) {
      var j = r && r.data;
      if (r && r.error) throw r.error;
      if (!j || !j.ok) throw new Error(j && j.motivo === 'sin_permiso' ? 'tu perfil no puede cargar contactos' : (j && j.motivo) || 'error');
      return cargar(true).then(function () { return j; });
    });
  }

  // ---------------- Fotos y archivos (Drive: Comercial › Atención al cliente AAAA › Contacto Nº N) ----------------
  // Las fotos del celular se achican (máx. 1920 px, JPEG) para que suban rápido.
  function achicar(file) {
    if (!/^image\/(jpe?g|png|webp|heic|heif)/i.test(file.type) || file.size < 1200000 || !window.createImageBitmap) return Promise.resolve(file);
    return createImageBitmap(file).then(function (bmp) {
      var k = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
      var cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
      cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      return new Promise(function (ok) { cv.toBlob(function (b) { ok(b && b.size < file.size ? new File([b], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file); }, 'image/jpeg', 0.85); });
    }).catch(function () { return file; });
  }
  function elegirArchivos(input, lista, pintar) {
    var files = Array.prototype.slice.call(input.files || []); input.value = '';
    if (!files.length) return;
    if (!G.driveListo || !G.driveListo()) { toast('Sin conexión con la base: no se pueden adjuntar archivos.', 6000); return; }
    Promise.all(files.map(achicar)).then(function (fs) {
      fs.forEach(function (f) { lista.push({ pending: true, file: f, name: f.name, contentType: f.type || '', sizeBytes: f.size || 0, preview: /^image\//.test(f.type) ? URL.createObjectURL(f) : '' }); });
      pintar();
    });
  }
  function adjHTML(lista, editable) {
    if (!lista.length) return '<span class="fm-hint">Sin archivos.</span>';
    return lista.map(function (f, i) {
      var img = /^image\//.test(f.contentType || '');
      var cont = f.pending ? (f.preview ? '<img src="' + f.preview + '" alt="">' : '📎') + '<span>' + esc(f.name) + ' <span class="fm-hint">(se sube al guardar)</span></span>'
        : (img ? '📷 ' : '📎 ') + '<a href="#" data-abrir="' + i + '">' + esc(f.name || 'archivo') + '</a>';
      return '<div class="rq-foto">' + cont + (editable ? '<button type="button" data-quitar="' + i + '" title="Quitar">✕</button>' : '') + '</div>';
    }).join('');
  }
  function pintarAdj(boxId, lista, editable, borrados) {
    var box = $(boxId); if (!box) return;
    box.innerHTML = adjHTML(lista, editable);
    box.querySelectorAll('a[data-abrir]').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); if (G.driveAbrir) G.driveAbrir(lista[Number(a.dataset.abrir)], 'comercial'); }); });
    box.querySelectorAll('button[data-quitar]').forEach(function (b) {
      b.addEventListener('click', function () {
        var f = lista.splice(Number(b.dataset.quitar), 1)[0];
        if (f && f.preview) URL.revokeObjectURL(f.preview);
        if (f && !f.pending && f.id && borrados) borrados.push(f);
        pintarAdj(boxId, lista, editable, borrados);
      });
    });
  }
  function subirAdjuntos(c, lista) {
    var anio = new Date(c.fecha).getFullYear(), carpetas = ['Comercial', 'Atención al cliente ' + anio, 'Contacto Nº ' + (c.numero || c.id)];
    return Promise.all(lista.map(function (f) {
      if (!f.pending) return f;
      return G.driveSubir(f.file, carpetas).then(function (up) {
        if (f.preview) URL.revokeObjectURL(f.preview);
        return { id: up.id, name: up.name, contentType: up.contentType, sizeBytes: up.sizeBytes, unidad: true, modulo: 'comercial', subido_por: G.usuario(), subido_en: new Date().toISOString() };
      });
    }));
  }

  // ---------------- Aviso por mail al sector (función avisos-contactos) ----------------
  // Devuelve un texto para mostrar: a quién se avisó o por qué no.
  function avisar(c, reenvio) {
    var sbx = sb(), sct = c.derivado_a;
    if (!sbx || !sbx.functions || !sct) return Promise.resolve('');
    return Promise.resolve(sbx.functions.invoke('avisos-contactos', { body: { accion: 'derivado', contacto_id: c.id } })).then(function (r) {
      if (r && !r.error && r.data) {
        if (r.data.ok) return '✉ ' + (reenvio ? 'Se reenvió el aviso' : 'Se avisó por mail') + ' a ' + sct + ' (' + (r.data.para || []).join(', ') + ').';
        if (r.data.sin_email) return '⚠ ' + sct + ' no tiene email: cargalo en "✉ Sectores y avisos" (o avisales vos).';
        return '';
      }
      var st = r && r.error && r.error.context && r.error.context.status;
      if (st === 404 || /failed to send|failed to fetch/i.test((r && r.error && r.error.message) || '')) return '⚠ Los avisos por mail todavía no están activados: avisale vos a ' + sct + '.';
      return (r.error.context && r.error.context.json ? r.error.context.json().catch(function () { return {}; }) : Promise.resolve({})).then(function (j) {
        return '⚠ No se pudo avisar a ' + sct + ' (' + ((j && j.error) || 'error') + '): avisales vos.';
      });
    }).catch(function () { return '⚠ No se pudo avisar a ' + sct + ': avisales vos.'; });
  }

  // ---------------- Carga rápida ----------------
  function chips(cont, lista, sel, nombre) {
    $(cont).innerHTML = lista.map(function (x) {
      return '<button type="button" class="ct-chip' + (x.id === sel ? ' on' : '') + '" data-' + nombre + '="' + x.id + '"' + (x.color ? ' style="--c:' + x.color + '"' : '') + '><span aria-hidden="true">' + x.i + '</span>' + esc(x.l) + '</button>';
    }).join('');
  }
  function armarCarga() {
    chips('ct-canales', CANALES, S.canal, 'canal');
    chips('ct-tipos', TIPOS, S.tipo, 'tipo');
    var t = S.tipo ? tipoDe(S.tipo) : null;
    $('ct-campos').hidden = !t;
    if (!t) return;
    var mot = $('ct-motivo'), prev = mot.value;
    var ops = function (l) { return l.map(function (m) { return '<option>' + esc(m) + '</option>'; }).join(''); };
    var cal = t.id === 'reclamo' ? ((S.listas && S.listas.reclamos) || RECL_DEF).concat([PROD_OTRO]) : [];
    mot.innerHTML = '<option value="">' + (t.id === 'pedido' ? '— (opcional)' : '— elegí —') + '</option>' +
      (cal.length ? '<optgroup label="Reclamo servicio (RS) · No pasó repartidor (NPR)">' + ops(t.motivos) + '</optgroup><optgroup label="Del producto (DP · BP pinchado) · pasa a Calidad">' + ops(cal) + '</optgroup>' : ops(t.motivos)) +
      '<option value="__otro">Otro…</option>';
    mot.value = t.motivos.indexOf(prev) >= 0 || cal.indexOf(prev) >= 0 ? prev : '';
    $('ct-motivo-f').hidden = !t.motivos.length;
    $('ct-motivo-otro').hidden = !(mot.value === '__otro' || !t.motivos.length);
    $('ct-motivo-label').textContent = t.id === 'baja' ? 'Motivo de la baja' : t.id === 'alta' ? 'Cómo nos conoció' : t.id === 'servicio' ? 'Problema del equipo' : 'Motivo';
    $('ct-derivar-f').hidden = false;
    $('ct-pend').checked = t.pend;
    actualizarProducto();
  }
  var derivarAuto = '';   // lo que se propuso solo (si la persona lo cambia, no se pisa)
  function actualizarProducto() {
    var m = $('ct-motivo').value, es = S.tipo === 'reclamo' && esMotivoProducto(m);
    $('ct-producto-box').hidden = !es;
    $('ct-motivo-otro').hidden = !(m === '__otro' || (S.tipo && !tipoDe(S.tipo).motivos.length));
    var d = $('ct-derivar'), prop = derivarDef(S.tipo, m, es);
    if (!d.value || d.value === derivarAuto) { d.value = prop; derivarAuto = prop; }
    if (es) listasCalidad().then(function (L) {
      var p = $('ct-prod'), pv = p.value;
      p.innerHTML = '<option value="">— elegí —</option>' + L.productos.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('');
      p.value = pv;
    });
  }
  function motivoElegido() {
    var v = $('ct-motivo').value;
    return v === '__otro' || !v ? String($('ct-motivo-otro').value || '').trim() : v;
  }
  function historialCliente() {
    var n = norm($('ct-cliente').value), el = $('ct-hist');
    if (n.length < 3) { el.hidden = true; return; }
    var l = S.filas.filter(function (c) { return !anulado(c) && norm(c.cliente) === n; });
    if (!l.length) { el.hidden = true; return; }
    var pend = l.filter(function (c) { return c.estado !== 'resuelto'; }).length, ult = l[l.length - 1];
    if (!$('ct-tel').value && ult.telefono) $('ct-tel').value = ult.telefono;
    if (!$('ct-dir').value && ult.direccion) $('ct-dir').value = ult.direccion;
    if (!$('ct-unidad').value && ult.unidad) $('ct-unidad').value = ult.unidad;
    el.hidden = false;
    el.innerHTML = 'ⓘ Ya se contactó <b>' + l.length + ' ' + (l.length === 1 ? 'vez' : 'veces') + '</b>' +
      (pend ? ' · <b class="ct-rojo">' + pend + ' pendiente' + (pend === 1 ? '' : 's') + '</b>' : '') +
      ' · último: ' + esc(tipoDe(ult.tipo).l.toLowerCase()) + (ult.motivo ? ' (' + esc(ult.motivo) + ')' : '') + ' el ' + fFecha(ult.fecha).slice(0, 8) +
      ' <button type="button" class="ct-link" id="ct-hist-ver">ver</button>';
    $('ct-hist-ver').addEventListener('click', function () { F.buscar = $('ct-cliente').value; $('ct-f-buscar').value = F.buscar; ponerModo('registro'); });
  }
  var buscarT = null;
  function sugerirClientes() {
    clearTimeout(buscarT);
    var q = String($('ct-cliente').value || '').trim();
    buscarT = setTimeout(function () {
      var dl = $('ct-clientes-dl'), vistos = {}, ops = [];
      S.filas.forEach(function (c) { if (c.cliente && norm(c.cliente).indexOf(norm(q)) >= 0 && !vistos[norm(c.cliente)]) { vistos[norm(c.cliente)] = 1; ops.push(c.cliente); } });
      var pintar = function () { dl.innerHTML = ops.slice(0, 15).map(function (o) { return '<option value="' + esc(o) + '">'; }).join(''); };
      pintar();
      if (q.length >= 3 && sb()) Promise.resolve(sb().rpc('contactos_buscar_cliente', { p_texto: q })).then(function (r) {
        if (!r || r.error) return;
        (r.data || []).forEach(function (x) { if (!vistos[norm(x.cliente)]) { vistos[norm(x.cliente)] = 1; ops.push(x.cliente); S.unidadDe = S.unidadDe || {}; S.unidadDe[norm(x.cliente)] = x.unidad; } });
        pintar();
      }).catch(function () { /* sin sugerencias */ });
    }, 250);
  }
  function limpiarCarga() {
    S.nuevos.forEach(function (f) { if (f.preview) URL.revokeObjectURL(f.preview); }); S.nuevos = []; pintarAdj('ct-adj-lista', S.nuevos, true);
    ['ct-cliente', 'ct-tel', 'ct-dir', 'ct-detalle', 'ct-derivar', 'ct-motivo-otro', 'ct-lote'].forEach(function (id) { $(id).value = ''; });
    $('ct-cant').value = '1'; $('ct-unidad').value = ''; $('ct-motivo').value = ''; $('ct-prod').value = ''; derivarAuto = '';
    $('ct-fecha').value = ''; $('ct-fecha-f').hidden = true; $('ct-hist').hidden = true; $('ct-msg').textContent = '';
    S.tipo = ''; armarCarga();
  }
  function guardarCarga() {
    var msg = $('ct-msg');
    var mal = function (t, foco) { msg.className = 'ct-msg mal'; msg.textContent = t; if (foco) $(foco).focus(); };
    if (!S.tipo) return mal('Elegí qué tipo de contacto es.');
    var t = tipoDe(S.tipo), motivo = motivoElegido(), cliente = String($('ct-cliente').value || '').trim();
    if (t.id !== 'pedido' && t.motivos.length && !motivo) return mal('Elegí el motivo.', 'ct-motivo');
    if (!cliente && t.id !== 'consulta' && t.id !== 'otro') return mal('Poné el nombre o el código del cliente.', 'ct-cliente');
    var esProd = t.id === 'reclamo' && esMotivoProducto(motivo);
    if (esProd && !$('ct-prod').value) return mal('Para que pase a Calidad, elegí el producto.', 'ct-prod');
    var f = $('ct-fecha').value ? new Date($('ct-fecha').value) : new Date();
    if (isNaN(f) || f > new Date(Date.now() + 6e4)) return mal('Revisá la fecha y hora del contacto.', 'ct-fecha');
    var c = {
      id: nuevoId(), fecha: f.toISOString(), canal: S.canal, tipo: t.id, motivo: motivo, cliente: cliente,
      telefono: String($('ct-tel').value || '').trim(), direccion: String($('ct-dir').value || '').trim(), unidad: $('ct-unidad').value,
      detalle: String($('ct-detalle').value || '').trim(), derivado_a: String($('ct-derivar').value || '').trim(),
      estado: $('ct-pend').checked ? 'pendiente' : 'resuelto',
    };
    var btn = $('ct-guardar'); btn.disabled = true; msg.className = 'ct-msg'; msg.textContent = 'Guardando…';
    guardar(c).then(function (fila) {
      if (!fila) { msg.textContent = ''; return; }
      var txt = '✓ Contacto #' + (fila.numero || '') + ' guardado (' + t.l.toLowerCase() + (fila.estado !== 'resuelto' ? ', queda pendiente' : '') + ').';
      var nAdj = S.nuevos.length;
      var antes = !nAdj ? Promise.resolve() : (msg.textContent = 'Subiendo ' + nAdj + ' archivo' + (nAdj === 1 ? '' : 's') + ' a Drive…',
        subirAdjuntos(fila, S.nuevos).then(function (subidos) { return guardar(Object.assign({}, fila, { adjuntos: subidos })); })
          .then(function (f2) { if (f2) { fila = f2; txt += ' 📎 ' + nAdj + ' archivo' + (nAdj === 1 ? '' : 's') + ' en Drive.'; } })
          .catch(function (e) { txt += ' ⚠ No se pudieron subir los archivos (' + (e.message || e) + '): abrí el contacto y agregalos de nuevo.'; }));
      return antes.then(function () {
      var sigue = esProd ? aCalidad(fila, { producto: $('ct-prod').value, reclamo: motivo === PROD_OTRO || motivo === MOTIVO_PRODUCTO ? '' : motivo, lote: $('ct-lote').value, cantidad: $('ct-cant').value })
        .then(function (j) { txt += ' Pasó a Calidad como reclamo Nº ' + j.numero + ': queda en curso y se cierra solo cuando Calidad lo cierre.'; })
        .catch(function (e) { txt += ' ⚠ No pasó a Calidad (' + (e.message || e) + '): abrilo y tocá "Pasar a Calidad".'; })
        : Promise.resolve();
      return sigue.then(function () {
        // los reclamos que pasaron a Calidad no se avisan: Calidad los trabaja en su módulo y al cerrarlos se resuelve el contacto
        var enCalidad = (S.filas.find(function (x) { return x.id === fila.id; }) || fila).reclamo_id;
        return fila.estado !== 'resuelto' && fila.derivado_a && !enCalidad ? avisar(fila).then(function (a) { if (a) txt += ' ' + a; }) : null;
      }).then(function () {
        limpiarCarga(); msg.className = 'ct-msg ok'; msg.textContent = txt; render();
        setTimeout(function () { if (msg.textContent === txt) msg.textContent = ''; }, 12000);
      });
      });
    }).then(function () { btn.disabled = false; }, function () { btn.disabled = false; });
  }

  // ---------------- Filtros ----------------
  function enRango(c) {
    var d = ymd(local(c));
    if (F.desde && d < F.desde) return false;
    if (F.hasta && d > F.hasta) return false;
    return true;
  }
  function filtrados(sinFechas) {
    var b = norm(F.buscar);
    return S.filas.filter(function (c) {
      if (anulado(c) && F.estado !== 'anulado') return false;
      if (F.estado === 'anulado' && !anulado(c)) return false;
      if (F.estado === 'abiertos' && c.estado === 'resuelto') return false;
      if (F.estado && F.estado !== 'abiertos' && F.estado !== 'anulado' && c.estado !== F.estado) return false;
      if (!sinFechas && !enRango(c)) return false;
      if (F.tipo && c.tipo !== F.tipo) return false;
      if (F.canal && c.canal !== F.canal) return false;
      if (b && norm([c.numero, c.cliente, c.cliente_codigo, c.telefono, c.direccion, c.detalle, c.motivo, c.derivado_a, c.resolucion, c.creado_por].join(' ')).indexOf(b) === -1) return false;
      return true;
    });
  }
  function periodo(p) {
    var h = new Date(), d = new Date(h);
    if (p === 'mes') d = new Date(h.getFullYear(), h.getMonth(), 1);
    else if (p === 'mespasado') { d = new Date(h.getFullYear(), h.getMonth() - 1, 1); h = new Date(h.getFullYear(), h.getMonth(), 0); }
    else if (p === '7') d.setDate(d.getDate() - 6);
    else if (p === '30') d.setDate(d.getDate() - 29);
    else if (p === '90') d.setDate(d.getDate() - 89);
    else if (p === 'anio') d = new Date(h.getFullYear(), 0, 1);
    else if (p === 'hoy') d = new Date(h);
    else return null;
    return { desde: ymd(d), hasta: ymd(h) };
  }
  function aplicarPeriodo() {
    var r = periodo(F.periodo);
    if (r) { F.desde = r.desde; F.hasta = r.hasta; $('ct-f-desde').value = F.desde; $('ct-f-hasta').value = F.hasta; }
  }

  // ---------------- Vista ----------------
  function ponerModo(m) {
    S.modo = m;
    Array.prototype.forEach.call(document.querySelectorAll('#ct-modos button'), function (b) { b.classList.toggle('active', b.dataset.modo === m); });
    render();
  }
  function badgeEstado(c) {
    if (anulado(c)) return '<span class="ct-est anul" title="' + esc('Anulado por ' + (c.anulado_por || '') + (c.motivo_anulacion ? ': ' + c.motivo_anulacion : '')) + '">Anulado</span>';
    if (c.estado === 'resuelto') return '<span class="ct-est ok">Resuelto</span>' + (tipoDe(c.tipo).pend && c.resuelto_en ? '<small class="ct-sub">en ' + txtDias(dias(c)) + '</small>' : '');
    var d = dias(c), cls = d >= 7 ? 'rojo' : d >= 2 ? 'amar' : '';
    return '<span class="ct-est ' + (c.estado === 'en_curso' ? 'curso' : 'pend') + '">' + ESTADOS[c.estado] + (c.reclamo_id && c.estado === 'en_curso' ? ' · en Calidad' : '') + '</span><small class="ct-sub ' + cls + '">hace ' + txtDias(d) + '</small>';
  }
  function ultimaNota(c) {
    var n = Array.isArray(c.notas) && c.notas.length ? c.notas[c.notas.length - 1] : null;
    return n ? '<small class="ct-sub ' + (n.estado === 'resuelto' ? 'ct-resol' : 'amar') + '" title="' + esc(n.texto) + '">' + (n.estado === 'resuelto' ? '✅ ' : '⏳ ') + esc(n.por) + ': ' + esc(String(n.texto).slice(0, 60)) + (String(n.texto).length > 60 ? '…' : '') + '</small>' : '';
  }
  function filaHTML(c) {
    var t = tipoDe(c.tipo), cn = canalDe(c.canal), r = c.reclamo_id ? S.recl[c.reclamo_id] : null;
    return '<tr class="day-row' + (anulado(c) ? ' anulada' : '') + '" data-id="' + esc(c.id) + '">' +
      '<td class="ct-num">' + esc(c.numero || '') + '</td>' +
      '<td>' + fFecha(c.fecha) + '</td>' +
      '<td title="' + esc(cn.l) + '">' + cn.i + ' <span class="ct-canal">' + esc(cn.l) + '</span></td>' +
      '<td><span class="ct-tipo" style="--c:' + t.color + '">' + esc(t.l) + '</span>' + (c.motivo ? '<small class="ct-sub">' + esc(c.motivo) + '</small>' : '') +
        (c.reclamo_id ? '<small class="ct-sub ct-cal" title="Reclamo de producto en Calidad">🔬 Calidad' + (r ? ' Nº ' + r.numero + ' · ' + esc(r.estado) : '') + '</small>' : '') + '</td>' +
      '<td><b>' + esc(c.cliente || '—') + '</b>' + ((c.adjuntos || []).length ? ' <span title="' + c.adjuntos.length + ' archivo(s)">📎' + c.adjuntos.length + '</span>' : '') + (c.telefono || c.direccion ? '<small class="ct-sub">' + esc([c.telefono, c.direccion].filter(Boolean).join(' · ')) + '</small>' : '') + '</td>' +
      '<td class="ct-det">' + esc(c.detalle) + (c.resolucion ? '<small class="ct-sub ct-resol">✔ ' + esc(c.resolucion) + '</small>' : '') + '</td>' +
      '<td>' + esc(c.derivado_a || '') + ultimaNota(c) + '</td>' +
      '<td>' + badgeEstado(c) + '</td>' +
      '<td class="ct-quien">' + esc(String(c.creado_por || '').split('@')[0]) + '</td></tr>';
  }
  function render() {
    if (!$('view-contactos') || $('view-contactos').hidden) return;
    $('ct-aviso').hidden = !S.error; $('ct-aviso').textContent = S.error;
    $('ct-carga').hidden = !puede();
    var abiertos = S.filas.filter(function (c) { return !anulado(c) && c.estado !== 'resuelto'; });
    $('ct-modo-pend').textContent = abiertos.length ? ' (' + abiertos.length + ')' : '';
    $('ct-lista').hidden = S.modo === 'estad'; $('ct-estad').hidden = S.modo !== 'estad';
    $('ct-f-estado-f').hidden = S.modo !== 'registro';
    var sinF = S.modo === 'pendientes';
    $('ct-f-desde').parentNode.hidden = sinF; $('ct-f-hasta').parentNode.hidden = sinF; $('ct-f-periodo').parentNode.hidden = sinF;
    if (S.modo === 'estad') return renderEstad();
    var l;
    if (S.modo === 'pendientes') {
      l = filtrados(true).filter(function (c) { return !anulado(c) && c.estado !== 'resuelto'; }).sort(function (a, b) { return a.fecha < b.fecha ? -1 : 1; });
    } else {
      l = filtrados().sort(function (a, b) { return a.fecha < b.fecha ? 1 : -1; });
    }
    $('ct-count').textContent = l.length ? '· ' + l.length : '';
    var vis = l.slice(0, S.ver);
    $('ct-body').innerHTML = vis.length ? vis.map(filaHTML).join('') :
      '<tr><td colspan="9" class="ct-vacio">' + (S.modo === 'pendientes' ? '🎉 No hay contactos pendientes.' : S.cargado ? 'No hay contactos con estos filtros.' : 'Cargando…') + '</td></tr>';
    $('ct-mas').hidden = l.length <= S.ver;
    $('ct-mas').textContent = 'Ver más (' + (l.length - S.ver) + ' más)';
    G.marcarFiltros && G.marcarFiltros();
  }

  // ---------------- Estadísticas ----------------
  function barras(id, rows, opts) {
    opts = opts || {};
    var el = $(id); if (!el) return;
    rows = rows.filter(function (r) { return r.n > 0 || opts.todos; });
    if (!rows.length) { el.innerHTML = '<div class="bar-empty">Sin datos en este período</div>'; return; }
    var max = Math.max.apply(null, rows.map(function (r) { return r.n; })) || 1, tot = rows.reduce(function (s, r) { return s + r.n; }, 0);
    el.innerHTML = rows.slice(0, opts.limite || 99).map(function (r) {
      return '<div class="barrow ct-barrow" title="' + esc(r.l + ': ' + r.n + (tot ? ' (' + Math.round(r.n / tot * 100) + '%)' : '')) + '"><div class="barname">' + esc(r.l) + '</div>' +
        '<div class="bartrack"><div class="barfill" style="width:' + (r.n ? Math.max(3, r.n / max * 100) : 0) + '%;background:' + (r.c || 'var(--area-color,#0891b2)') + '"></div></div>' +
        '<div class="barcount">' + r.n + (opts.pct && tot ? ' <small>' + Math.round(r.n / tot * 100) + '%</small>' : '') + '</div></div>';
    }).join('');
  }
  function contar(l, fn) {
    var m = {}; l.forEach(function (c) { var k = fn(c); if (k) m[k] = (m[k] || 0) + 1; });
    return Object.keys(m).map(function (k) { return { l: k, n: m[k] }; }).sort(function (a, b) { return b.n - a.n; });
  }
  function tile(label, valor, sub, tono) { return '<div class="kpi-tile' + (tono ? ' ' + tono : '') + '"><div class="kpi-label">' + label + '</div><div class="kpi-value">' + valor + '</div><div class="kpi-sub">' + sub + '</div></div>'; }
  function renderEstad() {
    var l = filtrados();
    var dHab = 0; if (F.desde && F.hasta) { for (var d = new Date(F.desde + 'T12:00'); ymd(d) <= F.hasta && d <= new Date(); d.setDate(d.getDate() + 1)) if (d.getDay() !== 0) dHab++; }
    var porTipo = {}; TIPOS.forEach(function (t) { porTipo[t.id] = 0; }); l.forEach(function (c) { porTipo[c.tipo]++; });
    var seg = l.filter(function (c) { return tipoDe(c.tipo).pend; });
    var resueltos = seg.filter(function (c) { return c.estado === 'resuelto' && c.resuelto_en; });
    var prom = resueltos.length ? resueltos.reduce(function (s, c) { return s + dias(c); }, 0) / resueltos.length : 0;
    var en48 = resueltos.filter(function (c) { return dias(c) <= 2; }).length;
    var abiertos = S.filas.filter(function (c) { return !anulado(c) && c.estado !== 'resuelto'; });
    var viejos = abiertos.filter(function (c) { return dias(c) >= 7; }).length;
    var pct = function (a, b) { return b ? Math.round(a / b * 100) + '%' : '—'; };
    $('ct-kpis').innerHTML =
      tile('Contactos', l.length.toLocaleString('es-AR'), dHab ? (l.length / dHab).toFixed(1).replace('.', ',') + ' por día hábil' : 'en el período') +
      tile('Pedidos', porTipo.pedido, pct(porTipo.pedido, l.length) + ' de los contactos') +
      tile('Reclamos', porTipo.reclamo, pct(porTipo.reclamo, l.length) + ' de los contactos', porTipo.reclamo ? 'alerta' : '') +
      tile('Servicio técnico', porTipo.servicio, 'pedidos de dispenser') +
      tile('Altas / Bajas', porTipo.alta + ' / ' + porTipo.baja, porTipo.alta - porTipo.baja >= 0 ? 'saldo +' + (porTipo.alta - porTipo.baja) : 'saldo ' + (porTipo.alta - porTipo.baja), porTipo.baja > porTipo.alta ? 'alerta' : '') +
      tile('Tiempo de resolución', resueltos.length ? txtDias(prom) : '—', resueltos.length ? pct(en48, resueltos.length) + ' resueltos en 48 h (reclamos y serv. téc.)' : 'reclamos y servicio técnico') +
      tile('Pendientes hoy', abiertos.length, viejos ? viejos + ' con 7 días o más' : 'ninguno con 7 días o más', viejos ? 'alerta' : '');
    barras('ct-b-tipo', TIPOS.map(function (t) { return { l: t.l, n: porTipo[t.id], c: t.color }; }), { pct: true });
    barras('ct-b-canal', CANALES.map(function (cn) { return { l: cn.l, n: l.filter(function (c) { return c.canal === cn.id; }).length }; }).sort(function (a, b) { return b.n - a.n; }), { pct: true });
    barras('ct-b-reclamo', contar(l.filter(function (c) { return c.tipo === 'reclamo'; }), function (c) { return c.motivo || 'Sin motivo'; }), { c: '#dc2626' });
    barras('ct-b-servicio', contar(l.filter(function (c) { return c.tipo === 'servicio'; }), function (c) { return c.motivo || 'Sin motivo'; }));
    barras('ct-b-baja', contar(l.filter(function (c) { return c.tipo === 'baja'; }), function (c) { return c.motivo || 'Sin motivo'; }));
    barras('ct-b-consulta', contar(l.filter(function (c) { return c.tipo === 'consulta'; }), function (c) { return c.motivo || 'Sin motivo'; }));
    var dia = [1, 2, 3, 4, 5, 6, 0].map(function (i) { return { l: DIAS[i], n: l.filter(function (c) { return local(c).getDay() === i; }).length }; });
    barras('ct-b-dia', dia, { todos: true });
    var franjas = [[0, 8, 'Antes de las 8'], [8, 10, '8 a 10'], [10, 12, '10 a 12'], [12, 14, '12 a 14'], [14, 16, '14 a 16'], [16, 18, '16 a 18'], [18, 24, 'Después de las 18']];
    barras('ct-b-hora', franjas.map(function (f) { return { l: f[2], n: l.filter(function (c) { var h = local(c).getHours(); return h >= f[0] && h < f[1]; }).length }; }), { todos: true });
    barras('ct-b-clientes', contar(l.filter(function (c) { return c.cliente; }), function (c) { return c.cliente; }).filter(function (r) { return r.n > 1; }), { limite: 10 });
    barras('ct-b-derivado', contar(seg, function (c) { return c.derivado_a || 'Sin derivar'; }));
    // Por mes (últimos 12), por tipo
    var hoy = new Date(), meses = [];
    for (var i = 11; i >= 0; i--) { var m = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1); meses.push(m.getFullYear() + '-' + d2(m.getMonth() + 1)); }
    var act = S.filas.filter(function (c) { return !anulado(c); });
    var MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    $('ct-meses').innerHTML = '<thead><tr><th>Mes</th>' + TIPOS.map(function (t) { return '<th class="num">' + esc(t.l) + '</th>'; }).join('') + '<th class="num">Total</th></tr></thead><tbody>' +
      meses.map(function (ym) {
        var dm = act.filter(function (c) { return ymd(local(c)).slice(0, 7) === ym; });
        if (!dm.length) return '';
        return '<tr><td>' + MES[+ym.slice(5) - 1] + ' ' + ym.slice(2, 4) + '</td>' + TIPOS.map(function (t) { var n = dm.filter(function (c) { return c.tipo === t.id; }).length; return '<td class="num">' + (n || '·') + '</td>'; }).join('') + '<td class="num"><b>' + dm.length + '</b></td></tr>';
      }).join('') + '</tbody>';
  }

  // ---------------- Ventana de seguimiento ----------------
  function abrir(id) {
    var c = S.filas.find(function (x) { return x.id === id; }); if (!c) return;
    S.edit = c;
    var t = tipoDe(c.tipo), ed = puede() && !anulado(c), r = c.reclamo_id ? S.recl[c.reclamo_id] : null;
    $('ctm-title').textContent = 'Contacto #' + (c.numero || '') + ' · ' + t.l + (c.motivo ? ' · ' + c.motivo : '');
    $('ctm-sub').innerHTML = canalDe(c.canal).i + ' ' + esc(canalDe(c.canal).l) + ' · ' + fFecha(c.fecha) + ' · cargó ' + esc(c.creado_por || '—') +
      (c.estado === 'resuelto' && c.resuelto_en ? ' · resuelto ' + fFecha(c.resuelto_en) + (c.resuelto_por ? ' por ' + esc(c.resuelto_por) : '') : '') +
      (anulado(c) ? '<div class="ct-anul-txt">Anulado por ' + esc(c.anulado_por || '') + (c.motivo_anulacion ? ': ' + esc(c.motivo_anulacion) : '') + '</div>' : '');
    $('ctm-cliente').value = c.cliente || ''; $('ctm-tel').value = c.telefono || ''; $('ctm-dir').value = c.direccion || '';
    $('ctm-detalle').value = c.detalle || ''; llenarSectores(); ponerSector('ctm-derivar', c.derivado_a || ''); $('ctm-resol').value = c.resolucion || '';
    $('ctm-estado').value = c.estado || 'resuelto';
    ['ctm-cliente', 'ctm-tel', 'ctm-dir', 'ctm-detalle', 'ctm-derivar', 'ctm-resol', 'ctm-estado'].forEach(function (k) { $(k).disabled = !ed; });
    // Calidad
    var cal = $('ctm-calidad');
    if (c.reclamo_id) { cal.hidden = false; cal.innerHTML = '🔬 Pasó a Calidad como reclamo de producto' + (r ? ' <b>Nº ' + r.numero + '</b> (' + esc(r.estado) + ')' : '') + '.'; }
    else if (c.tipo === 'reclamo' && ed) {
      cal.hidden = false;
      cal.innerHTML = '<b>¿Es un reclamo de producto?</b> Pasalo a Calidad (Reclamos de PT): <select id="ctm-prod"><option value="">Producto…</option></select> <select id="ctm-recl"><option value="">Reclamo…</option></select> <button type="button" class="btn" id="ctm-a-calidad">🔬 Pasar a Calidad</button>';
      listasCalidad().then(function (L) {
        $('ctm-prod').innerHTML = '<option value="">Producto…</option>' + L.productos.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('');
        $('ctm-recl').innerHTML = '<option value="">Reclamo…</option>' + L.reclamos.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('');
      });
      $('ctm-a-calidad').addEventListener('click', function () {
        if (!$('ctm-prod').value) { toast('Elegí el producto.'); return; }
        this.disabled = true;
        aCalidad(c, { producto: $('ctm-prod').value, reclamo: $('ctm-recl').value }).then(function (j) { toast('Pasó a Calidad como reclamo Nº ' + j.numero + '.', 6000); cerrar(); render(); })
          .catch(function (e) { toast('No se pudo pasar a Calidad: ' + (e.message || e), 7000); $('ctm-a-calidad').disabled = false; });
      });
    } else cal.hidden = true;
    $('ctm-save').style.display = ed ? '' : 'none'; $('ctm-anular').style.display = ed ? '' : 'none';
    S.modalAdj = (Array.isArray(c.adjuntos) ? c.adjuntos : []).slice(); S.modalBorrar = [];
    pintarAdj('ctm-adj-lista', S.modalAdj, ed, S.modalBorrar);
    $('ctm-adj-btn').hidden = !ed;
    seguimiento(c, ed);
    $('ct-overlay').classList.add('show');
  }
  // Respuestas del sector (con el link del mail) y avisos enviados
  function seguimiento(c, ed) {
    var el = $('ctm-seg'), notas = Array.isArray(c.notas) ? c.notas : [];
    var pintar = function (avisos) {
      if (!S.edit || S.edit.id !== c.id) return;
      var h = '';
      if (notas.length) h += '<div class="ct-seg-tit">Respuestas del sector</div>' + notas.map(function (n) {
        return '<div class="ct-nota ' + (n.estado === 'resuelto' ? 'ok' : 'curso') + '">' + (n.estado === 'resuelto' ? '✅' : '⏳') + ' <b>' + esc(n.por) + '</b>' + (n.sector ? ' (' + esc(n.sector) + ')' : '') + ' · ' + fFecha(n.en) + '<div>' + esc(n.texto) + '</div></div>';
      }).join('');
      if (avisos.length) h += '<div class="ct-seg-tit">Avisos por mail</div>' + avisos.map(function (a) {
        return '<div class="ct-aviso-l' + (a.ok ? '' : ' mal') + '">' + (a.ok ? '✉ ' : '⚠ ') + (a.tipo === 'recordatorio' ? 'Recordatorio' : 'Aviso') + ' a ' + esc(a.sector) + ' · ' + fFecha(a.creado) +
          (a.ok ? ' · ' + esc((a.para || []).join(', ')) : ' · no salió: ' + esc(a.error)) + '</div>';
      }).join('');
      if (ed && c.estado !== 'resuelto' && c.derivado_a && !c.reclamo_id) h += '<button type="button" class="btn ct-reenviar" id="ctm-reenviar">✉ ' + (avisos.some(function (a) { return a.ok; }) ? 'Reenviar el aviso' : 'Avisar') + ' a ' + esc(c.derivado_a) + '</button>';
      el.innerHTML = h; el.hidden = !h;
      var b = $('ctm-reenviar');
      if (b) b.addEventListener('click', function () { b.disabled = true; avisar(c, true).then(function (t) { if (t) toast(t, 8000); seguimiento(c, ed); }); });
    };
    pintar([]);
    if (sb()) Promise.resolve(sb().from('comercial_contactos_avisos').select('*').eq('contacto_id', c.id).order('creado', { ascending: false }).limit(5))
      .then(function (r) { if (r && !r.error) pintar(r.data || []); }).catch(function () { /* sin avisos */ });
  }
  function cerrar() { S.modalAdj.forEach(function (f) { if (f.preview) URL.revokeObjectURL(f.preview); }); $('ct-overlay').classList.remove('show'); S.edit = null; }
  function guardarModal() {
    var c = S.edit; if (!c) return;
    var est = $('ctm-estado').value, resol = String($('ctm-resol').value || '').trim();
    if (est === 'resuelto' && c.estado !== 'resuelto' && tipoDe(c.tipo).pend && !resol) { toast('Contá brevemente cómo se resolvió.'); $('ctm-resol').focus(); return; }
    var o = Object.assign({}, c, {
      cliente: String($('ctm-cliente').value || '').trim(), telefono: String($('ctm-tel').value || '').trim(), direccion: String($('ctm-dir').value || '').trim(),
      detalle: String($('ctm-detalle').value || '').trim(), derivado_a: String($('ctm-derivar').value || '').trim(), resolucion: resol, estado: est,
    });
    $('ctm-save').disabled = true;
    var hayNuevos = S.modalAdj.some(function (f) { return f.pending; }), borrar = S.modalBorrar.slice();
    var subir = hayNuevos ? subirAdjuntos(c, S.modalAdj) : Promise.resolve(S.modalAdj.slice());
    var cambioSector = o.derivado_a && o.derivado_a !== (c.derivado_a || '') && est !== 'resuelto' && !c.reclamo_id;
    subir.catch(function (e) { toast('No se pudieron subir los archivos: ' + (e.message || e), 7000); return null; }).then(function (adj) {
      if (!adj) { $('ctm-save').disabled = false; return null; }
      o.adjuntos = adj;
      return guardar(o);
    }).then(function (f) {
      $('ctm-save').disabled = false;
      if (!f) return;
      if (G.driveBorrar) borrar.forEach(function (x) { G.driveBorrar(x.id, 'comercial', true); });
      // fotos nuevas de un reclamo que ya está en Calidad: van también al reclamo
      if (hayNuevos && f.reclamo_id) Promise.resolve(sb().rpc('contacto_sync_calidad', { p_id: f.id })).catch(function () { /* queda en el contacto */ });
      cerrar(); render();
      if (cambioSector) avisar(f).then(function (t) { toast('✓ Contacto #' + (f.numero || '') + ' actualizado. ' + t, 9000); });
      else toast('✓ Contacto #' + (f.numero || '') + ' actualizado.');
    });
  }
  function anular() {
    var c = S.edit; if (!c) return;
    G.pedirMotivo('Anular el contacto #' + (c.numero || ''), 'Queda en el registro como anulado (no cuenta en las estadísticas).', function (motivo) {
      guardar(Object.assign({}, c, { anulado_en: new Date().toISOString(), anulado_por: G.usuario(), motivo_anulacion: motivo })).then(function (f) { if (f) { toast('Contacto anulado.'); cerrar(); render(); } });
    });
  }

  // ---------------- Sectores y avisos ----------------
  function filaSector(x) {
    var d = document.createElement('div'); d.className = 'cts-fila';
    d.innerHTML = '<input class="cts-nom" maxlength="40" placeholder="Sector" value="' + esc(x.nombre) + '"' + (x.nombre ? ' readonly title="El nombre no se cambia (lo usan los contactos ya cargados)"' : '') + '>' +
      '<input class="cts-mails" placeholder="email@anafer-ivess.com.ar, otro@…" value="' + esc((x.emails || []).join(', ')) + '">' +
      '<label class="cts-act"><input type="checkbox"' + (x.activo !== false ? ' checked' : '') + '> Activo</label>';
    $('cts-lista').appendChild(d);
  }
  function abrirSectores() {
    if (S.sinSectores) { toast('Falta correr base-de-datos/comercial-contactos-avisos.sql en Supabase.', 7000); return; }
    $('cts-lista').innerHTML = ''; $('cts-msg').textContent = '';
    (S.sectores.length ? S.sectores : []).forEach(filaSector);
    $('cts-save').hidden = !puede(); $('cts-agregar').hidden = !puede();
    $('cts-overlay').classList.add('show');
  }
  function guardarSectores() {
    var filas = [], mal = '', vistos = {};
    Array.prototype.forEach.call($('cts-lista').children, function (d, i) {
      var nom = d.querySelector('.cts-nom').value.trim(); if (!nom) return;
      if (vistos[norm(nom)]) { mal = mal || 'El sector "' + nom + '" está repetido.'; return; } vistos[norm(nom)] = 1;
      var mails = d.querySelector('.cts-mails').value.split(/[\s,;]+/).map(function (m) { return m.trim().toLowerCase(); }).filter(Boolean);
      var malo = mails.find(function (m) { return !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m); });
      if (malo) { mal = mal || 'Revisá el email "' + malo + '" de ' + nom + '.'; return; }
      filas.push({ nombre: nom, emails: mails, orden: i + 1, activo: d.querySelector('.cts-act input').checked, actualizado: new Date().toISOString() });
    });
    var msg = $('cts-msg');
    if (mal) { msg.className = 'ct-msg mal'; msg.textContent = mal; return; }
    $('cts-save').disabled = true; msg.className = 'ct-msg'; msg.textContent = 'Guardando…';
    Promise.resolve(sb().from('comercial_sectores').upsert(filas)).then(function (r) {
      $('cts-save').disabled = false;
      if (r && r.error) { msg.className = 'ct-msg mal'; msg.textContent = 'No se pudo guardar: ' + r.error.message; return; }
      S.sectores = filas; llenarSectores();
      $('cts-overlay').classList.remove('show'); toast('✓ Sectores guardados.');
    });
  }

  // ---------------- CSV ----------------
  function csv() {
    var l = (S.modo === 'pendientes' ? filtrados(true).filter(function (c) { return c.estado !== 'resuelto' && !anulado(c); }) : filtrados()).sort(function (a, b) { return a.fecha < b.fecha ? -1 : 1; });
    var q = function (v) { v = String(v == null ? '' : v); return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var filas = [['Nº', 'Fecha', 'Hora', 'Canal', 'Tipo', 'Motivo', 'Cliente', 'Teléfono', 'Dirección', 'Unidad', 'Detalle', 'Derivado a', 'Estado', 'Resolución', 'Resuelto el', 'Días', 'Reclamo Calidad', 'Cargó', 'Anulado']];
    l.forEach(function (c) {
      var d = local(c), r = c.reclamo_id ? S.recl[c.reclamo_id] : null;
      filas.push([c.numero, ymd(d).split('-').reverse().join('/'), d2(d.getHours()) + ':' + d2(d.getMinutes()), canalDe(c.canal).l, tipoDe(c.tipo).l, c.motivo, c.cliente, c.telefono, c.direccion, c.unidad, c.detalle, c.derivado_a,
        ESTADOS[c.estado] || c.estado, c.resolucion, c.resuelto_en ? fFecha(c.resuelto_en) : '', c.resuelto_en || c.estado !== 'resuelto' ? Math.round(dias(c) * 10) / 10 : '', r ? r.numero + '-' + String(r.anio).slice(2) : (c.reclamo_id ? 'sí' : ''), c.creado_por, anulado(c) ? 'Anulado: ' + (c.motivo_anulacion || '') : '']);
    });
    var blob = new Blob(['\ufeff' + filas.map(function (f) { return f.map(q).join(';'); }).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'contactos-' + ymd(new Date()) + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---------------- Arranque ----------------
  function armar() {
    var v = $('view-contactos'); if (!v) return;
    $('ct-f-tipo').innerHTML = '<option value="">Todos</option>' + TIPOS.map(function (t) { return '<option value="' + t.id + '">' + esc(t.l) + '</option>'; }).join('');
    $('ct-f-canal').innerHTML = '<option value="">Todos</option>' + CANALES.map(function (c) { return '<option value="' + c.id + '">' + esc(c.l) + '</option>'; }).join('');
    $('ct-adj-input').addEventListener('change', function () { elegirArchivos(this, S.nuevos, function () { pintarAdj('ct-adj-lista', S.nuevos, true); }); });
    $('ctm-adj-input').addEventListener('change', function () { elegirArchivos(this, S.modalAdj, function () { pintarAdj('ctm-adj-lista', S.modalAdj, true, S.modalBorrar); }); });
    pintarAdj('ct-adj-lista', S.nuevos, true);
    llenarSectores();
    $('ct-derivar').addEventListener('change', function () { derivarAuto = ''; });
    $('ct-sectores-btn').addEventListener('click', abrirSectores);
    $('cts-cancel').addEventListener('click', function () { $('cts-overlay').classList.remove('show'); });
    $('cts-agregar').addEventListener('click', function () { filaSector({ nombre: '', emails: [], activo: true }); $('cts-lista').lastElementChild.querySelector('.cts-nom').focus(); });
    $('cts-save').addEventListener('click', guardarSectores);
    try { var cg = localStorage.getItem('ct_canal'); if (cg && canalDe(cg).id === cg) S.canal = cg; } catch (e) { /* sin storage */ }
    $('ct-canales').addEventListener('click', function (e) { var b = e.target.closest('[data-canal]'); if (!b) return; S.canal = b.dataset.canal; try { localStorage.setItem('ct_canal', S.canal); } catch (er) { /* */ } armarCarga(); });
    $('ct-tipos').addEventListener('click', function (e) { var b = e.target.closest('[data-tipo]'); if (!b) return; S.tipo = b.dataset.tipo; armarCarga(); setTimeout(function () { $(S.tipo === 'consulta' ? 'ct-motivo' : 'ct-cliente').focus(); }, 0); });
    $('ct-motivo').addEventListener('change', function () { actualizarProducto(); if (this.value === '__otro') $('ct-motivo-otro').focus(); });
    $('ct-cliente').addEventListener('input', sugerirClientes);
    $('ct-cliente').addEventListener('change', function () { var u = S.unidadDe && S.unidadDe[norm(this.value)]; if (u && !$('ct-unidad').value) $('ct-unidad').value = u; historialCliente(); });
    $('ct-cliente').addEventListener('blur', historialCliente);
    $('ct-fecha-btn').addEventListener('click', function () { $('ct-fecha-f').hidden = false; if (!$('ct-fecha').value) $('ct-fecha').value = dtLocal(new Date()); $('ct-fecha').focus(); });
    $('ct-guardar').addEventListener('click', guardarCarga);
    $('ct-limpiar').addEventListener('click', limpiarCarga);
    $('ct-carga').addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.id !== 'ct-cliente') { e.preventDefault(); guardarCarga(); } });
    $('ct-modos').addEventListener('click', function (e) { var b = e.target.closest('[data-modo]'); if (b) ponerModo(b.dataset.modo); });
    $('ct-f-periodo').addEventListener('change', function () { F.periodo = this.value; aplicarPeriodo(); S.ver = 50; render(); });
    [['ct-f-desde', 'desde'], ['ct-f-hasta', 'hasta']].forEach(function (x) { $(x[0]).addEventListener('change', function () { F[x[1]] = this.value; F.periodo = ''; $('ct-f-periodo').value = ''; S.ver = 50; render(); }); });
    [['ct-f-tipo', 'tipo'], ['ct-f-canal', 'canal'], ['ct-f-estado', 'estado']].forEach(function (x) { $(x[0]).addEventListener('change', function () { F[x[1]] = this.value; S.ver = 50; render(); }); });
    $('ct-f-buscar').addEventListener('input', function () { F.buscar = this.value; S.ver = 50; render(); });
    document.querySelector('[data-limpiar="ct"]').addEventListener('click', function () {
      F.tipo = F.canal = F.estado = F.buscar = ''; F.periodo = 'mes';
      ['ct-f-tipo', 'ct-f-canal', 'ct-f-estado', 'ct-f-buscar'].forEach(function (k) { $(k).value = ''; }); $('ct-f-periodo').value = 'mes'; aplicarPeriodo(); render();
    });
    $('ct-mas').addEventListener('click', function () { S.ver += 100; render(); });
    $('ct-csv').addEventListener('click', csv);
    $('ct-body').addEventListener('click', function (e) { var tr = e.target.closest('tr[data-id]'); if (tr) abrir(tr.dataset.id); });
    $('ctm-cancel').addEventListener('click', cerrar);
    $('ctm-save').addEventListener('click', guardarModal);
    $('ctm-anular').addEventListener('click', anular);
    $('ct-overlay').addEventListener('click', function (e) { if (e.target === this) cerrar(); });
    $('ct-f-periodo').value = F.periodo; aplicarPeriodo();
    armarCarga();
  }
  function mostrar() {
    render();
    cargar().then(render);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', armar); else armar();
  window.Contactos = { mostrar: mostrar, recargar: function () { return cargar(true).then(render); }, _S: S, TIPOS: TIPOS, CANALES: CANALES };
  // si se entra directo a la pestaña (área guardada), mostrar cuando esté lista
  if ($('view-contactos') && !$('view-contactos').hidden) mostrar();
})();
