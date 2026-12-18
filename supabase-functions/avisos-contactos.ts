// =====================================================================
// Edge Function: avisos-contactos
// ---------------------------------------------------------------------
// Avisos por mail de Comercial › Atención al cliente a los sectores
// (comercial_sectores: Reparto, Servicio técnico, Calidad…):
//   * accion 'derivado' {contacto_id}: la pide Gestión al guardar un contacto
//     pendiente derivado a un sector. Le manda el caso al sector con un link
//     para responder sin entrar a Gestión (respuesta-contacto.html?t=…), con
//     copia a quien lo cargó.
//   * accion 'recordatorios': la base, de lunes a viernes 9:20
//     (base-de-datos/comercial-contactos-avisos.sql), con x-avisos-clave.
//     Contactos derivados que siguen pendientes o en curso hace 2 días o más;
//     como mucho un recordatorio cada 2 días por contacto.
//   Los reclamos de producto que pasaron a Calidad (reclamo_id) no se avisan:
//   Calidad los ve en Reclamos de PT, como los de las sucursales, y al
//   cerrarlos el contacto se resuelve solo (trigger en la base).
// Cada mail queda en comercial_contactos_avisos.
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
const TIPOS: Record<string, string> = { pedido: 'Pedido', reclamo: 'Reclamo', servicio: 'Servicio técnico', consulta: 'Consulta', alta: 'Alta', baja: 'Baja', otro: 'Contacto' };
const CANALES: Record<string, string> = { llamada: 'Llamada', whatsapp: 'WhatsApp', redes: 'Redes', email: 'Email', mostrador: 'Mostrador', otro: 'Otro' };
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}
// deno-lint-ignore no-explicit-any
type Fila = Record<string, any>;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-AR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const dias = (iso: string, ahora = Date.now()) => Math.floor((ahora - new Date(iso).getTime()) / 864e5);
const sinRep = (l: string[]) => l.map((x) => String(x || '').trim().toLowerCase()).filter((x, i, a) => EMAIL_OK.test(x) && a.indexOf(x) === i);

// ---------------- Qué recordar ----------------
// Derivados, sin resolver, de hace 2 días o más; sin recordatorio en los últimos 2 días.
export function elegirRecordatorios(contactos: Fila[], avisos: Fila[], ahora = Date.now()): Fila[] {
  return contactos.filter((c) => {
    if (c.anulado_en || c.estado === 'resuelto' || !c.derivado_a || c.reclamo_id) return false;   // los que pasaron a Calidad los sigue Calidad
    if (dias(c.fecha, ahora) < 2) return false;
    return !avisos.some((a) => a.contacto_id === c.id && a.ok && (ahora - new Date(a.creado).getTime()) < 2 * 864e5 - 3600e3);
  });
}

