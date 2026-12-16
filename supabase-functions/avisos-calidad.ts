// =====================================================================
// Edge Function: avisos-calidad
// ---------------------------------------------------------------------
// Mails a los responsables de las acciones de mejora (Calidad):
//   * accion 'asignado' {pac_id}: la pide Gestión al guardar una acción de
//     mejora con responsable nuevo. Le avisa al responsable (con copia a quien
//     la asignó). Si el responsable no tiene email en su ficha, no manda nada y
//     lo dice, para que Calidad le avise por otro lado.
//   * accion 'recordatorios': la base, de lunes a viernes 9:10
//     (base-de-datos/calidad-avisos.sql), con el encabezado x-avisos-clave.
//     Avisa, como mucho una vez por semana por acción:
//       - sin_responder: pasó el plazo para responder y no completó 2, 3 y 4;
//       - accion_vencida: pasó la fecha límite de implementación y sigue abierta.
//     Con copia a quien cargó la acción (si es un email).
// Cada mail queda en calidad_avisos.
//
// Publicarla con "Verify JWT" DESACTIVADO (la llamada programada no trae
// usuario): la función controla la clave o el permiso del usuario.
// Secretos: los mismos de resumen-semanal (GOOGLE_OAUTH_CLIENT_ID,
// GOOGLE_OAUTH_CLIENT_SECRET y GMAIL_REFRESH_TOKEN).
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-avisos-clave',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const SITIO = 'https://anafergestion.netlify.app';
const TZ = 'America/Argentina/Buenos_Aires';
const EMAIL_OK = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}
// deno-lint-ignore no-explicit-any
type Fila = Record<string, any>;
export function hoyAR(d = new Date()): string { return d.toLocaleDateString('en-CA', { timeZone: TZ }); }
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const fmtF = (f?: string | null) => f ? String(f).slice(8, 10) + '/' + String(f).slice(5, 7) + '/' + String(f).slice(0, 4) : '—';
const codigo = (p: Fila) => p.numero + '-' + String(p.anio || '').slice(-2);
const nombre = (e: Fila | null) => e ? [e.nombre, e.apellido].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() : '';
function difDias(a: string, b: string): number { return Math.round((new Date(b.slice(0, 10) + 'T12:00:00Z').getTime() - new Date(a.slice(0, 10) + 'T12:00:00Z').getTime()) / 86400000); }

// ---------------- Qué recordar ----------------
export type Recordatorio = { pac: Fila; tipo: 'sin_responder' | 'accion_vencida' };
export function elegirRecordatorios(pacs: Fila[], avisos: Fila[], hoy: string): Recordatorio[] {
  const reciente = (pacId: string, tipo: string) => avisos.some((a) => a.pac_id === pacId && a.tipo === tipo && a.ok && difDias(String(a.creado).slice(0, 10), hoy) < 7);
  const out: Recordatorio[] = [];
  for (const p of pacs) {
    if (p.anulado_en || p.estado === 'Cerrada' || !p.responsable_legajo) continue;
    if (!p.resp_completo_en && p.plazo_respuesta && p.plazo_respuesta < hoy) {
      if (!reciente(p.id, 'sin_responder')) out.push({ pac: p, tipo: 'sin_responder' });
    } else if (p.resp_completo_en && p.fecha_accion && p.fecha_accion < hoy) {
      if (!reciente(p.id, 'accion_vencida')) out.push({ pac: p, tipo: 'accion_vencida' });
    }
  }
  return out;
}

