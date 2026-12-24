// =====================================================================
// Edge Function: resumen-semanal
// ---------------------------------------------------------------------
// Manda por mail (Gmail de la empresa) un resumen con los indicadores más
// importantes de cada módulo: Logística, Administración, Calidad (con el
// muestreo diario), Comercial y RR.HH., con las mismas cuentas y lecturas de
// Sifoncito que el módulo Dashboards (gestion/tableros.js).
//
// Quién la llama:
//   * La base, los viernes a las 9:00 (pg_cron + pg_net, ver
//     base-de-datos/resumen-semanal.sql), con el encabezado x-resumen-clave
//     (la clave vive en el Vault de Supabase y la verifica la base).
//   * Un administrador desde Gestión → ⚙ → Acceso → "Resumen semanal por mail":
//     "Ver cómo queda" (accion 'vista') y "Enviarme una prueba" (accion 'prueba').
//
// Publicarla con "Verify JWT" DESACTIVADO (la llamada de la base no trae un
// usuario): la función controla ella misma la clave o que sea un administrador.
//
// Secretos (Edge Functions → Secrets):
//   GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET  (los mismos de Drive)
//   GMAIL_REFRESH_TOKEN   autorización de la cuenta que envía, con el permiso
//                         https://www.googleapis.com/auth/gmail.send
//   (si no está, prueba con GOOGLE_REFRESH_TOKEN, por si se autorizó Drive y
//   Gmail juntos)
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los pone Supabase solo.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-resumen-clave',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const SITIO = 'https://anafergestion.netlify.app';
const TZ = 'America/Argentina/Buenos_Aires';
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