// ---------------- El mail ----------------
export function armarMail(tipoAviso: 'derivado' | 'recordatorio', c: Fila, ahora = Date.now()): { asunto: string; html: string; texto: string } {
  const tipo = TIPOS[c.tipo] || 'Contacto';
  const link = SITIO + '/respuesta-contacto.html?t=' + encodeURIComponent(c.resp_token || '');
  const d = dias(c.fecha, ahora);
  const asunto = (tipoAviso === 'recordatorio' ? 'Recordatorio: ' : '') + tipo + (c.motivo ? ' (' + c.motivo + ')' : '') + ' #' + c.numero + (c.cliente ? ' · ' + c.cliente : '');
  const titulo = tipoAviso === 'recordatorio'
    ? tipo + ' #' + c.numero + ' sigue ' + (c.estado === 'en_curso' ? 'en curso' : 'sin respuesta') + ' (hace ' + d + ' día' + (d === 1 ? '' : 's') + ')'
    : 'Te derivaron ' + (c.tipo === 'consulta' || c.tipo === 'baja' ? 'una ' : 'un ') + tipo.toLowerCase() + ' de un cliente';
  const color = c.tipo === 'reclamo' ? '#dc2626' : c.tipo === 'servicio' ? '#7c3aed' : '#0891b2';
  const filas: [string, string][] = ([
    ['Cliente', c.cliente], ['Teléfono', c.telefono], ['Dirección', c.direccion], ['Motivo', c.motivo],
    ['Cuándo', fechaHora(c.fecha) + ' · ' + (CANALES[c.canal] || c.canal)], ['Derivado a', c.derivado_a],
  ] as [string, string][]).filter((x) => x[1]);
  const notas = Array.isArray(c.notas) ? c.notas : [];
  const nAdj = Array.isArray(c.adjuntos) ? c.adjuntos.length : 0;
  const html = '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:0;background:#eef1f4;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;">' +
    '<table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr><td align="center" style="padding:16px 8px;">' +
    '<table width="600" cellpadding="0" cellspacing="0" role="presentation" style="max-width:600px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;">' +
    '<tr><td style="height:6px;line-height:6px;font-size:0;background-color:' + color + ';">&nbsp;</td></tr>' +
    '<tr><td style="padding:20px 20px 6px;"><div style="font-size:12px;color:#94a1ab;text-transform:uppercase;letter-spacing:.08em;font-weight:700;">Gestión Anafer · Comercial · Atención al cliente</div>' +
    '<div style="font-size:21px;font-weight:800;color:#1f2d38;margin-top:4px;">' + esc(titulo) + '</div></td></tr>' +
    '<tr><td style="padding:8px 20px;"><div style="border:1px solid #e3e8ed;border-left:4px solid ' + color + ';border-radius:10px;padding:12px 14px;">' +
    '<div style="font-size:12px;color:#94a1ab;font-weight:700;text-transform:uppercase;letter-spacing:.06em;">' + esc(tipo) + ' #' + esc(c.numero) + '</div>' +
    '<table cellpadding="0" cellspacing="0" role="presentation" style="margin-top:6px;font-size:13.5px;color:#1f2d38;">' +
    filas.map((f) => '<tr><td style="padding:2px 12px 2px 0;color:#5c6b78;white-space:nowrap;vertical-align:top;">' + esc(f[0]) + '</td><td style="padding:2px 0;"><b>' + esc(f[1]) + '</b></td></tr>').join('') + '</table>' +
    (c.detalle ? '<div style="font-size:13.5px;color:#1f2d38;margin-top:8px;white-space:pre-wrap;line-height:1.45;background:#f6f8fa;border-radius:8px;padding:8px 10px;">' + esc(String(c.detalle).slice(0, 1500)) + '</div>' : '') +
    (nAdj ? '<div style="font-size:13px;color:#1f2d38;margin-top:8px;">📎 Tiene <b>' + nAdj + ' foto' + (nAdj === 1 ? '' : 's') + ' o archivo' + (nAdj === 1 ? '' : 's') + '</b>: los ves con el botón de abajo.</div>' : '') +
    (notas.length ? '<div style="font-size:12.5px;color:#5c6b78;margin-top:8px;">' + notas.slice(-3).map((n: Fila) => '• ' + esc(fechaHora(n.en)) + ' ' + esc(n.por) + ': ' + esc(n.texto)).join('<br>') + '</div>' : '') +
    '</div></td></tr>' +
    '<tr><td style="padding:12px 20px 4px;"><a href="' + link + '" style="display:inline-block;background:' + color + ';color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 18px;border-radius:8px;">Responder: en curso o resuelto</a>' +
    '<div style="font-size:12px;color:#5c6b78;margin-top:8px;">Tocá el botón, poné tu nombre y contá qué se hizo. No hace falta entrar a Gestión: la oficina lo ve al instante.' +
    (tipoAviso === 'derivado' ? ' Si en 2 días no hay respuesta, llega un recordatorio.' : '') + '</div></td></tr>' +
    '<tr><td style="padding:14px 20px 20px;font-size:11.5px;color:#94a1ab;">Este mail lo manda solo el sistema de Gestión Anafer. No respondas este mail: usá el botón.</td></tr>' +
    '</table></td></tr></table></body></html>';
  const texto = titulo + '\n\n' + tipo + ' #' + c.numero + '\n' + filas.map((f) => f[0] + ': ' + f[1]).join('\n') + (c.detalle ? '\n\n' + c.detalle : '') +
    (nAdj ? '\n\nTiene ' + nAdj + ' foto(s) o archivo(s): los ves en el link.' : '') + '\n\nResponder (en curso o resuelto): ' + link + '\n';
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
const COLS = 'id,numero,fecha,canal,tipo,motivo,cliente,telefono,direccion,detalle,derivado_a,estado,notas,resp_token,reclamo_id,adjuntos,creado_por,anulado_en';

async function atender(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  const url = Deno.env.get('SUPABASE_URL') ?? '', admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
  let body: Fila = {};
  try { body = await req.json(); } catch (_) { /* vacío */ }
  // deno-lint-ignore no-explicit-any
  const registrar = (x: Fila) => admin.from('comercial_contactos_avisos').insert(x).then(() => {}, () => {}) as any;
  const { data: sectores } = await admin.from('comercial_sectores').select('nombre,emails,activo');
  const mailsDe = (nombre: string) => {
    const s = (sectores || []).find((x: Fila) => String(x.nombre).toLowerCase() === String(nombre || '').trim().toLowerCase() && x.activo !== false);
    return s ? sinRep(s.emails || []) : [];
  };

  // --- Recordatorios programados ---
  const clave = req.headers.get('x-avisos-clave') || '';
  if (clave) {
    const { data: ok } = await admin.rpc('contactos_avisos_clave_ok', { p_clave: clave });
    if (ok !== true) return json({ error: 'Clave incorrecta.' }, 403);
    const { data: abiertos, error } = await admin.from('comercial_contactos').select(COLS).is('anulado_en', null).neq('estado', 'resuelto').neq('derivado_a', '');
    if (error) return json({ error: error.message }, 500);
    const { data: avisos } = await admin.from('comercial_contactos_avisos').select('contacto_id,ok,creado').gte('creado', new Date(Date.now() - 3 * 864e5).toISOString());
    const lista = elegirRecordatorios(abiertos || [], avisos || []);
    let enviados = 0;
    for (const c of lista) {
      const para = mailsDe(c.derivado_a);
      if (!para.length) continue;   // sector sin email: no se puede avisar (se ve en Gestión)
      const cc = sinRep([c.creado_por]).filter((x) => !para.includes(x));
      let err = '';
      try { await enviar(para, cc, armarMail('recordatorio', c)); enviados++; } catch (e) { err = (e as Error).message; }
      await registrar({ contacto_id: c.id, sector: c.derivado_a, tipo: 'recordatorio', para: para.concat(cc), ok: !err, error: err, por: 'programado' });
      if (err && /autorización|configurar/i.test(err)) break;
    }
    return json({ ok: true, recordatorios: lista.length, enviados });
  }

  // --- Aviso al derivar (lo pide Gestión) ---
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u } = await admin.auth.getUser(token);
  if (!u?.user?.email) return json({ error: 'Tenés que entrar a Gestión.' }, 401);
  const usr = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') || req.headers.get('apikey') || '', { global: { headers: { Authorization: 'Bearer ' + token } } });
  const { data: puede } = await usr.rpc('puede_editar', { secciones: ['contactos'] });
  if (puede !== true) return json({ error: 'Tu perfil no puede cargar contactos.' }, 403);
  if (body.accion !== 'derivado' || !body.contacto_id) return json({ error: 'Pedido inválido.' }, 400);
  const { data: c } = await admin.from('comercial_contactos').select(COLS).eq('id', String(body.contacto_id)).maybeSingle();
  if (!c || c.anulado_en) return json({ error: 'No encontré el contacto.' }, 404);
  if (!c.derivado_a) return json({ ok: false, sin_sector: true });
  if (c.reclamo_id) return json({ ok: false, en_calidad: true });   // reclamo de producto: lo trabaja Calidad en su módulo
  const para = mailsDe(c.derivado_a);
  if (!para.length) {
    await registrar({ contacto_id: c.id, sector: c.derivado_a, tipo: 'derivado', para: [], ok: false, error: 'El sector no tiene email cargado.', por: u.user.email });
    return json({ ok: false, sin_email: true, sector: c.derivado_a });
  }
  const cc = sinRep([u.user.email]).filter((x) => !para.includes(x));
  try {
    await enviar(para, cc, armarMail('derivado', c));
  } catch (e) {
    await registrar({ contacto_id: c.id, sector: c.derivado_a, tipo: 'derivado', para: para.concat(cc), ok: false, error: (e as Error).message, por: u.user.email });
    return json({ error: (e as Error).message }, 502);
  }
  await registrar({ contacto_id: c.id, sector: c.derivado_a, tipo: 'derivado', para: para.concat(cc), ok: true, por: u.user.email });
  return json({ ok: true, para, sector: c.derivado_a });
}
export { atender };
if (!Deno.env.get('AVISOS_SIN_SERVIDOR')) Deno.serve(atender);
