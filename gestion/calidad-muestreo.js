/* =====================================================================
   Gestión Anafer — Calidad › MUESTREO DIARIO (RO-0206)
   ---------------------------------------------------------------------
   Pasa a sistema la hoja "3-Muestreo diario." de la TABLA DE CONTROLES DE
   CALIDAD: una fila por muestreo con agua de red, tanque, filtro, agua
   tratada, lavadora de bidones, ClO₂, llenado, presiones y dispenser.
   Tabla calidad_muestreo (base-de-datos/calidad-muestreo.sql). El catálogo de
   parámetros y la regla de "fuera de rango" están en muestreo-parametros.js
   (compartido con el fichaje, donde lo cargan los operarios con legajo + PIN).
   Los muestreos no se borran: se anulan con motivo.
   ===================================================================== */
(function () {
  'use strict';
  var G = window.GestionAnafer, MP = window.MuestreoParametros;
  if (!G || !MP) return;

  var M = { filas: [], ajustes: [], cargado: false, cargando: null, ultimaCarga: 0, sinTabla: false, edit: null, avisado: '', revisado: false, modo: 'tabla' };
  var esc = G.esc, hoy = G.todayStr;
  var MESES = G.MESES || ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var COLS = ['id', 'fecha', 'hora', 'lote', 'valores', 'observaciones', 'responsable', 'cargado_legajo', 'revision', 'creado_por', 'actualizado', 'anulado_en', 'anulado_por', 'motivo_anulacion'];
  function $(id) { return document.getElementById(id); }
  function sb() { return G.sb(); }
  function toast(m, ms) { G.showToast(m, ms); }
  function anulado(x) { return !!(x && x.anulado_en); }
  function fmtFecha(d) { return d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—'; }
  function nuevoId() { return 'mue_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function cat() { return MP.catalogo(M.ajustes).filter(function (p) { return p.activo !== false; }); }
  function grupoDe(id) { return MP.GRUPOS.find(function (g) { return g.id === id; }) || { label: id, frecuencia: '' }; }
  function valores(m) { return (m && m.valores && typeof m.valores === 'object') ? m.valores : {}; }
  function fuera(m) { return MP.fueraDeRango(cat(), valores(m)); }
  function puede() { return G.canEdit('muestreo'); }
  function unidad(p) { return p.unidad ? ' (' + p.unidad + ')' : ''; }

  // ---------------- Datos ----------------
  function cargar(forzar) {
    if (!sb()) return Promise.resolve();
    if (M.cargando) return M.cargando;
    if (M.cargado && !forzar && Date.now() - M.ultimaCarga < 30000) return Promise.resolve();
    M.cargando = Promise.all([
      G.fetchAllRows('calidad_muestreo'),
      Promise.resolve(sb().from('calidad_listas').select('*').eq('id', 'muestreo_parametros')),
    ]).then(function (rs) {
      M.sinTabla = !!rs[0].error;
      if (!rs[0].error) M.filas = (rs[0].data || []).map(function (m) { if (!m.valores || typeof m.valores !== 'object') m.valores = {}; return m; });
      if (rs[1] && !rs[1].error) { var a = (rs[1].data || [])[0]; M.ajustes = a && Array.isArray(a.valores) ? a.valores : []; }
      M.cargado = true; M.ultimaCarga = Date.now();
    }).catch(function (e) { console.error('Muestreo: error cargando', e); }).then(function () { M.cargando = null; });
    return M.cargando;
  }
  function soloCols(o) { var r = {}; COLS.forEach(function (c) { if (o[c] !== undefined) r[c] = (o[c] === '' && /^(fecha|anulado_en)$/.test(c)) ? null : o[c]; }); return r; }
  function guardar(obj) {
    obj.actualizado = new Date().toISOString();
    if (!sb()) { toast('Sin conexión: no se pudo guardar.'); return Promise.resolve(false); }
    return Promise.resolve(sb().from('calidad_muestreo').upsert(soloCols(obj))).then(function (res) {
      if (res && res.error) { toast('No se pudo guardar: ' + res.error.message + (/does not exist|relation/.test(res.error.message) ? ' (¿corriste calidad-muestreo.sql?)' : ''), 7000); return false; }
      var i = M.filas.findIndex(function (x) { return x.id === obj.id; });
      if (i >= 0) M.filas[i] = obj; else M.filas.push(obj);
      return true;
    });
  }

  // ---------------- Filtros ----------------
  var F = { anio: null, mes: '', ver: '', resp: '', buscar: '' };
  function anios() {
    var a = {}; a[new Date().getFullYear()] = true;
    M.filas.forEach(function (m) { if (m.fecha) a[Number(String(m.fecha).slice(0, 4))] = true; });
    return Object.keys(a).map(Number).sort(function (x, y) { return y - x; });
  }
  function responsables() {
    var v = {}; M.filas.forEach(function (m) { if (m.responsable) v[m.responsable] = true; });
    return Object.keys(v).sort();
  }
  function llenar(id, ops, valor, vacio) {
    var el = $(id);
    el.innerHTML = (vacio != null ? '<option value="">' + esc(vacio) + '</option>' : '') + ops.map(function (o) { var val = Array.isArray(o) ? o[0] : o, lab = Array.isArray(o) ? o[1] : o; return '<option value="' + esc(val) + '">' + esc(lab) + '</option>'; }).join('');
    el.value = valor == null ? '' : String(valor);
  }
  function armarFiltros() {
    var as = anios();
    if (F.anio == null) F.anio = as[0];
    llenar('mu-f-anio', as.map(String), String(F.anio));
    llenar('mu-f-mes', MESES.map(function (m, i) { return [String(i + 1), m]; }), F.mes, 'Todos los meses');
    llenar('mu-f-ver', [['fuera', 'Con valores fuera de referencia'], ['ok', 'Sin desvíos'], ['__anulados', 'Anulados']], F.ver, 'Todos');
    llenar('mu-f-resp', responsables(), F.resp, 'Todos');
  }
  function enPeriodo(m) {
    if (!m.fecha || Number(String(m.fecha).slice(0, 4)) !== Number(F.anio)) return false;
    if (F.mes && Number(String(m.fecha).slice(5, 7)) !== Number(F.mes)) return false;
    return true;
  }
  function filtrados() {
    var b = F.buscar.trim().toLowerCase();
    return M.filas.filter(function (m) {
      if (!enPeriodo(m)) return false;
      if (F.ver === '__anulados') { if (!anulado(m)) return false; }
      else {
        if (anulado(m)) return false;
        if (F.ver === 'fuera' && !fuera(m).length) return false;
        if (F.ver === 'ok' && fuera(m).length) return false;
      }
      if (F.resp && m.responsable !== F.resp) return false;
      if (b && [m.lote, m.observaciones, m.responsable, fmtFecha(m.fecha)].join(' ').toLowerCase().indexOf(b) === -1) return false;
      return true;
    }).sort(function (a, c) { return String(c.fecha).localeCompare(String(a.fecha)) || String(c.hora || '').localeCompare(String(a.hora || '')); });
  }

  // ---------------- KPIs ----------------
  function renderKpis(lista) {
    var vig = M.filas.filter(function (m) { return !anulado(m) && enPeriodo(m) && (!F.resp || m.responsable === F.resp); });
    var conF = vig.filter(function (m) { return fuera(m).length; });
    var cuenta = {};
    vig.forEach(function (m) { fuera(m).forEach(function (p) { cuenta[p.clave] = (cuenta[p.clave] || 0) + 1; }); });
    var peor = Object.keys(cuenta).sort(function (a, b) { return cuenta[b] - cuenta[a]; })[0];
    var pPeor = peor ? cat().find(function (p) { return p.clave === peor; }) : null;
    var todos = M.filas.filter(function (m) { return !anulado(m) && m.fecha; }).sort(function (a, b) { return String(b.fecha).localeCompare(String(a.fecha)); });
    var ult = todos[0], dias = ult ? G.difDias(ult.fecha, hoy()) : null;
    var tile = function (label, valor, sub, alerta) { return '<div class="kpi-tile' + (alerta ? ' alerta' : '') + '"><div class="kpi-label">' + label + '</div><div class="kpi-value">' + valor + '</div><div class="kpi-sub">' + sub + '</div></div>'; };
    $('mu-kpis').innerHTML =
      tile('Muestreos', vig.length, F.mes ? MESES[F.mes - 1] + ' ' + F.anio : 'en ' + F.anio) +
      tile('Con algún valor fuera', conF.length + (vig.length ? ' <small>(' + Math.round(conF.length / vig.length * 100) + '%)</small>' : ''), 'de referencia', conF.length > 0) +
      tile('Parámetro con más desvíos', pPeor ? esc(pPeor.corto) : '—', pPeor ? cuenta[peor] + ' vez' + (cuenta[peor] > 1 ? 'es' : '') + ' fuera · ref. ' + esc(pPeor.ref) : 'ninguno fuera de referencia', !!pPeor) +
      tile('Último muestreo', ult ? fmtFecha(ult.fecha) : '—', ult ? (dias === 0 ? 'hoy' : dias === 1 ? 'ayer' : 'hace ' + dias + ' días') + (ult.responsable ? ' · ' + esc(ult.responsable) : '') : 'todavía no hay', dias != null && dias > 2);
  }

  // ---------------- Tabla (como la planilla) ----------------
  function celda(p, m) {
    var v = valores(m)[p.clave], e = MP.evaluar(p, v);
    if (e === 'sd') return '<td class="mu-v mu-sd">·</td>';
    return '<td class="mu-v' + (e === 'fuera' ? ' mu-fuera' : ' mu-ok') + '"' + (e === 'fuera' ? ' title="Fuera de referencia (' + esc(p.ref) + ')"' : '') + '>' + esc(MP.mostrar(p, v)) + '</td>';
  }
  function renderTabla(l) {
    var c = cat();
    var grupos = [];
    c.forEach(function (p) { var g = grupos[grupos.length - 1]; if (g && g.id === p.grupo) g.n++; else grupos.push({ id: p.grupo, n: 1 }); });
    $('mu-head').innerHTML =
      '<tr class="mu-grupos"><th colspan="3"></th>' + grupos.map(function (g) { var gg = grupoDe(g.id); return '<th colspan="' + g.n + '" title="' + esc(gg.frecuencia) + '">' + esc(gg.label) + '<small>' + esc(gg.frecuencia) + '</small></th>'; }).join('') + '<th colspan="2"></th></tr>' +
      '<tr><th>Fecha</th><th>Hora</th><th>Lote</th>' + c.map(function (p) { return '<th class="mu-p" title="' + esc(p.label + unidad(p) + ' · ref. ' + p.ref) + '">' + esc(p.corto) + '<small>' + esc(p.ref) + '</small></th>'; }).join('') + '<th>Obs.</th><th>Responsable</th></tr>';
    var tb = $('mu-body'), cols = c.length + 5;
    if (!l.length) { tb.innerHTML = '<tr class="day-row empty"><td colspan="' + cols + '">No hay muestreos con esos filtros.</td></tr>'; return; }
    var MAX = 400;
    tb.innerHTML = l.slice(0, MAX).map(function (m) {
      var f = fuera(m).length;
      return '<tr class="day-row' + (anulado(m) ? ' anulado' : '') + (f ? ' mu-fila-fuera' : '') + '" data-id="' + esc(m.id) + '"><td class="num">' + fmtFecha(m.fecha) + '</td><td class="num">' + esc(m.hora || '') + '</td><td class="num">' + esc(m.lote || '') + '</td>' +
        c.map(function (p) { return celda(p, m); }).join('') +
        '<td class="mu-obs">' + (m.observaciones ? '<span title="' + esc(m.observaciones) + '">📝</span>' : (f ? '<span class="mu-falta-obs" title="Hay valores fuera de referencia y no se anotó qué se hizo">⚠</span>' : '')) + '</td>' +
        '<td>' + esc(m.responsable || '') + (m.cargado_legajo ? ' <span class="fm-hint" title="Cargado desde el fichaje">📱</span>' : '') + '</td></tr>';
    }).join('') + (l.length > MAX ? '<tr class="day-row empty"><td colspan="' + cols + '">Se muestran los ' + MAX + ' más recientes de ' + l.length + '. Usá los filtros o el CSV.</td></tr>' : '');
  }

  // ---------------- Resumen por parámetro ----------------
  function sparkline(p, serie) {
    var vals = serie.map(function (s) { return s.v; });
    if (vals.length < 2) return '';
    var lo = Math.min.apply(null, vals.concat(p.min != null ? [p.min] : [])), hi = Math.max.apply(null, vals.concat(p.max != null ? [p.max] : []));
    if (hi === lo) { hi += 1; lo -= 1; }
    var W = 140, H = 30, pad = 3;
    var x = function (i) { return pad + i * (W - 2 * pad) / (vals.length - 1); };
    var y = function (v) { return H - pad - (v - lo) * (H - 2 * pad) / (hi - lo); };
    var banda = '';
    if (p.min != null || p.max != null) {
      var y1 = y(p.max != null ? p.max : hi), y2 = y(p.min != null ? p.min : lo);
      banda = '<rect x="0" y="' + y1.toFixed(1) + '" width="' + W + '" height="' + Math.max(1, y2 - y1).toFixed(1) + '" class="mu-banda"/>';
    }
    var pts = vals.map(function (v, i) { return x(i).toFixed(1) + ',' + y(v).toFixed(1); }).join(' ');
    var dots = serie.map(function (s, i) { return MP.evaluar(p, s.v) === 'fuera' ? '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(s.v).toFixed(1) + '" r="2" class="mu-dot-fuera"/>' : ''; }).join('');
    return '<svg class="mu-spark" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" aria-hidden="true">' + banda + '<polyline points="' + pts + '" class="mu-linea"/>' + dots + '</svg>';
  }
  function renderResumen(l) {
    var asc = l.filter(function (m) { return !anulado(m); }).slice().reverse();
    var filas = cat().map(function (p) {
      var med = asc.filter(function (m) { return MP.evaluar(p, valores(m)[p.clave]) !== 'sd'; });
      var fu = med.filter(function (m) { return MP.evaluar(p, valores(m)[p.clave]) === 'fuera'; });
      var nums = med.map(function (m) { var v = valores(m)[p.clave]; return typeof v === 'number' ? { v: v, f: m.fecha } : null; }).filter(Boolean);
      var ult = med[med.length - 1];
      var prom = nums.length ? nums.reduce(function (s, n) { return s + n.v; }, 0) / nums.length : null;
      var g = grupoDe(p.grupo);
      var diasUlt = ult ? G.difDias(ult.fecha, hoy()) : null;
      var atrasado = g.frecuencia === 'Semanal' && (diasUlt == null || diasUlt > 8);
      return '<tr class="day-row"><td><b>' + esc(p.label) + '</b><small class="mu-sub">' + esc(g.label) + ' · ' + esc(g.frecuencia) + '</small></td><td>' + esc(p.ref) + '</td>' +
        '<td class="num">' + med.length + '</td><td class="num' + (fu.length ? ' mu-fuera-txt' : '') + '">' + fu.length + (med.length ? ' <small>(' + Math.round(fu.length / med.length * 100) + '%)</small>' : '') + '</td>' +
        '<td class="num">' + (prom != null ? esc(MP.mostrar(p, Math.round(prom * 100) / 100)) : '—') + '</td>' +
        '<td class="num">' + (nums.length ? esc(MP.mostrar(p, Math.min.apply(null, nums.map(function (n) { return n.v; })))) + ' – ' + esc(MP.mostrar(p, Math.max.apply(null, nums.map(function (n) { return n.v; })))) : '—') + '</td>' +
        '<td class="num' + (atrasado ? ' mu-fuera-txt' : '') + '">' + (ult ? fmtFecha(ult.fecha) + ' · ' + esc(MP.mostrar(p, valores(ult)[p.clave])) : 'nunca') + (atrasado ? ' <span title="Es semanal y no se mide hace más de 8 días">⚠</span>' : '') + '</td>' +
        '<td>' + sparkline(p, nums.slice(-40)) + '</td></tr>';
    });
    $('mu-resumen-body').innerHTML = filas.join('');
  }

  function render() {
    setTimeout(G.marcarFiltros, 0);
    var tb = $('mu-body');
    if (!M.cargado || M.sinTabla) {
      tb.innerHTML = '<tr class="day-row empty"><td colspan="24">' + (M.sinTabla ? 'Falta crear la tabla del muestreo: corré base-de-datos/calidad-muestreo.sql en Supabase.' : 'Cargando…') + '</td></tr>';
      return;
    }
    var l = filtrados();
    $('mu-count').textContent = '(' + l.length + ')';
    renderKpis(l);
    $('mu-tabla-wrap').hidden = M.modo !== 'tabla';
    $('mu-resumen-wrap').hidden = M.modo !== 'resumen';
    document.querySelectorAll('#mu-modos button').forEach(function (b) { b.classList.toggle('active', b.dataset.modo === M.modo); });
    if (M.modo === 'tabla') renderTabla(l); else renderResumen(l);
  }

  // ---------------- Modal ----------------
  function pintarEstado(p, cont) {
    var inp = cont.querySelector('[data-k="' + p.clave + '"]');
    var v = leerValor(p, cont), e = MP.evaluar(p, v);
    var row = inp.closest('.mu-campo');
    row.classList.toggle('fuera', e === 'fuera');
    row.classList.toggle('ok', e === 'ok');
  }
  function leerValor(p, cont) {
    var el = cont.querySelector('[data-k="' + p.clave + '"]');
    if (p.tipo === 'check') return el.dataset.v || '';
    var t = String(el.value || '').trim().replace(/\s/g, '').replace(',', '.');
    return t === '' || isNaN(Number(t)) ? '' : Number(t);
  }
  function armarCampos(m) {
    var v = valores(m), cont = $('mu-campos');
    var html = '';
    MP.GRUPOS.forEach(function (g) {
      var ps = cat().filter(function (p) { return p.grupo === g.id; });
      if (!ps.length) return;
      html += '<fieldset class="mu-grupo"><legend>' + esc(g.label) + ' <span class="mu-frec">' + esc(g.frecuencia) + '</span></legend>';
      ps.forEach(function (p) {
        var val = v[p.clave];
        html += '<div class="mu-campo"><label>' + esc(p.label) + (p.unidad ? ' <span class="fm-hint">' + esc(p.unidad) + '</span>' : '') + '<small>ref. ' + esc(p.ref) + '</small></label>';
        if (p.tipo === 'check') {
          html += '<div class="mu-check" data-k="' + p.clave + '" data-v="' + esc(val === 'ok' || val === 'no' ? val : '') + '">' +
            '<button type="button" data-v="">—</button><button type="button" data-v="ok">' + esc(p.si || 'Conforme') + '</button><button type="button" data-v="no">' + esc(p.no || 'No conforme') + '</button></div>';
        } else {
          // texto con teclado decimal: se acepta coma o punto ("0,15" o "0.15")
          html += '<input type="text" class="mu-num" inputmode="decimal" autocomplete="off" maxlength="10" data-k="' + p.clave + '" value="' + (typeof val === 'number' ? String(val).replace('.', ',') : '') + '"' + (val === 'ok' ? ' placeholder="✓ (planilla)"' : ' placeholder="—"') + '>';
        }
        html += '</div>';
      });
      html += '</fieldset>';
    });
    cont.innerHTML = html;
    cont.querySelectorAll('.mu-check').forEach(function (box) {
      function marcar() { box.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === box.dataset.v); }); }
      marcar();
      box.querySelectorAll('button').forEach(function (b) {
        b.addEventListener('click', function () { if (b.disabled) return; box.dataset.v = b.dataset.v; marcar(); actualizarAviso(); });
      });
    });
    cont.querySelectorAll('input[data-k]').forEach(function (i) {
      // un "✓" de la planilla vieja se conserva si no se escribe un número
      if (v[i.dataset.k] === 'ok') i.dataset.okViejo = '1';
      i.addEventListener('input', actualizarAviso);
    });
    actualizarAviso();
  }
  function valoresDelForm() {
    var cont = $('mu-campos'), out = {};
    cat().forEach(function (p) {
      var el = cont.querySelector('[data-k="' + p.clave + '"]');
      if (!el) return;
      var v = leerValor(p, cont);
      if (v === '' && el.dataset.okViejo) v = 'ok';
      if (v !== '') out[p.clave] = v;
    });
    // lo que no está en el catálogo activo (parámetros desactivados) no se pierde
    var previo = M.edit ? valores(M.filas.find(function (x) { return x.id === M.edit; })) : {};
    Object.keys(previo).forEach(function (k) { if (!cat().some(function (p) { return p.clave === k; })) out[k] = previo[k]; });
    return out;
  }
  function actualizarAviso() {
    M.avisado = '';
    var cont = $('mu-campos');
    cat().forEach(function (p) { if (cont.querySelector('[data-k="' + p.clave + '"]')) pintarEstado(p, cont); });
    var malos = Array.prototype.filter.call(cont.querySelectorAll('input.mu-num'), function (i) { var t = String(i.value || '').trim(); return t !== '' && isNaN(Number(t.replace(/\s/g, '').replace(',', '.'))); });
    Array.prototype.forEach.call(cont.querySelectorAll('input.mu-num'), function (i) { i.classList.toggle('mu-invalido', malos.indexOf(i) !== -1); });
    M.invalidos = malos.length;
    var f = MP.fueraDeRango(cat(), valoresDelForm());
    var av = $('mu-aviso');
    av.hidden = !f.length;
    av.innerHTML = f.length ? '⚠ Fuera de referencia: <b>' + f.map(function (p) { return esc(p.corto); }).join(', ') + '</b> — anotá en Observaciones qué se hizo (ej. "se agregó producto y se volvió a medir").' : '';
  }
  function abrir(id) {
    var m = id ? M.filas.find(function (x) { return x.id === id; }) : null;
    M.edit = m ? m.id : null; M.avisado = '';
    var ahora = new Date();
    var d = m || { fecha: hoy(), hora: String(ahora.getHours()).padStart(2, '0') + ':' + String(ahora.getMinutes()).padStart(2, '0'), lote: String(MP.loteDelDia(hoy())), valores: {} };
    $('mu-title').textContent = m ? 'Muestreo del ' + fmtFecha(m.fecha) + (m.hora ? ' · ' + m.hora : '') : 'Nuevo muestreo diario';
    $('mu-sub').textContent = m ? 'Cargado por ' + (m.creado_por || '—') + ' · RO-0206 rev. ' + (m.revision || MP.REVISION) : 'RO-0206 rev. ' + MP.REVISION + ' · dejá vacío lo que no se midió';
    $('mu-fecha').value = d.fecha || ''; $('mu-hora').value = d.hora || ''; $('mu-lote').value = d.lote || '';
    $('mu-lote').dataset.auto = m ? '' : '1';
    $('mu-resp').value = d.responsable || '';
    $('mu-resp-dl').innerHTML = responsables().map(function (r) { return '<option value="' + esc(r) + '">'; }).join('');
    $('mu-obs').value = d.observaciones || '';
    armarCampos(d);
    var ro = anulado(m) || !puede();
    Array.prototype.forEach.call($('muestreo-modal').querySelectorAll('input, textarea, .mu-check button'), function (el) { el.disabled = ro; });
    $('mu-save').style.display = ro ? 'none' : '';
    $('mu-conformes').style.display = ro ? 'none' : '';
    $('mu-anular').style.display = m && !anulado(m) && puede() ? '' : 'none';
    var b = $('muestreo-modal').querySelector('.anulado-banner');
    if (anulado(m)) {
      if (!b) { b = document.createElement('div'); b.className = 'anulado-banner'; $('mu-sub').insertAdjacentElement('afterend', b); }
      b.textContent = G.anulacionTexto({ anuladoEn: m.anulado_en, anuladoPor: m.anulado_por, motivoAnulacion: m.motivo_anulacion, __genero: 'o' });
    } else if (b) b.remove();
    $('muestreo-overlay').classList.add('show');
  }
  function cerrar() { $('muestreo-overlay').classList.remove('show'); M.edit = null; }

  $('mu-fecha').addEventListener('change', function () { if ($('mu-lote').dataset.auto && this.value) $('mu-lote').value = String(MP.loteDelDia(this.value)); });
  $('mu-lote').addEventListener('input', function () { this.dataset.auto = ''; });
  $('mu-conformes').addEventListener('click', function () {
    var n = 0;
    $('mu-campos').querySelectorAll('.mu-check').forEach(function (box) { if (!box.dataset.v) { box.dataset.v = 'ok'; n++; box.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === 'ok'); }); } });
    actualizarAviso();
    toast(n ? n + ' controles sin número marcados como conformes. Revisá que sea así antes de guardar.' : 'Ya estaban todos marcados.');
  });
  $('mu-cancel').addEventListener('click', cerrar);
  $('mu-save').addEventListener('click', function () {
    if (!puede()) return;
    var previo = M.edit ? M.filas.find(function (x) { return x.id === M.edit; }) : null;
    var fecha = $('mu-fecha').value, hora = $('mu-hora').value;
    if (!fecha) { toast('Poné la fecha del muestreo.'); return; }
    if (fecha > hoy()) { toast('La fecha no puede ser futura.'); return; }
    if (M.invalidos) { toast('Hay valores que no son números (marcados en rojo). Usá solo números, con coma o punto.'); return; }
    var vals = valoresDelForm();
    if (!Object.keys(vals).length) { toast('No cargaste ningún valor.'); return; }
    var obs = $('mu-obs').value.trim();
    var f = MP.fueraDeRango(cat(), vals);
    var dup = M.filas.find(function (x) { return !anulado(x) && x.id !== M.edit && x.fecha === fecha && (x.hora || '') === (hora || ''); });
    // Avisos que piden tocar Guardar otra vez
    var clave = (f.length && !obs ? 'f' : '') + (dup ? 'd' : '');
    if (clave && M.avisado !== clave) {
      M.avisado = clave;
      var t = [];
      if (dup) t.push('Ya hay un muestreo del ' + fmtFecha(fecha) + (hora ? ' a las ' + hora : '') + '.');
      if (f.length && !obs) t.push('Hay valores fuera de referencia (' + f.map(function (p) { return p.corto; }).join(', ') + ') y no anotaste qué se hizo.');
      toast(t.join(' ') + ' Tocá Guardar de nuevo para guardarlo igual.', 7000);
      $('mu-aviso').hidden = false;
      return;
    }
    var m = Object.assign({}, previo || { id: nuevoId(), creado_por: G.usuario(), revision: MP.REVISION }, {
      fecha: fecha, hora: hora, lote: $('mu-lote').value.trim(), responsable: $('mu-resp').value.trim(), observaciones: obs, valores: vals,
    });
    var btn = $('mu-save'); btn.disabled = true; btn.textContent = 'Guardando…';
    guardar(m).then(function (ok) {
      btn.disabled = false; btn.textContent = 'Guardar';
      if (!ok) return;
      cerrar();
      F.anio = Number(fecha.slice(0, 4));
      armarFiltros(); render();
      toast(previo ? 'Muestreo guardado.' : 'Muestreo del ' + fmtFecha(fecha) + ' cargado' + (f.length ? ' · ' + f.length + ' valor' + (f.length > 1 ? 'es' : '') + ' fuera de referencia' : '') + '.');
    });
  });
  $('mu-anular').addEventListener('click', function () {
    var m = M.filas.find(function (x) { return x.id === M.edit; });
    if (!m) return;
    G.pedirMotivo('Anular el muestreo del ' + fmtFecha(m.fecha), (m.hora ? m.hora + ' · ' : '') + 'lote ' + (m.lote || '—') + '. Queda registrado como anulado y no cuenta en los indicadores.', function (motivo) {
      var a = Object.assign({}, m, { anulado_en: new Date().toISOString(), anulado_por: G.usuario(), motivo_anulacion: motivo });
      guardar(a).then(function (ok) { if (ok) { cerrar(); render(); toast('Muestreo anulado.'); } });
    });
  });
  $('mu-nuevo').addEventListener('click', function () { abrir(null); });
  $('mu-body').addEventListener('click', function (e) { var tr = e.target.closest('tr[data-id]'); if (tr) abrir(tr.dataset.id); });
  ['mu-f-anio', 'mu-f-mes', 'mu-f-ver', 'mu-f-resp'].forEach(function (id) {
    $(id).addEventListener('change', function () {
      var k = { 'mu-f-anio': 'anio', 'mu-f-mes': 'mes', 'mu-f-ver': 'ver', 'mu-f-resp': 'resp' }[id];
      F[k] = k === 'anio' ? Number(this.value) : this.value; render();
    });
  });
  $('mu-f-buscar').addEventListener('input', function () { F.buscar = this.value; render(); });
  document.querySelectorAll('#mu-modos button').forEach(function (b) { b.addEventListener('click', function () { M.modo = b.dataset.modo; render(); }); });
  var limpiar = document.querySelector('.fbar-limpiar[data-limpiar="mu"]');
  if (limpiar) limpiar.addEventListener('click', function () { F = { anio: null, mes: '', ver: '', resp: '', buscar: '' }; $('mu-f-buscar').value = ''; armarFiltros(); render(); G.marcarFiltros(); });

  // CSV con las columnas de la planilla RO-0206
  $('mu-csv').addEventListener('click', function () {
    var l = filtrados().slice().reverse(), c = cat();
    var q = function (t) { return '"' + String(t == null ? '' : t).replace(/"/g, '""') + '"'; };
    var enc = ['Fecha', 'Hora', 'Lote'].concat(c.map(function (p) { return grupoDe(p.grupo).label + ' - ' + p.label + unidad(p); }), ['Fuera de referencia', 'Observaciones', 'Responsable', 'Estado']);
    var filas = l.map(function (m) {
      return [fmtFecha(m.fecha), m.hora || '', m.lote || ''].concat(c.map(function (p) { var v = valores(m)[p.clave]; return v == null || v === '' ? 's/d' : MP.mostrar(p, v); }),
        [fuera(m).map(function (p) { return p.corto; }).join(', '), m.observaciones || '', m.responsable || '', anulado(m) ? 'ANULADO' : '']);
    });
    var txt = [enc.map(q).join(';')].concat(filas.map(function (f) { return f.map(q).join(';'); })).join('\r\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8' }));
    a.download = 'muestreo-diario-RO-0206-' + F.anio + (F.mes ? '-' + String(F.mes).padStart(2, '0') : '') + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  });

  // ---------------- Sifoncito ----------------
  // Al entrar: muestreo atrasado (falta el de ayer o de hoy), controles
  // semanales que no se hacen hace más de 8 días y desvíos sin observación.
  function diaHabilAnterior(f) { var d = G.sumarDias(f, -1); return new Date(d + 'T12:00:00').getDay() === 0 ? G.sumarDias(d, -1) : d; }
  function revisar() {
    if (M.revisado) return;
    M.revisado = true;
    G.memListo().then(function () {
      if (!G.memPuede('cal-mu')) return;
      var vig = M.filas.filter(function (m) { return !anulado(m) && m.fecha; });
      if (!vig.length) return;
      var items = [];
      var ult = vig.reduce(function (a, m) { return !a || m.fecha > a ? m.fecha : a; }, '');
      if (ult < diaHabilAnterior(hoy())) items.push({ t: 'El último muestreo cargado es del <b>' + fmtFecha(ult) + '</b>.', s: 'Si hubo producción después, falta cargarlo.', ir: null });
      var semanales = cat().filter(function (p) { return grupoDe(p.grupo).frecuencia === 'Semanal'; });
      var atras = semanales.filter(function (p) {
        var u = vig.filter(function (m) { return MP.evaluar(p, valores(m)[p.clave]) !== 'sd'; }).reduce(function (a, m) { return !a || m.fecha > a ? m.fecha : a; }, '');
        return !u || G.difDias(u, hoy()) > 8;
      });
      if (atras.length) items.push({ t: 'Controles <b>semanales</b> sin medir hace más de 8 días: ' + atras.map(function (p) { return esc(grupoDe(p.grupo).label + ' · ' + p.label); }).join('; ') + '.', s: 'En la próxima producción conviene medirlos.', ir: null });
      var desde = G.sumarDias(hoy(), -7);
      var sinObs = vig.filter(function (m) { return m.fecha >= desde && fuera(m).length && !String(m.observaciones || '').trim(); });
      if (sinObs.length) items.push({ t: '<b>' + sinObs.length + '</b> muestreo' + (sinObs.length > 1 ? 's' : '') + ' de esta semana con valores fuera de referencia y sin anotar qué se hizo.', s: 'Ej.: ' + fmtFecha(sinObs[0].fecha) + ' · ' + fuera(sinObs[0]).map(function (p) { return esc(p.corto); }).join(', '), ir: sinObs[0].id });
      if (!items.length) return;
      var ul = document.createElement('ul'); ul.className = 'sug-lista';
      items.forEach(function (it) {
        var li = document.createElement('li');
        li.innerHTML = '<span>' + it.t + '<small>' + it.s + '</small></span>' + (it.ir ? '<button type="button">Abrir</button>' : '');
        if (it.ir) li.querySelector('button').addEventListener('click', function () { window.AyudaAnafer.cerrarSugerencia(); abrir(it.ir); });
        ul.appendChild(li);
      });
      G.sugerir(G.conMemoria({ id: 'cal-mu', titulo: 'Sifoncito: muestreo diario', texto: 'Miré el muestreo diario:', cuerpo: ul,
        textoAhoraNo: 'Mañana me recordás', textoNunca: 'No me avises más de esto' }, 'cal-mu', 1));
    });
  }

  // ---------------- ⚙ → Calidad: valores de referencia ----------------
  function boxReferencias() {
    var box = document.createElement('div'); box.className = 'cal-lista mu-ref-box'; box.dataset.lista = 'muestreo_parametros';
    function pintar() {
      var c = MP.catalogo(M.ajustes), editable = puede();
      box.innerHTML = '<h4>Muestreo diario: valores de referencia <span style="font-weight:400;text-transform:none;">· RO-0206 rev. ' + MP.REVISION + ' · lo que queda fuera se marca en amarillo</span></h4>' +
        '<div class="cal-personal"><table><thead><tr><th>Parámetro</th><th>Tipo</th><th class="c">Mínimo</th><th class="c">Máximo</th><th>Referencia (texto)</th><th class="c">Se mide</th></tr></thead><tbody>' +
        c.map(function (p) {
          return '<tr data-k="' + p.clave + '"><td>' + esc(p.label) + ' <span class="fm-hint">' + esc(grupoDe(p.grupo).label) + '</span></td><td>' + (p.tipo === 'num' ? 'Número' + unidad(p) : 'Conforme / No') + '</td>' +
            (p.tipo === 'num' ? '<td class="c"><input type="number" step="any" class="r-min" value="' + (p.min != null ? p.min : '') + '"' + (editable ? '' : ' disabled') + '></td><td class="c"><input type="number" step="any" class="r-max" value="' + (p.max != null ? p.max : '') + '"' + (editable ? '' : ' disabled') + '></td>' : '<td class="c fm-hint">—</td><td class="c fm-hint">—</td>') +
            '<td><input type="text" class="r-ref" maxlength="40" value="' + esc(p.ref) + '"' + (editable ? '' : ' disabled') + '></td><td class="c"><input type="checkbox" class="r-act"' + (p.activo !== false ? ' checked' : '') + (editable ? '' : ' disabled') + '></td></tr>';
        }).join('') + '</tbody></table></div>' +
        (editable ? '<div class="addrow" style="justify-content:flex-end;gap:8px;"><button class="btn" type="button" data-def>Volver a los de la planilla</button><button class="btn primary" type="button" data-save>Guardar referencias</button></div>' : '');
      var bs = box.querySelector('[data-save]');
      if (bs) bs.addEventListener('click', function () {
        var aj = [];
        box.querySelectorAll('tr[data-k]').forEach(function (tr) {
          var p = MP.PARAMS.find(function (x) { return x.clave === tr.dataset.k; });
          var a = { clave: p.clave }, cambio = false;
          var mn = tr.querySelector('.r-min'), mx = tr.querySelector('.r-max');
          var nv = function (el) { var t = String(el.value).replace(',', '.').trim(); return t === '' ? null : Number(t); };
          if (mn && nv(mn) !== (p.min != null ? p.min : null)) { a.min = nv(mn); cambio = true; }
          if (mx && nv(mx) !== (p.max != null ? p.max : null)) { a.max = nv(mx); cambio = true; }
          var ref = tr.querySelector('.r-ref').value.trim();
          if (ref && ref !== p.ref) { a.ref = ref; cambio = true; }
          if (!tr.querySelector('.r-act').checked) { a.activo = false; cambio = true; }
          if (cambio) aj.push(a);
        });
        guardarAjustes(aj, 'Referencias del muestreo guardadas.');
      });
      var bd = box.querySelector('[data-def]');
      if (bd) bd.addEventListener('click', function () { guardarAjustes([], 'Se volvió a las referencias de la planilla (rev. ' + MP.REVISION + ').'); });
    }
    function guardarAjustes(aj, msg) {
      if (!sb()) return;
      Promise.resolve(sb().from('calidad_listas').upsert({ id: 'muestreo_parametros', valores: aj })).then(function (res) {
        if (res && res.error) { toast('No se pudieron guardar las referencias: ' + res.error.message, 7000); return; }
        M.ajustes = aj; pintar(); toast(msg);
      });
    }
    box.innerHTML = '<h4>Muestreo diario: valores de referencia</h4><div class="fm-hint">Cargando…</div>';
    cargar(true).then(pintar);
    return box;
  }

  // ---------------- Estadísticas (tablero de Calidad y Dashboards) ----------------
  function vigentes() { return M.filas.filter(function (m) { return !anulado(m) && m.fecha; }); }
  function ultimoMuestreo() { return vigentes().reduce(function (a, m) { return !a || m.fecha > a ? m.fecha : a; }, ''); }
  // Controles semanales: última vez que se midieron (a hoy)
  function semanales() {
    var vig = vigentes();
    return cat().filter(function (p) { return grupoDe(p.grupo).frecuencia === 'Semanal'; }).map(function (p) {
      var u = vig.filter(function (m) { return MP.evaluar(p, valores(m)[p.clave]) !== 'sd'; }).reduce(function (a, m) { return !a || m.fecha > a ? m.fecha : a; }, '');
      var d = u ? G.difDias(u, hoy()) : null;
      return { p: p, ultima: u, dias: d, atrasado: d == null || d > 8 };
    });
  }
  // Por parámetro: medidos, fuera, promedio (de los numéricos)
  function porParametro(lista) {
    return cat().map(function (p) {
      var med = 0, fu = 0, nums = [];
      lista.forEach(function (m) {
        var v = valores(m)[p.clave], e = MP.evaluar(p, v);
        if (e === 'sd') return;
        med++; if (e === 'fuera') fu++;
        if (typeof v === 'number') nums.push(v);
      });
      return { p: p, medidos: med, fuera: fu, prom: nums.length ? nums.reduce(function (a, b) { return a + b; }, 0) / nums.length : null, nums: nums };
    });
  }
  function enMeses(m, anio, desde, hasta) {
    var a = Number(String(m.fecha).slice(0, 4)), mes = Number(String(m.fecha).slice(5, 7));
    return a === Number(anio) && mes >= desde && mes <= hasta;
  }
  // Resumen de un mes (YYYY-MM) para Dashboards
  function resumenMes(ym) {
    var l = vigentes().filter(function (m) { return String(m.fecha).slice(0, 7) === ym; });
    return { muestreos: l.length, conDesvio: l.filter(function (m) { return fuera(m).length; }).length, parametros: porParametro(l) };
  }

  // Sección "Muestreo diario" del tablero Indicadores de Calidad (calidad.js la
  // llama al final de renderDash con el período y sus helpers de dibujo).
  var AMAR = '#f59e0b', VERDE = '#16a34a', GRIS = '#94a1ab';
  function dash(F, H) {
    var box = $('cd-mu');
    if (!box) return;
    if (!M.cargado) { cargar().then(function () { if (M.cargado) dash(F, H); }); return; }
    if (M.sinTabla || !vigentes().length) { box.hidden = true; return; }
    box.hidden = false;
    var pctTxt = function (a, b) { return b ? Math.round(a / b * 100) + '%' : '—'; };
    var lista = vigentes().filter(function (m) { return enMeses(m, F.anio, F.desde, F.hasta); });
    var conF = lista.filter(function (m) { return fuera(m).length; });
    var pp = porParametro(lista).filter(function (x) { return x.medidos; });
    var peor = pp.filter(function (x) { return x.fuera; }).sort(function (a, b) { return b.fuera / b.medidos - a.fuera / a.medidos || b.fuera - a.fuera; })[0];
    var dio = pp.find(function (x) { return x.p.clave === 'clo2_dioxon'; });
    var ult = ultimoMuestreo(), dUlt = ult ? G.difDias(ult, hoy()) : null;
    var sem = semanales(), atras = sem.filter(function (x) { return x.atrasado; });
    var mesesN = 0; for (var k = F.desde; k <= F.hasta; k++) if (lista.some(function (m) { return Number(String(m.fecha).slice(5, 7)) === k; })) mesesN++;
    $('cd-mu-kpis').innerHTML = [
      H.kpiCard({ c: '#0d9488', ico: '🧪', lab: 'Muestreos del período', val: lista.length.toLocaleString('es-AR'), sub: mesesN ? 'Promedio ' + Math.round(lista.length / mesesN) + ' por mes' : 'Sin muestreos en el período' }),
      H.kpiCard({ c: AMAR, ico: '⚠️', lab: 'Con algún valor fuera', val: pctTxt(conF.length, lista.length), vc: conF.length ? '#b45309' : VERDE, sub: conF.length + ' de ' + lista.length + ' muestreos', extra: lista.length && !conF.length ? H.tag('Todo en referencia', true) : '' }),
      H.kpiCard({ c: '#d48f00', ico: '📉', lab: 'Parámetro que más falla', val: peor ? esc(peor.p.corto) : '—', vc: peor ? '#b45309' : VERDE, sub: peor ? peor.fuera + ' de ' + peor.medidos + ' mediciones (' + pctTxt(peor.fuera, peor.medidos) + ') · ref. ' + esc(peor.p.ref) : 'Ninguno fuera de referencia' }),
      H.kpiCard({ c: '#2ba9e0', ico: '💧', lab: 'ClO₂ Dioxon en referencia', val: dio ? pctTxt(dio.medidos - dio.fuera, dio.medidos) : '—', vc: dio ? (dio.fuera / dio.medidos > 0.2 ? '#b45309' : VERDE) : GRIS, sub: dio && dio.prom != null ? 'Promedio ' + MP.mostrar(dio.p, Math.round(dio.prom * 100) / 100) + ' ppm · ref. ' + esc(dio.p.ref) : '' }),
      H.kpiCard({ c: '#3456a8', ico: '📅', lab: 'Último muestreo', val: ult ? fmtFecha(ult) : '—', vc: dUlt != null && dUlt > 2 ? '#b45309' : null, sub: dUlt == null ? '' : dUlt === 0 ? 'Hoy' : dUlt === 1 ? 'Ayer' : 'Hace ' + dUlt + ' días' }),
      H.kpiCard({ c: '#8b5cf6', ico: '🗓️', lab: 'Semanales atrasados', val: atras.length, vc: atras.length ? '#b45309' : VERDE, sub: atras.length ? 'Sin medir hace más de 8 días' : 'Al día', extra: atras.length ? '' : H.tag('Al día', true) }),
    ].join('');
    var lab = $('cd-mu-kpis').querySelector('.cq-kpi:nth-child(3) .val'); if (lab) lab.style.fontSize = '20px';

    // Barras por mes: sin desvíos (verde) / con desvíos (amarillo)
    var Hpx = 180, meses = [];
    for (var mm = F.desde; mm <= F.hasta; mm++) meses.push(mm);
    var porMes = meses.map(function (mm) { var l = lista.filter(function (m) { return Number(String(m.fecha).slice(5, 7)) === mm; }); return { mm: mm, total: l.length, f: l.filter(function (m) { return fuera(m).length; }).length }; });
    var maxV = Math.max.apply(null, porMes.map(function (x) { return x.total; }).concat([1])) * 1.12;
    var ev = '<div class="cq-vchart" style="min-width:' + (meses.length * 42) + 'px">';
    [0.25, 0.5, 0.75, 1].forEach(function (f) { ev += '<div class="cq-vgrid" style="bottom:' + (f * Hpx + 30) + 'px"></div>'; });
    ev += '<div class="cq-vcols">';
    porMes.forEach(function (x) {
      var h = x.total / maxV * Hpx, ok = x.total - x.f;
      var seg = function (v, c) { return v ? '<div style="height:' + (v / x.total * h) + 'px;background:' + c + '"></div>' : ''; };
      ev += '<div class="cq-vcol" title="' + esc(MESES[x.mm - 1] + ' ' + F.anio + '\nMuestreos: ' + x.total + '\nSin desvíos: ' + ok + '\nCon desvíos: ' + x.f) + '"><div class="cq-vplot" style="height:' + Hpx + 'px">' +
        (x.total ? '<div class="cq-vlab" style="bottom:' + (h + 6) + 'px">' + x.total + '</div>' : '') +
        '<div class="cq-vstack" style="height:' + h + 'px">' + seg(x.f, AMAR) + seg(ok, VERDE) + '</div></div><div class="cq-vx">' + H.MES_CORTO[x.mm - 1] + '</div></div>';
    });
    $('cd-mu-evol').innerHTML = lista.length ? ev + '</div></div>' : '<div class="cq-empty">Sin muestreos en el período.</div>';

    // Controles semanales (a hoy)
    $('cd-mu-semanal').innerHTML = sem.length ? sem.map(function (x) {
      var c = x.atrasado ? '#b45309' : VERDE;
      return '<div class="mu-sem"><div><b>' + esc(grupoDe(x.p.grupo).label) + '</b><span>' + esc(x.p.label) + '</span></div>' +
        '<div class="mu-sem-v" style="color:' + c + '">' + (x.ultima ? fmtFecha(x.ultima) + '<small>' + (x.dias === 0 ? 'hoy' : 'hace ' + x.dias + ' día' + (x.dias === 1 ? '' : 's')) + '</small>' : 'Nunca') + '</div></div>';
    }).join('') : '<div class="cq-empty">No hay controles semanales activos.</div>';

    // Desvíos por parámetro (ordenado por % fuera)
    var conDesv = pp.filter(function (x) { return x.fuera; }), sinDesv = pp.filter(function (x) { return !x.fuera; });
    H.ranking('cd-mu-param', conDesv.sort(function (a, b) { return b.fuera / b.medidos - a.fuera / a.medidos || b.medidos - a.medidos; }).map(function (x) {
      return { label: x.p.corto + (x.p.unidad ? ' (' + x.p.unidad + ')' : ''), total: x.medidos, parte: x.fuera, sub: 'ref. ' + x.p.ref + (x.prom != null ? ' · promedio ' + MP.mostrar(x.p, Math.round(x.prom * 100) / 100) : '') };
    }), AMAR, function (x) { return x.parte + ' / ' + x.total + ' · ' + pctTxt(x.parte, x.total); });
    if (!conDesv.length) $('cd-mu-param').innerHTML = lista.length ? '<div class="cq-empty">Ningún parámetro quedó fuera de referencia en el período. 👌</div>' : '<div class="cq-empty">Sin muestreos en el período.</div>';
    if (sinDesv.length && conDesv.length) $('cd-mu-param').insertAdjacentHTML('beforeend', '<div class="mu-sin-desv">✓ Sin desvíos en el período: ' + sinDesv.map(function (x) { return esc(x.p.corto); }).join(' · ') + '</div>');

    // ClO₂ por mes: promedios contra la franja de referencia
    var cd = cat().find(function (p) { return p.clave === 'clo2_dioxon'; }), cf = cat().find(function (p) { return p.clave === 'clo2_fotometro'; });
    var series = [cd, cf].filter(Boolean).map(function (p, i) {
      return { p: p, color: i ? '#2ba9e0' : '#223c7e', pts: meses.map(function (mm) {
        var v = lista.filter(function (m) { return Number(String(m.fecha).slice(5, 7)) === mm; }).map(function (m) { return valores(m)[p.clave]; }).filter(function (v) { return typeof v === 'number'; });
        return v.length ? { mm: mm, v: v.reduce(function (a, b) { return a + b; }, 0) / v.length, n: v.length, f: v.filter(function (x) { return MP.evaluar(p, x) === 'fuera'; }).length } : null;
      }) };
    });
    var todos = [].concat.apply([], series.map(function (s) { return s.pts.filter(Boolean).map(function (x) { return x.v; }); }));
    if (!todos.length || !cd) { $('cd-mu-clo2').innerHTML = '<div class="cq-empty">Sin mediciones de ClO₂ en el período.</div>'; }
    else {
      // ancho del panel (sin deformar textos ni puntos); con muchos meses, scroll
      var anchoPanel = ($('cd-mu-clo2').parentNode && $('cd-mu-clo2').parentNode.clientWidth) || 0;
      var W = Math.max(meses.length * 64, anchoPanel - 4, 320), Hh = 200, pl = 40, pr = 12, pt = 14, pb = 26;
      var ymax = Math.max.apply(null, todos.concat([cd.max != null ? cd.max * 1.15 : 0, 0.05])) * 1.1;
      var x = function (i) { return pl + (i + 0.5) * (W - pl - pr) / meses.length; };
      var y = function (v) { return pt + (1 - v / ymax) * (Hh - pt - pb); };
      var svg = '<svg class="mu-clo2" viewBox="0 0 ' + W + ' ' + Hh + '" width="' + W + '" height="' + Hh + '" role="img" aria-label="ClO₂ promedio por mes">';
      if (cd.min != null || cd.max != null) {
        var yTop = y(cd.max != null ? cd.max : ymax), yBot = y(cd.min != null ? cd.min : 0);
        svg += '<rect x="' + pl + '" y="' + yTop.toFixed(1) + '" width="' + (W - pl - pr) + '" height="' + (yBot - yTop).toFixed(1) + '" fill="rgba(22,163,74,.14)"/>';
        [cd.min, cd.max].forEach(function (v) { if (v != null) svg += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" stroke="#16a34a" stroke-dasharray="4 3" stroke-width="1"/><text x="' + (pl - 6) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#16a34a">' + String(v).replace('.', ',') + '</text>'; });
      }
      meses.forEach(function (mm, i) { svg += '<text x="' + x(i).toFixed(1) + '" y="' + (Hh - 8) + '" text-anchor="middle" font-size="10.5" fill="#94a1ab">' + H.MES_CORTO[mm - 1] + '</text>'; });
      series.forEach(function (s) {
        var tramo = [];
        var flush = function () { if (tramo.length > 1) svg += '<polyline fill="none" stroke="' + s.color + '" stroke-width="2" points="' + tramo.join(' ') + '"/>'; tramo = []; };
        s.pts.forEach(function (q, i) { if (q) tramo.push(x(i).toFixed(1) + ',' + y(q.v).toFixed(1)); else flush(); });
        flush();
        s.pts.forEach(function (q, i) {
          if (!q) return;
          var fueraProm = MP.evaluar(s.p, q.v) === 'fuera';
          svg += '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(q.v).toFixed(1) + '" r="4" fill="' + (fueraProm ? AMAR : s.color) + '" stroke="' + s.color + '" stroke-width="1.5"><title>' + esc(s.p.label + ' · ' + MESES[q.mm - 1] + ': promedio ' + MP.mostrar(s.p, Math.round(q.v * 1000) / 1000) + ' ppm (' + q.n + ' mediciones, ' + q.f + ' fuera de referencia)') + '</title></circle>';
        });
      });
      svg += '</svg>';
      $('cd-mu-clo2').innerHTML = svg;
    }
    var subs = series.map(function (s) {
      var n = 0, f = 0; s.pts.forEach(function (q) { if (q) { n += q.n; f += q.f; } });
      return n ? s.p.label.replace(/^ClO₂ \((.*)\)$/, '$1') + ': ' + pctTxt(f, n) + ' fuera de referencia' : '';
    }).filter(Boolean);
    $('cd-mu-clo2-sub').textContent = 'Promedio mensual · la franja verde es la referencia' + (subs.length ? ' · en el período, ' + subs.join('; ') : '');
  }

  // ---------------- Entrada a la pestaña ----------------
  function mostrar() {
    if (!M.cargado) render();
    cargar().then(function () {
      if (G.vista() !== 'muestreo') return;
      armarFiltros(); render();
      if (!M.sinTabla) revisar();
      G.marcarFiltros();
    });
  }

  window.Muestreo = { mostrar: mostrar, abrir: abrir, boxReferencias: boxReferencias, recargar: function () { return cargar(true); },
    // para Dashboards / indicadores
    datos: function () { return { filas: M.filas.slice(), catalogo: cat() }; },
    dash: dash, cargar: cargar, cargado: function () { return M.cargado && !M.sinTabla; },
    resumenMes: resumenMes, semanales: semanales, ultimoMuestreo: ultimoMuestreo };
  // Si la app ya abrió esta pestaña antes de que cargara este archivo (perfil
  // que entra directo al muestreo), se muestra ahora.
  if (G.vista() === 'muestreo' && !$('view-muestreo').hidden) mostrar();
})();