// ---------------- Fechas y números ----------------
type Lect = { tono: 'bien' | 'mal' | 'info'; peso: number; texto: string };
type Serie = { ym: string; v: number }[];
const MES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function hoyAR(d = new Date()): string { return d.toLocaleDateString('en-CA', { timeZone: TZ }); }
const n = (v: unknown) => Number(v) || 0;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const fmtN = (v: number) => Math.round(v).toLocaleString('es-AR');
const fmtPct = (v: number, dec = 0) => (v * 100).toFixed(dec).replace('.', ',') + '%';
function fmtPlata(v: number): string {
  const a = Math.abs(v), s = v < 0 ? '−' : '';
  if (a >= 1e9) return s + '$' + (a / 1e9).toFixed(1).replace('.', ',') + ' mil M';
  if (a >= 1e6) return s + '$' + (a / 1e6).toFixed(1).replace('.', ',') + ' M';
  if (a >= 1e3) return s + '$' + Math.round(a / 1e3).toLocaleString('es-AR') + ' mil';
  return s + '$' + Math.round(a).toLocaleString('es-AR');
}
const ymLargo = (k: string) => MES_LARGO[Number(k.slice(5, 7)) - 1] + ' ' + k.slice(0, 4);
function sumarDias(f: string, d: number): string { const x = new Date(f + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); }
function difDias(a: string, b: string): number { return Math.round((new Date(b.slice(0, 10) + 'T12:00:00Z').getTime() - new Date(a.slice(0, 10) + 'T12:00:00Z').getTime()) / 86400000); }
function mesesHasta(ultimoYm: string, cuantos: number): string[] {
  const y = Number(ultimoYm.slice(0, 4)), m = Number(ultimoYm.slice(5, 7)) - 1, out: string[] = [];
  for (let i = cuantos - 1; i >= 0; i--) { const d = new Date(Date.UTC(y, m - i, 1)); out.push(d.toISOString().slice(0, 7)); }
  return out;
}
function serie<T>(items: T[], fechaFn: (x: T) => string, valFn: ((x: T) => number) | null, hastaYm: string, cuantos = 24): Serie {
  const meses = mesesHasta(hastaYm, cuantos), idx: Record<string, number> = {};
  meses.forEach((k, i) => { idx[k] = i; });
  const v = meses.map(() => 0);
  items.forEach((x) => { const k = String(fechaFn(x) || '').slice(0, 7); if (idx[k] != null) v[idx[k]] += valFn ? n(valFn(x)) : 1; });
  return meses.map((k, i) => ({ ym: k, v: v[i] }));
}
const promedio = (xs: number[]) => { const v = xs.filter((x) => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
function agrupar<T>(list: T[], keyFn: (x: T) => string | null | undefined, valFn?: (x: T) => number) {
  const o: Record<string, number> = {};
  list.forEach((x) => { const k = keyFn(x); if (k == null || k === '') return; o[k] = (o[k] || 0) + (valFn ? n(valFn(x)) : 1); });
  return Object.keys(o).map((k) => ({ label: k, v: o[k] })).sort((a, b) => b.v - a.v);
}

// Lecturas de una serie mensual (misma regla que leerSerie de tableros.js; el
// último mes de la serie es el mes en curso, salvo mesEnCurso:false)
function leerSerie(cfg: { nombre: string; serie: Serie; subirEsBueno: boolean | null; fmt?: (v: number) => string; mesEnCurso?: boolean; hoy: string }): Lect[] {
  const s = cfg.serie, fmt = cfg.fmt || fmtN, out: Lect[] = [], nombre = cfg.nombre;
  const iAct = cfg.mesEnCurso !== false ? s.length - 2 : s.length - 1;
  if (iAct < 1) return out;
  const act = s[iAct].v, mesTxt = ymLargo(s[iAct].ym);
  const prev6 = s.slice(Math.max(0, iAct - 6), iAct).map((x) => x.v), base = promedio(prev6);
  const tono = (subio: boolean): Lect['tono'] => cfg.subirEsBueno == null ? 'info' : (subio === cfg.subirEsBueno ? 'bien' : 'mal');
  if (base > 0) {
    const d = act / base - 1;
    if (Math.abs(d) >= 0.12) out.push({ tono: tono(d > 0), peso: Math.min(Math.abs(d), 2),
      texto: nombre + ' de ' + mesTxt + ': <b>' + fmt(act) + '</b>, un <b>' + fmtPct(Math.abs(d)) + (d > 0 ? ' más' : ' menos') + '</b> que el promedio de los 6 meses anteriores (' + fmt(base) + ').' });
    else out.push({ tono: 'info', peso: 0.05, texto: nombre + ' de ' + mesTxt + ': <b>' + fmt(act) + '</b>, en línea con su promedio (' + fmt(base) + ').' });
  }
  const iYoy = iAct - 12;
  if (iYoy >= 0 && s[iYoy].v > 0) {
    const d2 = act / s[iYoy].v - 1;
    if (Math.abs(d2) >= 0.15) out.push({ tono: tono(d2 > 0), peso: Math.min(Math.abs(d2), 2) * 0.8,
      texto: 'Contra ' + ymLargo(s[iYoy].ym) + ', ' + nombre.toLowerCase() + ' ' + (d2 > 0 ? 'subió' : 'bajó') + ' un <b>' + fmtPct(Math.abs(d2)) + '</b> (' + fmt(s[iYoy].v) + ' → ' + fmt(act) + ').' });
  }
  if (iAct >= 3) {
    const a = s[iAct - 3].v, b = s[iAct - 2].v, c = s[iAct - 1].v, e = act;
    if (a > 0 && b > a && c > b && e > c) out.push({ tono: tono(true), peso: 0.6, texto: nombre + ' viene <b>subiendo hace 3 meses seguidos</b> (' + [a, b, c, e].map(fmt).join(' → ') + ').' });
    if (e > 0 && b < a && c < b && e < c) out.push({ tono: tono(false), peso: 0.6, texto: nombre + ' viene <b>bajando hace 3 meses seguidos</b> (' + [a, b, c, e].map(fmt).join(' → ') + ').' });
  }
  return out;
}
function ordenar(ls: Lect[]): Lect[] { const pr = { mal: 0, bien: 1, info: 2 }; return ls.slice().sort((a, b) => (pr[a.tono] - pr[b.tono]) || (b.peso - a.peso)); }
const variacion = (act: number, base: number, subirEsBueno: boolean | null) => {
  if (!base) return { txt: 'sin historia para comparar', tono: 'info' as const };
  const d = act / base - 1, bien = subirEsBueno == null ? null : ((d >= 0) === subirEsBueno);
  return { txt: (d >= 0 ? '▲ ' : '▼ ') + fmtPct(Math.abs(d)) + ' vs promedio 6 meses', tono: (bien == null ? 'info' : bien ? 'bien' : 'mal') as Lect['tono'] };
};

// ---------------- Datos ----------------
type Fila = Record<string, any>;
export type Datos = Record<string, Fila[] | null>; // null = no se pudo leer (tabla que no existe)
export type Tarjeta = { label: string; valor: string; sub?: string; tono?: Lect['tono'] };
export type Modulo = { id: string; titulo: string; icono: string; color: string; tarjetas: Tarjeta[]; lecturas: Lect[]; error?: string };
const anulado = (x: Fila) => !!x.anulado_en || x.estado === 'anulada';

// Muestreo diario (RO-0206): referencias por defecto de muestreo-parametros.js
// (tipo, mín, máx). Mantener igual que gestion/muestreo-parametros.js; los
// cambios hechos en ⚙ → Calidad llegan por calidad_listas 'muestreo_parametros'.
const MU_PARAMS: Record<string, { t: 'num' | 'check'; min?: number; max?: number; label: string; ref: string; sem?: boolean }> = {
  red_conductividad: { t: 'num', label: 'Conductividad del agua de red', ref: 'sin referencia', sem: true },
  red_cloro: { t: 'check', label: 'Cl₂ del agua de red', ref: '< 5 ppm', sem: true },
  tanque_cloro: { t: 'check', label: 'Cl₂ del tanque', ref: '< 5 ppm' },
  filtro_estado: { t: 'check', label: 'Filtro de carbón', ref: 'sin fugas' },
  tratada_conductividad: { t: 'num', max: 45, label: 'Conductividad del agua tratada', ref: '< 45 µS/cm' },
  tratada_sodio: { t: 'num', min: 4, max: 9, label: 'Na del agua tratada', ref: '9 mg/L (+0 / −5)' },
  lavado_temp: { t: 'num', min: 65, label: 'Temperatura del agua de lavado', ref: '> 65 ºC' },
  enjuague1_gotas: { t: 'num', min: 8, label: 'Producto 1º enjuague', ref: '> 8 gotas' },
  enjuague2_cloro: { t: 'check', label: 'Cloro 2º enjuague', ref: '> 5 ppm' },
  enjuague3_peracetico: { t: 'check', label: 'Peracético 3º enjuague', ref: '0,5 % – 1 %' },
  tapas_desc_peracetico: { t: 'check', label: 'Peracético tapas descartables', ref: '0,5 % – 1 %' },
  tapas_ret_peracetico: { t: 'check', label: 'Peracético tapas retornables', ref: '0,5 % – 1 %' },
  clo2_dioxon: { t: 'num', min: 0.10, max: 0.30, label: 'ClO₂ (Dioxon)', ref: '0,10 – 0,30 ppm' },
  clo2_fotometro: { t: 'num', min: 0.10, max: 0.30, label: 'ClO₂ (fotómetro)', ref: '0,10 – 0,30 ppm' },
  picos_sin_rebalse: { t: 'check', label: 'Picos sin rebalse', ref: 'OK' },
  lavadora_cloro: { t: 'check', label: 'Cloro en lavadora', ref: '≥ 20 ppm' },
  ret_presion: { t: 'check', label: 'Presión sifones retornables', ref: '> 5 bar' },
  desc_presion: { t: 'check', label: 'Presión sifones descartables', ref: '> 5 bar' },
  dispenser_peracetico: { t: 'num', min: 0.5, max: 1, label: 'Peracético del dispenser F/C', ref: '0,5 % – 1 %', sem: true },
};
function muCatalogo(ajustes: Fila[] | null) {
  const cat: Record<string, { t: 'num' | 'check'; min?: number | null; max?: number | null; label: string; ref: string; sem?: boolean; activo: boolean }> = {};
  for (const k of Object.keys(MU_PARAMS)) cat[k] = { ...MU_PARAMS[k], activo: true };
  const aj = ajustes && ajustes[0] && Array.isArray(ajustes[0].valores) ? ajustes[0].valores : [];
  for (const a of aj) {
    const p = a && cat[a.clave]; if (!p) continue;
    if ('min' in a) p.min = a.min == null || a.min === '' ? null : Number(a.min);
    if ('max' in a) p.max = a.max == null || a.max === '' ? null : Number(a.max);
    if (a.ref) p.ref = String(a.ref);
    if (a.activo === false) p.activo = false;
  }
  return cat;
}
function muEvaluar(p: { t: string; min?: number | null; max?: number | null }, v: unknown): 'sd' | 'ok' | 'fuera' {
  if (v == null || v === '') return 'sd';
  if (v === 'ok') return 'ok';
  if (v === 'no') return 'fuera';
  const x = Number(v); if (isNaN(x)) return 'sd';
  if (p.t === 'check') return 'ok';
  if (p.min != null && x < p.min) return 'fuera';
  if (p.max != null && x > p.max) return 'fuera';
  return 'ok';
}

// Atención al cliente: llamadas del sistema y productos de Dispenser FC
// (mismos códigos que gestion/comercial-atencion.js).
const LLAMADAS_AT = ['ll_dp', 'll_rs', 'll_bp', 'll_npr', 'll_pp_llamada', 'll_pp_redes', 'll_pp_email', 'll_pp_wpp'];
// Un contacto del registro en los códigos del sistema (igual que gestion/comercial-atencion.js):
// NPR no pasó repartidor · BP bidón pinchado · DP disconformidad producto (pasó a Calidad) · RS reclamo servicio · PP pedidos por canal
const CANAL_PP: Record<string, string> = { llamada: 'll_pp_llamada', redes: 'll_pp_redes', email: 'll_pp_email', whatsapp: 'll_pp_wpp' };
export function codigoLlamada(c: Fila): string {
  if (c.tipo === 'reclamo') {
    const m = String(c.motivo || '').toLowerCase();
    if (/no pas[oó] (el )?repartidor/.test(m)) return 'll_npr';
    if (/pinchad/.test(m)) return 'll_bp';
    return c.reclamo_id ? 'll_dp' : 'll_rs';
  }
  return c.tipo === 'pedido' ? (CANAL_PP[c.canal] || '') : '';
}
const DFC_NOMBRES: Record<string, string> = { 'VENTA MAQUINA FRIO CALOR': '32', 'VDFC': '32', 'CANILLAS DE DISPENSER': '36', 'CDISP': '36', 'CAN': '36', 'REPUESTOS MAQ F C': '63', 'REPMFC': '63', 'SERVICIO TECNICO SANEO DE DISPENSER': '37' };
export function codigoDFC(clave: unknown, producto: unknown): string {
  const c = String(clave ?? '').trim().replace(/^0+(?=\d)/, '');
  if (['32', '36', '63', '37'].includes(c)) return c;
  const k = String(producto ?? '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
  if (DFC_NOMBRES[k]) return DFC_NOMBRES[k];
  const m = k.match(/^(\d+)\b/);
  return m && ['32', '36', '63', '37'].includes(m[1]) ? m[1] : '';
}

export function calcular(D: Datos, hoy: string): Modulo[] {
  const ymAct = hoy.slice(0, 7);
  const mods: Modulo[] = [];
  const seguro = (id: string, titulo: string, icono: string, color: string, f: () => Omit<Modulo, 'id' | 'titulo' | 'icono' | 'color'>) => {
    try { mods.push({ id, titulo, icono, color, ...f() }); }
    catch (e) { mods.push({ id, titulo, icono, color, tarjetas: [], lecturas: [], error: (e as Error).message }); }
  };
  const hace = (d: number) => sumarDias(hoy, -d);

  // ---------- Logística ----------
  seguro('logistica', 'Logística', '🚛', '#223c7e', () => {
    if (!D.trips) throw new Error('No se pudieron leer los viajes.');
    const trips = D.trips.filter((t) => t.date && t.truck), real = trips.filter((t) => t.date <= hoy);
    const visits = (D.visits || []).filter((v) => v.date && v.date <= hoy);
    const sv = serie(real, (t) => t.date, null, ymAct), se = serie(visits, (v) => v.date, null, ymAct), iAct = sv.length - 2;
    const camiones = (D.trucks || []).filter((t) => t.active !== false && t.scope !== 'gastos');
    const usados: Record<string, boolean> = {}; real.filter((t) => t.date >= hace(30)).forEach((t) => { usados[t.truck] = true; });
    const quietos = camiones.filter((t) => !usados[t.id]).map((t) => t.label || 'Camión ' + t.id);
    const semana = real.filter((t) => t.date > hace(7)).length, semEnv = visits.filter((v) => v.date > hace(7)).length;
    const futuros = trips.filter((t) => t.date > hoy).length;
    const v = variacion(sv[iAct].v, promedio(sv.slice(iAct - 6, iAct).map((x) => x.v)), null);
    return {
      tarjetas: [
        { label: 'Viajes de ' + ymLargo(sv[iAct].ym), valor: fmtN(sv[iAct].v), sub: v.txt, tono: v.tono },
        { label: 'Viajes de los últimos 7 días', valor: fmtN(semana), sub: fmtN(semEnv) + ' envíos a sucursales' },
        { label: 'Camiones sin viajes (30 días)', valor: String(quietos.length), sub: 'de ' + camiones.length + ' activos', tono: quietos.length ? 'mal' : 'bien' },
        { label: 'Viajes planificados a futuro', valor: fmtN(futuros), tono: futuros ? 'bien' : 'mal' },
      ],
      lecturas: [
        ...leerSerie({ nombre: 'Viajes de FlotaPesada', serie: sv, subirEsBueno: null, hoy }),
        ...leerSerie({ nombre: 'Envíos a sucursales', serie: se, subirEsBueno: null, hoy }).slice(0, 2),
        ...(quietos.length ? [{ tono: 'mal' as const, peso: 0.8, texto: 'Sin viajes en los últimos 30 días: <b>' + esc(quietos.slice(0, 5).join(', ')) + (quietos.length > 5 ? ' y ' + (quietos.length - 5) + ' más' : '') + '</b>.' }] : []),
        ...(futuros ? [] : [{ tono: 'info' as const, peso: 0.3, texto: 'No hay viajes cargados a futuro: conviene planificar.' }]),
      ],
    };
  });

  // ---------- Administración ----------
  seguro('administracion', 'Administración', '🧾', '#16a34a', () => {
    if (!D.facturas) throw new Error('No se pudieron leer las facturas.');
    const facts = D.facturas.filter((f) => !anulado(f) && f.fecha);
    const ops = (D.ordenes_pago || []).filter((p) => !anulado(p));
    const montoDe: Record<string, number> = {}; facts.forEach((f) => { montoDe[f.id] = n(f.monto); });
    const pagado: Record<string, number> = {};
    ops.filter((p) => p.estado === 'pagada' && p.tipo !== 'anticipo').forEach((p) => {
      const apl = Array.isArray(p.aplicaciones) && p.aplicaciones.length ? p.aplicaciones : (Array.isArray(p.factura_ids) ? p.factura_ids : []).map((id: string) => ({ factura_id: id, importe: montoDe[id] || 0 }));
      apl.forEach((a: Fila) => { pagado[a.factura_id] = (pagado[a.factura_id] || 0) + n(a.importe); });
    });
    const saldo = (f: Fila) => n(f.monto) - (pagado[f.id] || 0);
    const sg = serie(facts, (f) => f.fecha, (f) => f.monto, ymAct), iAct = sg.length - 2;
    const pend = facts.filter((f) => f.estado === 'pendiente' || f.estado === 'parcial');
    const pendTot = pend.reduce((t, f) => t + saldo(f), 0);
    const viejas = pend.filter((f) => difDias(f.fecha, hoy) > 60);
    const cuentas = (D.cuentas || []).filter((c) => c.tipo !== 'cartera');
    const movs = (D.movimientos || []).filter((m) => !anulado(m));
    const saldoCta = (c: Fila, hasta: string) => n(c.saldo_inicial) + movs.filter((m) => m.cuenta_id === c.id && (m.fecha || '') <= hasta).reduce((s, m) => s + (m.tipo === 'ingreso' ? 1 : -1) * n(m.monto), 0);
    const saldoHoy = cuentas.reduce((t, c) => t + saldoCta(c, hoy), 0), saldoProy = cuentas.reduce((t, c) => t + saldoCta(c, '9999-12-31'), 0);
    const pagadoSemana = ops.filter((p) => p.estado === 'pagada' && p.fecha && p.fecha > hace(7)).reduce((t, p) => t + n(p.monto), 0);
    const v = variacion(sg[iAct].v, promedio(sg.slice(iAct - 6, iAct).map((x) => x.v)), false);
    return {
      tarjetas: [
        { label: 'Gasto de ' + ymLargo(sg[iAct].ym), valor: fmtPlata(sg[iAct].v), sub: v.txt, tono: v.tono },
        { label: 'Facturas pendientes', valor: fmtPlata(pendTot), sub: pend.length + ' facturas' + (viejas.length ? ' · ' + viejas.length + ' de más de 60 días' : ''), tono: viejas.length ? 'mal' : 'info' },
        { label: 'Saldo de cajas y bancos', valor: cuentas.length ? fmtPlata(saldoHoy) : '—', sub: cuentas.length ? 'proyectado: ' + fmtPlata(saldoProy) : 'sin cuentas cargadas', tono: cuentas.length && saldoProy < 0 ? 'mal' : 'info' },
        { label: 'Pagado en los últimos 7 días', valor: fmtPlata(pagadoSemana) },
      ],
      lecturas: [
        ...leerSerie({ nombre: 'El gasto (facturas de proveedores)', serie: sg, subirEsBueno: false, fmt: fmtPlata, hoy }),
        ...(viejas.length ? [{ tono: 'mal' as const, peso: 0.9, texto: 'Hay <b>' + viejas.length + ' factura' + (viejas.length > 1 ? 's' : '') + ' pendiente' + (viejas.length > 1 ? 's' : '') + ' de más de 60 días</b> (' + fmtPlata(viejas.reduce((t, f) => t + saldo(f), 0)) + ').' }] : []),
        ...(cuentas.length && saldoProy < 0 ? [{ tono: 'mal' as const, peso: 1.2, texto: 'El <b>saldo proyectado</b> de cajas y bancos da negativo (' + fmtPlata(saldoProy) + ') cuando se debiten los cheques emitidos.' }] : []),
      ],
    };
  });

  // ---------- Calidad ----------
  seguro('calidad', 'Calidad', '🔬', '#7c3aed', () => {
    if (!D.calidad_reclamos) throw new Error('No se pudieron leer los reclamos.');
    const rec = D.calidad_reclamos.filter((r) => !anulado(r) && r.fecha), pac = (D.calidad_pac || []).filter((p) => !anulado(p));
    const just = rec.filter((r) => r.estado === 'Cerrado justificado');
    const sr = serie(rec, (r) => r.fecha, null, ymAct), iAct = sr.length - 2;
    const r90 = rec.filter((r) => r.fecha >= hace(90)), cerr90 = r90.filter((r) => r.estado !== 'Abierto');
    const pj = cerr90.length ? r90.filter((r) => r.estado === 'Cerrado justificado').length / cerr90.length : null;
    const abiertas = pac.filter((p) => p.estado !== 'Cerrada');
    const vencidas = abiertas.filter((p) => (p.fecha_accion && p.fecha_accion < hoy) || (p.fecha_correccion && p.fecha_correccion < hoy && !p.accion));
    const recAbiertos = rec.filter((r) => r.estado === 'Abierto' && difDias(r.fecha, hoy) > 7);
    const semana = rec.filter((r) => r.fecha > hace(7)).length;
    const v = variacion(sr[iAct].v, promedio(sr.slice(iAct - 6, iAct).map((x) => x.v)), false);
    const tarjetas: Tarjeta[] = [
      { label: 'Reclamos de ' + ymLargo(sr[iAct].ym), valor: fmtN(sr[iAct].v), sub: v.txt + ' · ' + semana + ' en los últimos 7 días', tono: v.tono },
      { label: 'Justificados (90 días)', valor: pj != null ? fmtPct(pj) : '—', sub: 'de los reclamos ya controlados' },
      { label: 'Acciones de mejora vencidas', valor: String(vencidas.length), sub: abiertas.length + (abiertas.length === 1 ? ' abierta' : ' abiertas'), tono: vencidas.length ? 'mal' : 'bien' },
    ];
    const lecturas: Lect[] = [
      ...leerSerie({ nombre: 'Los reclamos de producto', serie: sr, subirEsBueno: false, hoy }),
      ...(vencidas.length ? [{ tono: 'mal' as const, peso: 1 + vencidas.length * 0.1, texto: vencidas.length === 1 ? '<b>1 acción de mejora</b> tiene la acción vencida y sigue sin cerrar.' : '<b>' + vencidas.length + ' acciones de mejora</b> tienen la acción vencida y siguen sin cerrar.' }] : []),
      ...(recAbiertos.length ? [{ tono: 'mal' as const, peso: 0.6, texto: recAbiertos.length === 1 ? '<b>1 reclamo</b> sigue abierto hace más de una semana.' : '<b>' + recAbiertos.length + ' reclamos</b> siguen abiertos hace más de una semana.' }] : []),
    ];
    // Muestreo diario (RO-0206)
    const mu = (D.calidad_muestreo || []).filter((m) => !anulado(m) && m.fecha);
    if (mu.length) {
      const cat = muCatalogo(D.calidad_listas_muestreo), activos = Object.keys(cat).filter((k) => cat[k].activo);
      const vals = (m: Fila) => (m.valores && typeof m.valores === 'object' ? m.valores : {}) as Record<string, unknown>;
      const conDesvio = (m: Fila) => activos.some((k) => muEvaluar(cat[k], vals(m)[k]) === 'fuera');
      const meses = mesesHasta(ymAct, 8), ymUlt = meses[6];
      const delMes = (ym: string) => mu.filter((m) => String(m.fecha).slice(0, 7) === ym);
      const ultL = delMes(ymUlt), pct = ultL.length ? ultL.filter(conDesvio).length / ultL.length : null;
      const prevs = meses.slice(0, 6).map(delMes).filter((l) => l.length);
      const pctPrev = prevs.length ? prevs.reduce((t, l) => t + l.filter(conDesvio).length / l.length, 0) / prevs.length : null;
      const ultimo = mu.reduce((a, m) => (!a || m.fecha > a ? m.fecha : a), ''), dias = difDias(ultimo, hoy);
      const semanaMu = mu.filter((m) => m.fecha > hace(7));
      tarjetas.push({ label: 'Muestreos con desvío (' + ymLargo(ymUlt) + ')', valor: pct != null ? fmtPct(pct) : '—',
        sub: (pctPrev != null ? 'promedio 6 meses: ' + fmtPct(pctPrev) : 'sin meses para comparar') + ' · ' + semanaMu.length + ' muestreos esta semana',
        tono: pct == null ? 'info' : pct === 0 ? 'bien' : pctPrev != null && pct > pctPrev + 0.05 ? 'mal' : 'info' });
      activos.map((k) => {
        let med = 0, fu = 0;
        ultL.forEach((m) => { const e = muEvaluar(cat[k], vals(m)[k]); if (e !== 'sd') { med++; if (e === 'fuera') fu++; } });
        return { k, med, fu };
      }).filter((x) => x.med >= 5 && x.fu / x.med >= 0.3).sort((a, b) => b.fu / b.med - a.fu / a.med).slice(0, 2).forEach((x) => {
        lecturas.push({ tono: 'mal', peso: 0.5 + x.fu / x.med, texto: 'En el muestreo diario, <b>' + esc(cat[x.k].label) + '</b> estuvo fuera de referencia en el <b>' + fmtPct(x.fu / x.med) + '</b> de las mediciones de ' + ymLargo(ymUlt) + ' (ref. ' + esc(cat[x.k].ref) + ').' });
      });
      if (dias > 3) lecturas.push({ tono: 'mal', peso: 1 + Math.min(dias, 30) / 30, texto: 'El <b>muestreo diario</b> no se carga hace <b>' + dias + ' días</b> (el último es del ' + ultimo.slice(8, 10) + '/' + ultimo.slice(5, 7) + ').' });
      if (pct != null && pctPrev != null && Math.abs(pct - pctPrev) >= 0.15) lecturas.push({ tono: pct > pctPrev ? 'mal' : 'bien', peso: Math.abs(pct - pctPrev) * 2, texto: 'En ' + ymLargo(ymUlt) + ', el <b>' + fmtPct(pct) + '</b> de los muestreos tuvo algún valor fuera de referencia (antes, en promedio, ' + fmtPct(pctPrev) + ').' });
      const atras = activos.filter((k) => cat[k].sem).filter((k) => { const u = mu.filter((m) => muEvaluar(cat[k], vals(m)[k]) !== 'sd').reduce((a, m) => (!a || m.fecha > a ? m.fecha : a), ''); return !u || difDias(u, hoy) > 8; });
      if (atras.length) lecturas.push({ tono: 'mal', peso: 0.4, texto: 'Controles semanales del muestreo sin medir hace más de 8 días: <b>' + atras.map((k) => esc(cat[k].label)).join(', ') + '</b>.' });
    }
    return { tarjetas, lecturas };
  });

  // ---------- Comercial ----------
  seguro('comercial', 'Comercial', '📊', '#2ba9e0', () => {
    const cia = (D.comercial_mensual || []).filter((r) => r.unidad === 'Compañía');
    if (!cia.length) throw new Error('Todavía no hay datos comerciales cargados.');
    const conReal = cia.filter((r) => n(r.real_monto) > 0).map((r) => r.anio * 100 + r.mes);
    const ultimo = Math.max(...(conReal.length ? conReal : [0])), uAnio = Math.floor(ultimo / 100), uMes = ultimo % 100;
    const hastaYm = uAnio + '-' + String(uMes).padStart(2, '0');
    const meses = mesesHasta(hastaYm, 24), idx: Record<string, number> = {};
    meses.forEach((k, i) => { idx[k] = i; });
    const real = meses.map((k) => ({ ym: k, v: 0 })), presu = meses.map((k) => ({ ym: k, v: 0 }));
    cia.forEach((r) => { const k = r.anio + '-' + String(r.mes).padStart(2, '0'); if (idx[k] != null) { real[idx[k]].v = n(r.real_monto); presu[idx[k]].v = n(r.presu_monto); } });
    const anio = cia.filter((r) => r.anio === uAnio && r.mes <= uMes);
    const realAc = anio.reduce((t, r) => t + n(r.real_monto), 0), presuAc = anio.reduce((t, r) => t + n(r.presu_monto), 0);
    const prevAc = cia.filter((r) => r.anio === uAnio - 1 && r.mes <= uMes).reduce((t, r) => t + n(r.real_monto), 0);
    const cumpl = presuAc ? realAc / presuAc : null, crec = prevAc ? realAc / prevAc - 1 : null;
    const ultR = real[real.length - 1].v, ultP = presu[presu.length - 1].v;
    return {
      tarjetas: [
        { label: 'Cumplimiento ' + uAnio + ' (a ' + MES_LARGO[uMes - 1] + ')', valor: cumpl != null ? fmtPct(cumpl, 1) : '—', sub: fmtPlata(realAc) + ' de ' + fmtPlata(presuAc), tono: cumpl == null ? 'info' : cumpl >= 1 ? 'bien' : cumpl >= 0.95 ? 'info' : 'mal' },
        { label: 'Crecimiento vs ' + (uAnio - 1), valor: crec != null ? (crec >= 0 ? '+' : '−') + fmtPct(Math.abs(crec), 1) : '—', sub: 'en pesos, sin descontar inflación', tono: crec == null ? 'info' : crec >= 0 ? 'bien' : 'mal' },
        { label: 'Objetivo de ' + MES_LARGO[uMes - 1], valor: ultP ? fmtPct(ultR / ultP) : '—', sub: fmtPlata(ultR) + ' facturado', tono: ultP ? (ultR >= ultP ? 'bien' : 'mal') : 'info' },
      ],
      lecturas: [
        ...(cumpl != null ? [{ tono: (cumpl >= 1 ? 'bien' : cumpl >= 0.95 ? 'info' : 'mal') as Lect['tono'], peso: Math.abs(1 - cumpl) * 3 + 0.5, texto: 'En ' + uAnio + ' (enero a ' + MES_LARGO[uMes - 1] + ') se facturó <b>' + fmtPlata(realAc) + '</b>: el <b>' + fmtPct(cumpl, 1) + '</b> del presupuesto.' }] : []),
        ...(ultP ? [{ tono: (ultR >= ultP ? 'bien' : 'mal') as Lect['tono'], peso: Math.abs(ultR / ultP - 1) * 2, texto: 'En ' + MES_LARGO[uMes - 1] + ' se llegó al <b>' + fmtPct(ultR / ultP) + '</b> del objetivo del mes.' }] : []),
        ...leerSerie({ nombre: 'La facturación', serie: real, subirEsBueno: true, fmt: fmtPlata, mesEnCurso: false, hoy }).filter((x) => !/promedio/.test(x.texto) || x.tono !== 'info'),
      ],
    };
  });

  // ---------- Atención al cliente (Comercial) ----------
  // Dispenser FC sale de la facturación (productos 32, 36/63 y 37); si el mes
  // no tiene facturación, de lo importado de la planilla. Las llamadas se
  // cargan a mano (comercial_atencion_mes). Si no hay nada, no se muestra.
  (() => {
    const at = D.comercial_atencion_mes || [], prods = D.comercial_producto_mensual || [];
    const dfc: Record<string, { venta: number; total: number }> = {};
    prods.forEach((r) => {
      const c = codigoDFC(r.producto_clave, r.producto); if (!c) return;
      const k = r.anio + '-' + String(r.mes).padStart(2, '0');
      const e = dfc[k] || (dfc[k] = { venta: 0, total: 0 });
      if (c === '32') e.venta += n(r.real_qty);
      e.total += n(r.real_monto);
    });
    const conFact = new Set((D.comercial_mensual || []).filter((r) => r.unidad === 'Compañía' && n(r.real_monto) > 0).map((r) => r.anio + '-' + String(r.mes).padStart(2, '0')));
    at.forEach((f) => {
      const k = String(f.periodo).slice(0, 7);
      if (!conFact.has(k) && !dfc[k] && (f.dfc_venta != null || f.dfc_total != null)) dfc[k] = { venta: n(f.dfc_venta), total: n(f.dfc_total) };
    });
    const llam = (f: Fila) => LLAMADAS_AT.reduce((t, c) => t + n(f[c]), 0);
    const ctos = (D.comercial_contactos || []).filter((c) => !c.anulado_en);
    const fAR = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
    // Llamadas del sistema por mes: del registro de contactos si ese mes tiene; si no, la carga manual
    const llPorMes: Record<string, Fila> = {};
    at.filter((f) => LLAMADAS_AT.some((c) => f[c] != null)).forEach((f) => { llPorMes[String(f.periodo).slice(0, 7)] = f; });
    const delRegistro: Record<string, Fila> = {};
    ctos.forEach((c) => {
      const k = fAR(c.fecha).slice(0, 7);
      const e = delRegistro[k] || (delRegistro[k] = Object.fromEntries(LLAMADAS_AT.map((x) => [x, 0])));
      const cod = codigoLlamada(c); if (cod) e[cod]++;
    });
    Object.assign(llPorMes, delRegistro);
    const ymDfc = Object.keys(dfc).filter((k) => k < ymAct).sort().pop();
    const ymLl = Object.keys(llPorMes).filter((k) => k < ymAct).sort().pop();
    // Registro de contactos: últimos 7 días (hasta ayer) y pendientes
    const haceDias = (n0: number) => { const x = new Date(hoy + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - n0); return x.toISOString().slice(0, 10); };
    const sem = ctos.filter((c) => { const f = fAR(c.fecha); return f >= haceDias(7) && f < hoy; });
    const sem4 = ctos.filter((c) => { const f = fAR(c.fecha); return f >= haceDias(35) && f < haceDias(7); });
    const abiertos = ctos.filter((c) => c.estado !== 'resuelto');
    const viejos = abiertos.filter((c) => fAR(c.fecha) <= haceDias(7));
    if (!ymDfc && !ymLl && !ctos.length) return;
    seguro('atencion', 'Atención al cliente', '☎️', '#8b5cf6', () => {
      const tarjetas: Tarjeta[] = [], lecturas: Lect[] = [];
      if (ctos.length) {
        const cuenta = (l: Fila[], t: string) => l.filter((c) => c.tipo === t).length;
        const rec = cuenta(sem, 'reclamo'), serv = cuenta(sem, 'servicio'), alt = cuenta(sem, 'alta'), baj = cuenta(sem, 'baja');
        const prom = sem4.length / 4, v = variacion(sem.length, prom, null);
        tarjetas.push({ label: 'Contactos de clientes (últimos 7 días)', valor: fmtN(sem.length), sub: [rec + ' reclamo' + (rec === 1 ? '' : 's'), serv + ' serv. técnico', alt + ' alta' + (alt === 1 ? '' : 's') + ' / ' + baj + ' baja' + (baj === 1 ? '' : 's')].join(' · '), tono: 'info' });
        tarjetas.push({ label: 'Contactos pendientes', valor: fmtN(abiertos.length), sub: viejos.length ? viejos.length + ' con 7 días o más sin resolver' : 'ninguno con 7 días o más', tono: viejos.length ? 'mal' : 'bien' });
        if (prom >= 5) lecturas.push({ tono: 'info', peso: 0.3, texto: 'Esta semana hubo <b>' + fmtN(sem.length) + ' contactos</b> de clientes (' + v.txt.replace('promedio 6 meses', 'promedio de las 4 semanas anteriores') + ').' });
        const recPrev = cuenta(sem4, 'reclamo') / 4;
        if (rec >= 3 && rec >= recPrev * 1.5) lecturas.push({ tono: 'mal', peso: 0.9, texto: 'Los <b>reclamos</b> subieron: ' + rec + ' esta semana contra ' + fmtN(Math.round(recPrev * 10) / 10) + ' por semana antes.' });
        if (baj > alt && baj >= 2) lecturas.push({ tono: 'mal', peso: 0.8, texto: 'Hubo más <b>bajas</b> (' + baj + ') que <b>altas</b> (' + alt + ') registradas en la semana.' });
        if (viejos.length) lecturas.push({ tono: 'mal', peso: 0.7, texto: '<b>' + viejos.length + ' contacto' + (viejos.length === 1 ? '</b> lleva' : 's</b> llevan') + ' 7 días o más sin resolver (reclamos o servicio técnico).' });
      }
      if (ymDfc) {
        const sv = mesesHasta(ymDfc, 24).map((k) => ({ ym: k, v: dfc[k] ? dfc[k].venta : 0 }));
        const st = mesesHasta(ymDfc, 24).map((k) => ({ ym: k, v: dfc[k] ? dfc[k].total : 0 }));
        const e = dfc[ymDfc], v = variacion(e.venta, promedio(sv.slice(-7, -1).map((x) => x.v)), true);
        tarjetas.push({ label: 'Dispensers F/C vendidos en ' + MES_LARGO[Number(ymDfc.slice(5, 7)) - 1], valor: fmtN(e.venta), sub: fmtPlata(e.total) + ' entre máquinas, repuestos y servicios', tono: v.tono });
        lecturas.push(...leerSerie({ nombre: 'La venta de dispensers F/C', serie: sv, subirEsBueno: true, mesEnCurso: false, hoy }));
        lecturas.push(...leerSerie({ nombre: 'La facturación de dispenser F/C', serie: st, subirEsBueno: true, fmt: fmtPlata, mesEnCurso: false, hoy }).filter((x) => x.tono !== 'info'));
      }
      if (ymLl) {
        const sl = mesesHasta(ymLl, 24).map((k) => ({ ym: k, v: llPorMes[k] ? llam(llPorMes[k]) : 0 }));
        const f = llPorMes[ymLl], tot = llam(f);
        const v = variacion(tot, promedio(sl.slice(-7, -1).map((x) => x.v)), null);
        tarjetas.push({ label: 'Llamadas del sistema en ' + MES_LARGO[Number(ymLl.slice(5, 7)) - 1], valor: fmtN(tot), sub: v.txt, tono: 'info' });
        if (tot) tarjetas.push({ label: 'Pedidos por WhatsApp', valor: fmtPct(n(f.ll_pp_wpp) / tot), sub: fmtN(n(f.ll_pp_wpp)) + ' de ' + fmtN(tot) + ' llamadas', tono: 'info' });
        lecturas.push(...leerSerie({ nombre: 'Las llamadas del sistema', serie: sl, subirEsBueno: null, mesEnCurso: false, hoy }));
      }
      return { tarjetas, lecturas };
    });
  })();

  // ---------- RR.HH. ----------
  seguro('rrhh', 'RR.HH.', '👥', '#e1251b', () => {
    if (!D.empleados) throw new Error('No se pudieron leer los empleados.');
    const act: Record<string, Fila> = {}; D.empleados.forEach((e) => { if (e.activo !== false) act[String(e.legajo)] = e; });
    const fs = (D.fichajes || []).filter((f) => act[String(f.legajo)]);
    const fechaAR = (f: Fila) => hoyAR(new Date(f.timestamp));
    const ent = fs.filter((f) => String(f.tipo).toLowerCase() === 'entrada');
    const tarde = ent.filter((f) => f.estado === 'tarde' && !f.autorizado);
    const sEnt = serie(ent, fechaAR, null, ymAct, 13), sTar = serie(tarde, fechaAR, null, ymAct, 13);
    const sPct = sEnt.map((x, i) => ({ ym: x.ym, v: x.v ? sTar[i].v / x.v * 100 : 0 })), iAct = sPct.length - 2;
    const e7 = ent.filter((f) => fechaAR(f) > hace(7)), t7 = tarde.filter((f) => fechaAR(f) > hace(7));
    // turnos sin salida en los últimos 7 días (entrada sin salida dentro de las 16 h)
    const porLeg: Record<string, Fila[]> = {}; fs.forEach((f) => { (porLeg[f.legajo] = porLeg[f.legajo] || []).push(f); });
    const ahora = Date.now(); let sinSalida = 0;
    Object.values(porLeg).forEach((l) => {
      l.sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
      l.forEach((f, i) => {
        if (String(f.tipo).toLowerCase() !== 'entrada') return;
        const t = new Date(f.timestamp).getTime(); if (t < ahora - 7 * 864e5 || t > ahora - 16 * 36e5) return;
        const sig = l[i + 1];
        if (!(sig && String(sig.tipo).toLowerCase() === 'salida' && new Date(sig.timestamp).getTime() - t <= 16 * 36e5)) sinSalida++;
      });
    });
    const fmtP = (v: number) => v.toFixed(1).replace('.', ',') + '%';
    const v = variacion(sPct[iAct].v, promedio(sPct.slice(iAct - 6, iAct).map((x) => x.v)), false);
    return {
      tarjetas: [
        { label: 'Llegadas tarde (' + ymLargo(sPct[iAct].ym) + ')', valor: fmtP(sPct[iAct].v), sub: v.txt, tono: v.tono },
        { label: 'Llegadas tarde (7 días)', valor: e7.length ? fmtP(t7.length / e7.length * 100) : '—', sub: t7.length + ' de ' + e7.length + ' entradas' },
        { label: 'Turnos sin fichar la salida (7 días)', valor: String(sinSalida), tono: sinSalida ? 'mal' : 'bien' },
        { label: 'Empleados activos', valor: String(Object.keys(act).length) },
      ],
      lecturas: [
        ...leerSerie({ nombre: 'Las llegadas tarde (% de las entradas)', serie: sPct, subirEsBueno: false, fmt: fmtP, hoy }),
        ...(sinSalida ? [{ tono: 'mal' as const, peso: 0.6, texto: '<b>' + sinSalida + ' turnos</b> de la última semana quedaron sin fichar la salida.' }] : []),
      ],
    };
  });
  return mods;
}

// ---------------- El mail ----------------
const TONO = { bien: { c: '#16a34a', bg: '#dcfce7', dot: '🟢' }, mal: { c: '#b45309', bg: '#fef3c7', dot: '🟠' }, info: { c: '#223c7e', bg: '#eef2fb', dot: '🔵' } };
function fechaLarga(f: string) {
  const d = new Date(f + 'T12:00:00Z');
  const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  return dias[d.getUTCDay()] + ' ' + Number(f.slice(8, 10)) + ' de ' + MES_LARGO[Number(f.slice(5, 7)) - 1] + ' de ' + f.slice(0, 4);
}
// Diseño de las fiestas: del 18/12 al 25/12 (Navidad) y del 26/12 al 2/1 (fin de
// año) el mail sale vestido solo; el resto del año, el de siempre.
type Fiesta = { saludo: string; icono: string };
export function fiestaDe(hoy: string): Fiesta | null {
  const md = hoy.slice(5);
  if (md >= '12-18' && md <= '12-25') return { icono: '🎄', saludo: '¡Feliz Navidad para todo el equipo de Anafer!' };
  if (md >= '12-26' || md <= '01-02') return { icono: '🥂', saludo: '¡Feliz Año Nuevo para todo el equipo de Anafer!' };
  return null;
}
export function armarHtml(mods: Modulo[], hoy: string, nota = ''): { asunto: string; html: string; texto: string } {
  const alertas = mods.reduce((t, m) => t + m.lecturas.filter((l) => l.tono === 'mal').length, 0);
  const asunto = 'Gestión Anafer · Resumen semanal del ' + hoy.slice(8, 10) + '/' + hoy.slice(5, 7) + (alertas ? ' · ' + alertas + ' punto' + (alertas > 1 ? 's' : '') + ' para mirar' : ' · sin alertas');
  const f = fiestaDe(hoy);
  const ROJO = '#b3122d', VERDE = '#1f7a37', VINO = '#7d1024', CREMA = '#f4ebe1';
  let nTarjeta = 0;
  const tarjeta = (t: Tarjeta) => {
    const c = t.tono ? TONO[t.tono].c : '#1f2d38';
    if (f) {
      // borde de arriba alternado rojo / verde, como guirnalda
      const k = nTarjeta++, borde = (k % 4 === 0 || k % 4 === 3) ? ROJO : VERDE;
      return '<td width="50%" valign="top" style="padding:6px;"><div style="background:#fff8ee;border:1px solid #ecdcc8;border-top:5px solid ' + borde + ';border-radius:12px;padding:12px 14px;">' +
        '<div style="font-size:24px;font-weight:800;color:' + (t.tono ? c : ROJO) + ';line-height:1.15;">' + esc(t.valor) + '</div>' +
        '<div style="font-size:13px;color:#2b1a16;margin-top:5px;line-height:1.3;">' + esc(t.label) + '</div>' +
        (t.sub ? '<div style="font-size:12px;color:#75605a;margin-top:4px;line-height:1.35;">' + esc(t.sub) + '</div>' : '') + '</div></td>';
    }
    return '<td width="50%" valign="top" style="padding:6px;"><div style="background:#ffffff;border:1px solid #e3e8ed;border-left:4px solid ' + (t.tono ? TONO[t.tono].c : '#cfd6dd') + ';border-radius:10px;padding:12px 14px;">' +
      '<div style="font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;color:#94a1ab;font-weight:700;">' + esc(t.label) + '</div>' +
      '<div style="font-size:24px;font-weight:800;color:' + c + ';margin-top:4px;line-height:1.15;">' + esc(t.valor) + '</div>' +
      (t.sub ? '<div style="font-size:12px;color:#5c6b78;margin-top:4px;">' + esc(t.sub) + '</div>' : '') + '</div></td>';
  };
  let cuerpo = '';
  for (const m of mods) {
    const mal = m.lecturas.filter((l) => l.tono === 'mal').length;
    cuerpo += '<tr><td style="padding:18px 16px 4px;"><table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>' +
      '<td style="' + (f ? 'font-family:Georgia,Times New Roman,serif;font-size:20px;font-weight:700;color:' + ROJO + ';' : 'font-size:17px;font-weight:800;color:#1f2d38;border-left:4px solid ' + m.color + ';padding-left:10px;') + '">' + m.icono + ' ' + esc(m.titulo) + '</td>' +
      '<td align="right" style="font-size:12px;font-weight:700;color:' + (m.error ? '#94a1ab' : mal ? TONO.mal.c : TONO.bien.c) + ';">' + (m.error ? 'sin datos' : mal ? mal + ' para mirar' : 'sin alertas') + '</td></tr></table></td></tr>';
    if (m.error) { cuerpo += '<tr><td style="padding:4px 16px 8px;font-size:13px;color:#94a1ab;">' + esc(m.error) + '</td></tr>'; continue; }
    cuerpo += '<tr><td style="padding:4px 10px;"><table width="100%" cellpadding="0" cellspacing="0" role="presentation">';
    for (let i = 0; i < m.tarjetas.length; i += 2) cuerpo += '<tr>' + tarjeta(m.tarjetas[i]) + (m.tarjetas[i + 1] ? tarjeta(m.tarjetas[i + 1]) : '<td width="50%"></td>') + '</tr>';
    cuerpo += '</table></td></tr>';
    const top = ordenar(m.lecturas).filter((l) => l.tono !== 'info' || l.peso > 0.1).slice(0, 3);
    if (top.length) {
      cuerpo += '<tr><td style="padding:4px 16px 10px;"><div style="background:' + (f ? '#f3f8f1;border:1px solid #d5e6d0' : '#f6f8fa') + ';border-radius:10px;padding:10px 12px;"><div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:' + (f ? VERDE : '#94a1ab') + ';margin-bottom:4px;">' + (f ? f.icono + ' ' : '') + 'Lo que dice Sifoncito</div>' +
        top.map((l) => '<div style="font-size:13px;color:#1f2d38;padding:4px 0;line-height:1.4;">' + TONO[l.tono].dot + ' ' + l.texto + '</div>').join('') + '</div></td></tr>';
    }
  }
  const puntos = alertas + ' punto' + (alertas > 1 ? 's' : '') + ' para mirar';
  const avisoNota = nota ? '<div style="margin-top:10px;font-size:12.5px;background:#fef3c7;color:#92400e;border-radius:8px;padding:8px 10px;">' + esc(nota) + '</div>' : '';
  // La guirnalda es una imagen del sitio (assets/mail-fiestas.png). Si el correo
  // no muestra imágenes, queda el encabezado bordó igual de legible.
  const encabezado = f
    ? '<tr><td style="padding:0;background:' + VINO + ';font-size:0;line-height:0;"><img src="' + SITIO.replace(/\/+$/, '') + '/assets/mail-fiestas.png" width="640" alt="" style="display:block;width:100%;max-width:640px;height:auto;border:0;"></td></tr>' +
      '<tr><td style="background:' + VINO + ';padding:6px 24px 24px;"><div style="font-size:12px;color:#fbe9d2;text-transform:uppercase;letter-spacing:.22em;font-weight:700;">Gestión Anafer</div>' +
      '<div style="font-family:Georgia,Times New Roman,serif;font-size:34px;font-weight:700;color:#ffffff;margin-top:6px;line-height:1.15;">Resumen semanal ' + f.icono + '</div>' +
      '<div style="font-size:14px;color:#f3cfd3;margin-top:8px;">' + esc(fechaLarga(hoy)) + ' · <b style="color:#ffffff;">' + (alertas ? puntos : 'sin alertas') + '</b></div>' +
      '<div style="display:inline-block;margin-top:14px;background:' + ROJO + ';border:2px solid #f5c542;border-radius:999px;padding:8px 18px;font-family:Georgia,Times New Roman,serif;font-style:italic;font-size:16px;color:#ffffff;">' + esc(f.saludo) + '</div>' + avisoNota + '</td></tr>'
    : '';
  const html = '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(asunto) + '</title></head>' +
    '<body style="margin:0;padding:0;background:' + (f ? CREMA : '#eef1f4') + ';font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;">' +
    '<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:' + (f ? CREMA : '#eef1f4') + ';"><tr><td align="center" style="padding:16px 8px;">' +
    '<table width="640" cellpadding="0" cellspacing="0" role="presentation" style="max-width:640px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;">' +
    (f ? encabezado :
    '<tr><td style="height:6px;line-height:6px;font-size:0;background:linear-gradient(90deg,#223c7e 0 33%,#2ba9e0 33% 66%,#e1251b 66%);background-color:#223c7e;">&nbsp;</td></tr>' +
    '<tr><td style="padding:20px 18px 6px;"><div style="font-size:12px;color:#94a1ab;text-transform:uppercase;letter-spacing:.08em;font-weight:700;">Gestión Anafer</div>' +
    '<div style="font-size:22px;font-weight:800;color:#223c7e;margin-top:2px;">Resumen semanal</div>' +
    '<div style="font-size:13px;color:#5c6b78;margin-top:2px;">' + esc(fechaLarga(hoy)) + ' · ' + (alertas ? '<b style="color:' + TONO.mal.c + '">' + alertas + ' punto' + (alertas > 1 ? 's' : '') + ' para mirar</b>' : '<b style="color:' + TONO.bien.c + '">sin alertas</b>') + '</div>' +
    avisoNota + '</td></tr>') +
    cuerpo +
    '<tr><td style="padding:16px 18px 20px;"><a href="' + SITIO + '" style="display:inline-block;background:' + (f ? ROJO + ';border:2px solid ' + VERDE + ';border-radius:999px' : '#223c7e;border-radius:8px') + ';color:#ffffff;text-decoration:none;font-weight:700;font-size:13px;padding:10px 16px;">Ver los tableros completos →</a>' +
    '<div style="font-size:11.5px;color:#94a1ab;margin-top:12px;line-height:1.5;">Los meses se comparan con el promedio de los 6 anteriores. ' + (f ? 'Este mail sale los viernes a las 9:00; en las semanas de Navidad y Año Nuevo se adelanta.' : 'Este mail sale solo los viernes a las 9:00.') + ' Quién lo recibe se cambia en Gestión → ⚙ → Acceso → Resumen semanal por mail.</div></td></tr>' +
    '</table></td></tr></table></body></html>';
  const texto = 'Resumen semanal de Gestión Anafer · ' + fechaLarga(hoy) + '\n\n' + (f ? f.saludo + '\n\n' : '') + mods.map((m) => m.titulo.toUpperCase() + '\n' +
    (m.error ? '  ' + m.error : m.tarjetas.map((t) => '  ' + t.label + ': ' + t.valor + (t.sub ? ' (' + t.sub + ')' : '')).join('\n') + '\n' +
      ordenar(m.lecturas).slice(0, 3).map((l) => '  - ' + l.texto.replace(/<[^>]+>/g, '')).join('\n'))).join('\n\n') + '\n\nVer los tableros: ' + SITIO + '\n';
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
export function mensajeMime(para: string[], asunto: string, html: string, texto: string): string {
  const borde = 'anafer_' + crypto.randomUUID().replace(/-/g, '');
  const lineas = (s: string) => (s.match(/.{1,76}/g) || []).join('\r\n');
  return [
    'To: ' + para.join(', '),
    'Subject: =?UTF-8?B?' + b64(asunto) + '?=',
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="' + borde + '"',
    '',
    '--' + borde, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', lineas(b64(texto)),
    '--' + borde, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', lineas(b64(html)),
    '--' + borde + '--', '',
  ].join('\r\n');
}
async function enviarGmail(para: string[], asunto: string, html: string, texto: string) {
  const token = await tokenGmail();
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: b64url(mensajeMime(para, asunto, html, texto)) }),
  });
  if (!r.ok) {
    const det = await r.text();
    console.error('Gmail', r.status, det);
    throw new Error(r.status === 403 ? 'Gmail no permitió enviar: la autorización no tiene el permiso gmail.send (volvé a autorizar con ese permiso).' : 'Gmail respondió ' + r.status + '.');
  }
}