// ---------------- El mail ----------------
export function armarMail(tipo: string, p: Fila, emp: Fila | null, hoy: string, sinEmail = false): { asunto: string; html: string; texto: string } {
  const quien = nombre(emp) || 'Hola';
  const cod = codigo(p);
  const lineas: [string, string][] = [['Origen', p.origen], ['Clasificación', p.clasificacion], ['Proceso', p.proceso], ['Fecha', fmtF(p.fecha)]].filter((x) => x[1]) as [string, string][];
  let asunto = '', titulo = '', intro = '', color = '#7c3aed', boton = true;
  if (tipo === 'asignado') {
    asunto = 'Acción de mejora ' + cod + ': te la asignaron';
    titulo = 'Tenés una acción de mejora asignada';
    intro = 'Calidad te asignó la acción de mejora <b>' + esc(cod) + '</b>. Tenés que completar los puntos <b>2 (riesgo y causa), 3 (corrección) y 4 (acción correctiva)</b> desde el fichaje' +
      (p.plazo_respuesta ? ', <b>antes del ' + fmtF(p.plazo_respuesta) + '</b>' : '') + '.';
  } else if (tipo === 'sin_responder') {
    const d = difDias(p.plazo_respuesta, hoy);
    asunto = 'Recordatorio: acción de mejora ' + cod + ' sin responder';
    titulo = 'La acción de mejora ' + cod + ' sigue sin responder';
    intro = 'El plazo para completar los puntos 2, 3 y 4 era el <b>' + fmtF(p.plazo_respuesta) + '</b> (hace ' + d + ' día' + (d === 1 ? '' : 's') + '). Entrá al fichaje y completala, o hablá con Calidad si necesitás más tiempo.';
    color = '#b45309';
  } else {
    const d = difDias(p.fecha_accion, hoy);
    asunto = 'Recordatorio: acción de mejora ' + cod + ' con la fecha límite vencida';
    titulo = 'Venció la fecha límite de la acción ' + cod;
    intro = 'La fecha límite de implementación era el <b>' + fmtF(p.fecha_accion) + '</b> (hace ' + d + ' día' + (d === 1 ? '' : 's') + ') y la acción sigue abierta. Si ya la implementaste, avisale a Calidad para que verifique la eficacia y la cierre.';
    color = '#b45309'; boton = false;
  }
  const nota = sinEmail ? '<div style="margin:12px 0 0;font-size:12.5px;background:#fef3c7;color:#92400e;border-radius:8px;padding:8px 10px;">' + esc(nombre(emp) || 'El responsable') + ' no tiene email cargado en su ficha de RR.HH., así que este aviso le llega solo a Calidad: avisale por otro medio (o cargá su email en la ficha).</div>' : '';
  const html = '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:0;background:#eef1f4;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;">' +
    '<table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr><td align="center" style="padding:16px 8px;">' +
    '<table width="600" cellpadding="0" cellspacing="0" role="presentation" style="max-width:600px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;">' +
    '<tr><td style="height:6px;line-height:6px;font-size:0;background-color:' + color + ';">&nbsp;</td></tr>' +
    '<tr><td style="padding:20px 20px 8px;"><div style="font-size:12px;color:#94a1ab;text-transform:uppercase;letter-spacing:.08em;font-weight:700;">Gestión Anafer · Calidad</div>' +
    '<div style="font-size:21px;font-weight:800;color:#1f2d38;margin-top:4px;">' + esc(titulo) + '</div>' +
    '<p style="font-size:14px;color:#1f2d38;line-height:1.5;margin:12px 0 0;">' + (sinEmail ? '' : esc(quien) + ', ') + intro + '</p>' + nota + '</td></tr>' +
    '<tr><td style="padding:8px 20px;"><div style="border:1px solid #e3e8ed;border-left:4px solid ' + color + ';border-radius:10px;padding:12px 14px;">' +
    '<div style="font-size:12px;color:#94a1ab;font-weight:700;text-transform:uppercase;letter-spacing:.06em;">Acción de mejora ' + esc(cod) + '</div>' +
    (lineas.length ? '<div style="font-size:12.5px;color:#5c6b78;margin-top:4px;">' + lineas.map((l) => esc(l[0]) + ': <b>' + esc(l[1]) + '</b>').join(' · ') + '</div>' : '') +
    '<div style="font-size:13.5px;color:#1f2d38;margin-top:8px;white-space:pre-wrap;line-height:1.45;">' + esc(String(p.hallazgo || '').slice(0, 1500)) + '</div></div></td></tr>' +
    (boton ? '<tr><td style="padding:12px 20px 4px;"><a href="' + SITIO + '/fichaje/?ir=calidad" style="display:inline-block;background:#7c3aed;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 18px;border-radius:8px;">Abrir el fichaje → Mis acciones</a>' +
      '<div style="font-size:12px;color:#5c6b78;margin-top:8px;">Entrá con tu legajo y PIN, tocá <b>🔬 Calidad</b> → <b>🛠 Mis acciones</b>, completá los puntos 2, 3 y 4 y guardá.</div></td></tr>' : '') +
    '<tr><td style="padding:14px 20px 20px;font-size:11.5px;color:#94a1ab;">Este mail lo manda solo el sistema de Gestión Anafer. Si tenés dudas, consultá con Calidad.</td></tr>' +
    '</table></td></tr></table></body></html>';
  const texto = titulo + '\n\n' + intro.replace(/<[^>]+>/g, '') + '\n\nAcción de mejora ' + cod + '\n' + lineas.map((l) => l[0] + ': ' + l[1]).join(' · ') + '\n\n' + String(p.hallazgo || '') +
    (boton ? '\n\nFichaje: ' + SITIO + '/fichaje/?ir=calidad (legajo y PIN → Calidad → Mis acciones)' : '') + '\n';
  return { asunto, html, texto };
}

