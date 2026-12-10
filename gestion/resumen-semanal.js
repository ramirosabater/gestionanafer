/* =====================================================================
   Gestión Anafer — ⚙ → Acceso → 📧 Resumen semanal
   ---------------------------------------------------------------------
   Lista de quién recibe el mail de los viernes 9:00, pausa, vista previa,
   prueba y últimos envíos. El mail lo arma y lo manda la función
   supabase-functions/resumen-semanal.ts; la programación y las tablas están
   en base-de-datos/resumen-semanal.sql (solo los administradores las ven).
   ===================================================================== */
(function () {
  'use strict';
  var G = window.GestionAnafer;
  if (!G || !document.getElementById('rs-box')) return;
  var $ = function (id) { return document.getElementById(id); };
  var EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
  var cargado = false;

  function msg(t, tono) { var m = $('rs-msg'); m.textContent = t || ''; m.style.color = tono === 'mal' ? 'var(--danger)' : tono === 'bien' ? '#16a34a' : ''; }
  function aviso(html) { var a = $('rs-aviso'); a.hidden = !html; a.innerHTML = html || ''; }
  function lista() {
    return $('rs-para').value.split(/[\s,;]+/).map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
  }
  function fmtFH(t) { var d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('es-AR') + ' ' + d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }); }

  function cargar() {
    var sb = G.sb();
    if (!sb) return;
    // (no toca el mensaje de abajo: puede estar mostrando el resultado de una prueba)
    if (!cargado) $('rs-envios').textContent = 'Cargando…';
    Promise.all([
      Promise.resolve(sb.from('resumen_semanal').select('*').eq('id', 1)),
      Promise.resolve(sb.from('resumen_semanal_envios').select('*').order('creado', { ascending: false }).limit(8)),
    ]).then(function (rs) {
      if (rs[0].error) {
        aviso(/does not exist|relation|schema cache/i.test(rs[0].error.message) ? 'Falta correr <b>base-de-datos/resumen-semanal.sql</b> en Supabase.' : 'No se pudo leer la configuración: ' + G.esc(rs[0].error.message));
        $('rs-envios').textContent = '—'; return;
      }
      aviso('');
      var c = (rs[0].data || [])[0] || { destinatarios: [], activo: true };
      $('rs-para').value = (c.destinatarios || []).join('\n');
      $('rs-activo').checked = c.activo !== false;
      var env = rs[1].error ? [] : (rs[1].data || []);
      $('rs-envios').innerHTML = env.length ? env.map(function (e) {
        return '<div class="rs-env"><span>' + fmtFH(e.creado) + '</span><b class="' + (e.ok ? 'ok' : 'mal') + '">' + (e.ok ? '✓ enviado' : '✗ no salió') + '</b><span>' + (e.prueba ? 'Prueba a ' : 'A ') + G.esc((e.destinatarios || []).join(', ')) + (e.ok ? '' : ' · ' + G.esc(e.error || '')) + '</span></div>';
      }).join('') : 'Todavía no se envió ninguno.';
      cargado = true;
    });
  }
  function llamar(accion) {
    return G.sb().functions.invoke('resumen-semanal', { body: { accion: accion } }).then(function (r) {
      if (!r.error) return r.data || {};
      var st = r.error.context && r.error.context.status;
      if (st === 404 || /failed to send|failed to fetch|not found/i.test(r.error.message || '')) throw new Error('Falta publicar la función resumen-semanal en Supabase.');
      return (r.error.context && r.error.context.json ? r.error.context.json().catch(function () { return {}; }) : Promise.resolve({})).then(function (j) { throw new Error((j && j.error) || r.error.message || 'error'); });
    });
  }
  function ocupado(btn, si, txt) { btn.disabled = si; if (si) { btn.dataset.txt = btn.textContent; btn.textContent = txt; } else if (btn.dataset.txt) btn.textContent = btn.dataset.txt; }

  $('rs-guardar').addEventListener('click', function () {
    var l = lista(), malos = l.filter(function (x) { return !EMAIL.test(x); });
    if (malos.length) { msg('Revisá estos emails: ' + malos.join(', '), 'mal'); return; }
    var sinRep = l.filter(function (x, i) { return l.indexOf(x) === i; });
    var btn = this; ocupado(btn, true, 'Guardando…');
    Promise.resolve(G.sb().from('resumen_semanal').upsert({ id: 1, destinatarios: sinRep, activo: $('rs-activo').checked, actualizado: new Date().toISOString(), actualizado_por: G.usuario() })).then(function (r) {
      ocupado(btn, false);
      if (r.error) { msg('No se pudo guardar: ' + r.error.message, 'mal'); return; }
      $('rs-para').value = sinRep.join('\n');
      msg($('rs-activo').checked ? 'Guardado. El próximo viernes a las 9:00 les llega a ' + sinRep.length + ' persona' + (sinRep.length === 1 ? '' : 's') + '.' : 'Guardado. El envío de los viernes está pausado.', 'bien');
    });
  });
  $('rs-vista').addEventListener('click', function () {
    var btn = this, w = window.open('', '_blank');
    if (w) try { w.document.body.innerHTML = '<p style="font-family:sans-serif;color:#555">Armando el resumen…</p>'; } catch (e) {}
    ocupado(btn, true, 'Armando…');
    llamar('vista').then(function (d) {
      ocupado(btn, false);
      if (!d.html) throw new Error('La función no devolvió el mail.');
      var u = URL.createObjectURL(new Blob([d.html], { type: 'text/html' }));
      if (w) w.location.href = u; else window.open(u, '_blank');
      setTimeout(function () { URL.revokeObjectURL(u); }, 5 * 60 * 1000);
      msg('Asunto: ' + (d.asunto || ''));
    }).catch(function (e) { ocupado(btn, false); if (w) w.close(); msg(e.message, 'mal'); });
  });
  $('rs-prueba').addEventListener('click', function () {
    var btn = this; ocupado(btn, true, 'Enviando…');
    llamar('prueba').then(function () {
      ocupado(btn, false); msg('Listo: te mandé una prueba a ' + G.usuario() + '. Fijate en tu bandeja de entrada.', 'bien'); cargar();
    }).catch(function (e) { ocupado(btn, false); msg(e.message, 'mal'); cargar(); });
  });
  var tab = document.querySelector('#acc-tabs button[data-acc="resumen"]');
  if (tab) tab.addEventListener('click', function () { msg(''); cargar(); });
  window.ResumenSemanal = { cargar: cargar, cargado: function () { return cargado; } };
})();