// ---------------- Lectura de la base ----------------
// deno-lint-ignore no-explicit-any
async function todas(sb: any, tabla: string, cols = '*', filtro?: (q: any) => any): Promise<Fila[] | null> {
  const out: Fila[] = [];
  for (let desde = 0; ; desde += 1000) {
    let q = sb.from(tabla).select(cols).range(desde, desde + 999);
    if (filtro) q = filtro(q);
    const { data, error } = await q;
    if (error) { console.error('leer', tabla, error.message); return null; }
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}
// deno-lint-ignore no-explicit-any
export async function leerDatos(sb: any): Promise<Datos> {
  const hace13 = new Date(); hace13.setMonth(hace13.getMonth() - 13); hace13.setDate(1);
  const [trips, visits, trucks, facturas, ordenes_pago, cuentas, movimientos, calidad_reclamos, calidad_pac, calidad_muestreo, calidad_listas_muestreo, comercial_mensual, empleados, fichajes, comercial_atencion_mes, comercial_producto_mensual, comercial_contactos] = await Promise.all([
    todas(sb, 'trips', 'id,date,truck,route_id'), todas(sb, 'visits', 'id,date'), todas(sb, 'trucks', 'id,label,active,scope'),
    todas(sb, 'facturas', 'id,fecha,monto,estado,anulado_en'), todas(sb, 'ordenes_pago', 'id,fecha,monto,estado,tipo,aplicaciones,factura_ids,anulado_en'),
    todas(sb, 'cuentas', 'id,tipo,saldo_inicial'), todas(sb, 'movimientos', 'id,cuenta_id,fecha,tipo,monto,anulado_en'),
    todas(sb, 'calidad_reclamos', 'id,fecha,estado,anulado_en'), todas(sb, 'calidad_pac', 'id,estado,fecha_accion,fecha_correccion,accion,anulado_en'),
    todas(sb, 'calidad_muestreo', 'id,fecha,valores,anulado_en'), todas(sb, 'calidad_listas', 'id,valores', (q) => q.eq('id', 'muestreo_parametros')),
    todas(sb, 'comercial_mensual', 'anio,mes,unidad,presu_monto,real_monto'), todas(sb, 'empleados', 'legajo,sector,activo'),
    todas(sb, 'fichajes', 'id,legajo,tipo,estado,autorizado,timestamp', (q) => q.gte('timestamp', hace13.toISOString()).order('timestamp').order('id')),
    todas(sb, 'comercial_atencion_mes', '*'),
    todas(sb, 'comercial_producto_mensual', 'anio,mes,producto,producto_clave,real_qty,real_monto', (q) => q.gte('anio', new Date().getFullYear() - 2).gt('real_qty', 0)),
    todas(sb, 'comercial_contactos', 'id,fecha,tipo,canal,motivo,reclamo_id,estado,anulado_en', (q) => q.or('fecha.gte.' + new Date(Date.now() - 400 * 864e5).toISOString() + ',estado.neq.resuelto').order('fecha').order('id')),
  ]);
  return { trips, visits, trucks, facturas, ordenes_pago, cuentas, movimientos, calidad_reclamos, calidad_pac, calidad_muestreo, calidad_listas_muestreo, comercial_mensual, empleados, fichajes, comercial_atencion_mes, comercial_producto_mensual, comercial_contactos };
}
const EMAIL_OK = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

// ---------------- Servidor ----------------
async function atender(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  const url = Deno.env.get('SUPABASE_URL') ?? '', admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
  let body: Fila = {};
  try { body = await req.json(); } catch (_) { /* vacío */ }
  const accion = String(body.accion || 'enviar');
  const hoy = hoyAR();
  // ¿Quién llama? La base (clave del Vault) o un administrador de Gestión.
  let quien = '', esAdmin = false;
  const clave = req.headers.get('x-resumen-clave') || '';
  if (clave) {
    const { data: ok } = await admin.rpc('resumen_semanal_clave_ok', { p_clave: clave });
    if (ok !== true) return json({ error: 'Clave incorrecta.' }, 403);
    quien = 'programado';
  } else {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = await admin.auth.getUser(token);
    if (!u?.user?.email) return json({ error: 'Tenés que entrar a Gestión.' }, 401);
    const usr = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') || req.headers.get('apikey') || '', { global: { headers: { Authorization: 'Bearer ' + token } } });
    const { data: ad } = await usr.rpc('gestion_es_admin');
    if (ad !== true) return json({ error: 'Solo un administrador puede usar el resumen semanal.' }, 403);
    esAdmin = true; quien = u.user.email;
  }
  try {
    const { data: cfgRow } = await admin.from('resumen_semanal').select('destinatarios,activo').eq('id', 1).maybeSingle();
    const cfg = (cfgRow || {}) as Fila;
    const lista: string[] = (Array.isArray(cfg.destinatarios) ? cfg.destinatarios : []).map((x: string) => String(x).trim().toLowerCase()).filter((x: string) => EMAIL_OK.test(x));
    if (quien === 'programado' && (cfg.activo === false)) return json({ ok: true, omitido: 'El resumen semanal está pausado.' });
    const mods = calcular(await leerDatos(admin), hoy);
    if (accion === 'vista' && esAdmin) { const m = armarHtml(mods, hoy); return json({ ok: true, asunto: m.asunto, html: m.html }); }
    const prueba = accion === 'prueba' && esAdmin;
    const para = prueba ? [quien] : lista;
    if (!para.length) return json({ error: 'No hay destinatarios cargados.' }, 400);
    const m = armarHtml(mods, hoy, prueba ? 'Esto es una prueba enviada por ' + quien + '. El resumen de los viernes les llega a: ' + (lista.join(', ') || '(nadie todavía)') + '.' : '');
    let error = '';
    try { await enviarGmail(para, (prueba ? '[Prueba] ' : '') + m.asunto, m.html, m.texto); } catch (e) { error = (e as Error).message; }
    await admin.from('resumen_semanal_envios').insert({ destinatarios: para, prueba, por: quien, ok: !error, error, asunto: m.asunto }).then(() => {}, () => {});
    if (error) return json({ error }, 502);
    return json({ ok: true, enviados: para.length, asunto: m.asunto });
  } catch (e) {
    console.error('resumen-semanal', e);
    return json({ error: 'No se pudo armar el resumen: ' + (e as Error).message }, 500);
  }
}
if (!Deno.env.get('RESUMEN_SIN_SERVIDOR')) Deno.serve(atender);