// ---------------- Gmail ----------------
async function tokenGmail(): Promise<string> {
  const refresh = Deno.env.get('GMAIL_REFRESH_TOKEN') || Deno.env.get('GOOGLE_REFRESH_TOKEN');
  const id = Deno.env.get('GOOGLE_OAUTH_CLIENT_ID'), secreto = Deno.env.get('GOOGLE_OAUTH_CLIENT_SECRET');
  if (!refresh || !id || !secreto) throw new Error('Falta configurar Gmail en el servidor (GMAIL_REFRESH_TOKEN, GOOGLE_OAUTH_CLIENT_ID y GOOGLE_OAUTH_CLIENT_SECRET).');
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: id, client_secret: secreto }) });
  const d = await res.json();
  if (!res.ok || !d.access_token) throw new Error('Google no aceptó la autorización de Gmail: ' + (d.error === 'invalid_grant' ? 'se venció o se revocó, hay que volver a autorizarla' : (d.error_description || d.error || res.status)));
  return d.access_token;
}
const b64 = (s: string) => { const b = new TextEncoder().encode(s); let t = ''; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(t); };
const b64url = (s: string) => b64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function mensajeMime(para: string[], cc: string[], asunto: string, html: string, texto: string): string {
  const borde = 'anafer_' + crypto.randomUUID().replace(/-/g, '');
  const lineas = (s: string) => (s.match(/.{1,76}/g) || []).join('\r\n');
  return [
    'To: ' + para.join(', '),
    ...(cc.length ? ['Cc: ' + cc.join(', ')] : []),
    'Subject: =?UTF-8?B?' + b64(asunto) + '?=',
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="' + borde + '"',
    '',
    '--' + borde, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', lineas(b64(texto)),
    '--' + borde, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', lineas(b64(html)),
    '--' + borde + '--', '',
  ].join('\r\n');
}
let tokenCache = '';
async function enviar(para: string[], cc: string[], m: { asunto: string; html: string; texto: string }) {
  if (!tokenCache) tokenCache = await tokenGmail();
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST', headers: { Authorization: 'Bearer ' + tokenCache, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: b64url(mensajeMime(para, cc, m.asunto, m.html, m.texto)) }),
  });
  if (!r.ok) {
    console.error('Gmail', r.status, await r.text());
    throw new Error(r.status === 403 ? 'Gmail no permitió enviar: la autorización no tiene el permiso gmail.send.' : 'Gmail respondió ' + r.status + '.');
  }
}

// ---------------- Servidor ----------------
const COLS_PAC = 'id,numero,anio,fecha,origen,clasificacion,proceso,hallazgo,responsable_legajo,plazo_respuesta,resp_completo_en,fecha_accion,estado,creado_por,anulado_en';
const mailDe = (e: Fila | null) => (e && EMAIL_OK.test(String(e.email || '').trim()) ? String(e.email).trim().toLowerCase() : '');
const sinRep = (l: string[]) => l.filter((x, i) => x && l.indexOf(x) === i);

async function atender(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  const url = Deno.env.get('SUPABASE_URL') ?? '', admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
  let body: Fila = {};
  try { body = await req.json(); } catch (_) { /* vacío */ }
  const hoy = hoyAR();
  // deno-lint-ignore no-explicit-any
  const registrar = (x: Fila) => admin.from('calidad_avisos').insert(x).then(() => {}, () => {}) as any;

  // --- Recordatorios programados ---
  const clave = req.headers.get('x-avisos-clave') || '';
  if (clave) {
    const { data: ok } = await admin.rpc('calidad_avisos_clave_ok', { p_clave: clave });
    if (ok !== true) return json({ error: 'Clave incorrecta.' }, 403);
    const { data: pacs, error } = await admin.from('calidad_pac').select(COLS_PAC).is('anulado_en', null).neq('estado', 'Cerrada');
    if (error) return json({ error: error.message }, 500);
    const { data: avisos } = await admin.from('calidad_avisos').select('pac_id,tipo,ok,creado').gte('creado', new Date(Date.now() - 8 * 864e5).toISOString());
    const lista = elegirRecordatorios(pacs || [], avisos || [], hoy);
    const legajos = [...new Set(lista.map((r) => r.pac.responsable_legajo))];
    const { data: emps } = legajos.length ? await admin.from('empleados').select('legajo,apellido,nombre,email').in('legajo', legajos) : { data: [] };
    let enviados = 0;
    for (const r of lista) {
      const emp = (emps || []).find((e: Fila) => Number(e.legajo) === Number(r.pac.responsable_legajo)) || null;
      const a = mailDe(emp), calidad = EMAIL_OK.test(String(r.pac.creado_por || '')) ? [String(r.pac.creado_por).toLowerCase()] : [];
      const para = a ? [a] : calidad, cc = a ? calidad.filter((x) => x !== a) : [];
      if (!para.length) { await registrar({ pac_id: r.pac.id, legajo: r.pac.responsable_legajo, tipo: r.tipo, para: [], ok: false, error: 'Sin email del responsable ni de quien cargó la acción.', por: 'programado' }); continue; }
      let err = '';
      try { await enviar(para, cc, armarMail(r.tipo, r.pac, emp, hoy, !a)); enviados++; } catch (e) { err = (e as Error).message; }
      await registrar({ pac_id: r.pac.id, legajo: r.pac.responsable_legajo, tipo: r.tipo, para: para.concat(cc), ok: !err, error: err, por: 'programado' });
      if (err && /autorización|configurar/i.test(err)) break;   // Gmail no anda: no tiene sentido seguir
    }
    return json({ ok: true, recordatorios: lista.length, enviados });
  }

  // --- Aviso al asignar (lo pide Gestión) ---
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u } = await admin.auth.getUser(token);
  if (!u?.user?.email) return json({ error: 'Tenés que entrar a Gestión.' }, 401);
  const usr = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') || req.headers.get('apikey') || '', { global: { headers: { Authorization: 'Bearer ' + token } } });
  const { data: puede } = await usr.rpc('puede_editar', { secciones: ['ncpac'] });
  if (puede !== true) return json({ error: 'Tu perfil no puede asignar acciones de mejora.' }, 403);
  if (body.accion !== 'asignado' || !body.pac_id) return json({ error: 'Pedido inválido.' }, 400);
  const { data: p } = await admin.from('calidad_pac').select(COLS_PAC).eq('id', String(body.pac_id)).maybeSingle();
  if (!p || !p.responsable_legajo) return json({ error: 'La acción de mejora no tiene responsable.' }, 400);
  const { data: emp } = await admin.from('empleados').select('legajo,apellido,nombre,email').eq('legajo', p.responsable_legajo).maybeSingle();
  const a = mailDe(emp || null);
  if (!a) {
    await registrar({ pac_id: p.id, legajo: p.responsable_legajo, tipo: 'asignado', para: [], ok: false, error: 'El responsable no tiene email cargado.', por: u.user.email });
    return json({ ok: false, sin_email: true, nombre: nombre(emp || null) });
  }
  const cc = sinRep([String(u.user.email).toLowerCase()]).filter((x) => x !== a);
  try {
    await enviar([a], cc, armarMail('asignado', p, emp, hoy));
  } catch (e) {
    await registrar({ pac_id: p.id, legajo: p.responsable_legajo, tipo: 'asignado', para: [a].concat(cc), ok: false, error: (e as Error).message, por: u.user.email });
    return json({ error: (e as Error).message }, 502);
  }
  await registrar({ pac_id: p.id, legajo: p.responsable_legajo, tipo: 'asignado', para: [a].concat(cc), ok: true, por: u.user.email });
  return json({ ok: true, para: a, nombre: nombre(emp) });
}
export { atender };
if (!Deno.env.get('AVISOS_SIN_SERVIDOR')) Deno.serve(atender);
