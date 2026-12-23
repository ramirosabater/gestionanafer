import { useEffect, useRef, useState } from "react";
import { sbRpc } from "../lib/supabase.js";

// Stock de la sucursal (RO-1901) desde el fichaje (legajo + PIN).
// Se ve igual que la planilla: arriba el STOCK ACTUAL, abajo los movimientos
// de los últimos días (fecha, "mercadería" y cantidad de cada producto: +
// entra, − sale) y al final el renglón para cargar uno nuevo. La sucursal
// sale de la ficha del empleado. Hoy, y ayer hasta las 10 h, se corrige
// libremente; después el día queda cerrado y solo corrige (con motivo) quien
// tiene el tilde "Corrige días cerrados". Todo queda registrado.

const fFecha = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const fCorta = (d) => (d ? String(d).slice(8, 10) + "/" + String(d).slice(5, 7) : "");
const MOTIVOS = {
  dia_cerrado: "Ese día ya está cerrado: pedile a tu encargado o a Administración que lo corrija.",
  falta_motivo: "Para cargar o corregir un día cerrado contá el motivo.", sin_cantidades: "No cargaste ninguna cantidad.",
  concepto: "Elegí qué movimiento es.", fecha: "Revisá la fecha.", sin_permiso: "No tenés permiso para cargar el stock.",
  pin_incorrecto: "Tu sesión venció: volvé a entrar.", no_existe: "Ese movimiento ya no existe.", sucursal: "Ese movimiento es de otra sucursal.",
  falta_referencia: "Completá la referencia (nº de remito, factura, revendedor…).", tipo_autorizado: "Ese movimiento lo carga solo un encargado autorizado.",
};
const SIGNO = { "+": "Entra: se suma al stock", "-": "Sale: se descuenta del stock", "±": "Poné en negativo lo que sale y en positivo lo que entra" };
const ayerDe = (hoy) => { const d = new Date(hoy + "T12:00:00"); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); };
const num = (v) => (v ? Number(v).toLocaleString("es-AR") : "");
const colorNum = (v) => (Number(v) < 0 ? "text-[#b91c1c]" : "");
const thCls = "px-1.5 py-1.5 text-[11px] font-bold text-[#5c6b78] whitespace-nowrap border-b border-[#e3e8ed]";
const tdBase = "px-1.5 py-1 text-[12.5px] whitespace-nowrap border-b border-[#eef1f4]";
const tdCls = tdBase + " text-right tabular-nums";
// Columnas de productos: código y cantidades más grandes (se leen mejor en la sucursal)
const thProd = "px-2 py-1.5 text-[14px] font-extrabold text-[#1f2d38] whitespace-nowrap border-b border-[#e3e8ed] text-right";
const tdNum = "px-2 py-1.5 text-[16px] font-semibold whitespace-nowrap border-b border-[#eef1f4] text-right tabular-nums";
const tdIzq = tdBase + " text-left";

export default function StockSucursal({ empleado, pin, permisos, onVolver, onRefrescar }) {
  const P = permisos;
  const tipos = (P.movimientos || []).filter((t) => t && t.nombre && (!t.autorizado || P.corrige));
  const productos = P.productos || [];
  const nuevo = () => ({ id: "", fecha: P.hoy, concepto: tipos[0]?.nombre || "", ref: "", cant: {}, obs: "", motivo: "" });
  const [d, setD] = useState(nuevo);
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState(null);
  // Autosuma: tocando cantidades se marcan y abajo se ve la suma por producto (como en Excel)
  const [sel, setSel] = useState({});
  const marcar = (k) => setSel((x) => { const y = { ...x }; if (y[k]) delete y[k]; else y[k] = true; return y; });
  // Al abrir (y después de guardar) se ve lo último y el renglón para cargar, no el principio
  const planilla = useRef(null);
  const cantCargas = (P.cargas || []).length;
  useEffect(() => { const w = planilla.current; if (w) w.scrollTop = w.scrollHeight; }, [cantCargas]);

  // Envíos de la planta en camino a esta sucursal: al recibirlos entran solos como "Remito de descarga"
  const [envios, setEnvios] = useState([]);
  const [recibiendo, setRecibiendo] = useState(null);   // { id, cant, obs }
  const cargarEnvios = async () => {
    try { const r = await sbRpc("stock_mis_envios", { p_legajo: empleado.legajo, p_pin: pin }); setEnvios(r && r.ok ? r.envios || [] : []); }
    catch { setEnvios([]); }   // la base todavía no tiene los envíos
  };
  useEffect(() => { cargarEnvios(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const confirmarRecepcion = async () => {
    const cant = {};
    for (const k of Object.keys(recibiendo.cant)) {
      const t = String(recibiendo.cant[k] ?? "").trim().replace(/\./g, "");
      if (!t) continue;
      if (!/^\d{1,6}$/.test(t)) return setMsg({ ok: false, texto: `Revisá ${k}: tiene que ser un número entero.` });
      if (Number(t)) cant[k] = Number(t);
    }
    if (!Object.keys(cant).length) return setMsg({ ok: false, texto: "Poné lo que llegó." });
    setEnviando(true);
    try {
      const r = await sbRpc("stock_envio_recibir", { p_legajo: empleado.legajo, p_pin: pin, p_id: recibiendo.id, p_cantidades: cant, p_obs: recibiendo.obs.trim() });
      if (!r || !r.ok) return setMsg({ ok: false, texto: MOTIVOS[r?.motivo] || (r?.motivo === "ya_recibido" ? "Ese envío ya se recibió." : "No se pudo registrar la recepción.") });
      setMsg({ ok: true, texto: "✓ Envío recibido: ya está en la planilla" + (r.diferencias ? " (quedó anotado que llegó distinto)." : ".") });
      setRecibiendo(null); cargarEnvios(); onRefrescar();
    } catch { setMsg({ ok: false, texto: "No se pudo conectar. Probá de nuevo." }); }
    finally { setEnviando(false); }
  };
  const set = (k) => (v) => setD((x) => ({ ...x, [k]: v }));
  const ayer = ayerDe(P.hoy);
  const abierto = (f) => f === P.hoy || (f === ayer && P.ayer_abierto);
  const original = d.id ? (P.cargas || []).find((c) => c.id === d.id) : null;
  const cerrado = !abierto(d.fecha) || (original && !abierto(String(original.fecha).slice(0, 10)));
  const tipo = (P.movimientos || []).find((t) => t.nombre === d.concepto) || {};
  const stock = P.stock || {};
  const cargas = P.cargas || [];

  const guardar = async () => {
    setMsg(null);
    const cant = {};
    for (const k of Object.keys(d.cant)) {
      const t = String(d.cant[k] ?? "").trim().replace(/\./g, "").replace(/^\+/, "").replace(/^−/, "-");
      if (!t) continue;
      if (!/^-?\d{1,6}$/.test(t)) return setMsg({ ok: false, texto: `Revisá ${k}: tiene que ser un número entero.` });
      if (Number(t)) cant[k] = Number(t);
    }
    if (!Object.keys(cant).length) return setMsg({ ok: false, texto: MOTIVOS.sin_cantidades });
    if (tipo.ref && !d.ref.trim()) return setMsg({ ok: false, texto: MOTIVOS.falta_referencia });
    if (cerrado && !P.corrige) return setMsg({ ok: false, texto: MOTIVOS.dia_cerrado });
    if (cerrado && !d.motivo.trim()) return setMsg({ ok: false, texto: MOTIVOS.falta_motivo });
    setEnviando(true);
    try {
      const r = await sbRpc("stock_guardar", { p_legajo: empleado.legajo, p_pin: pin, p_id: d.id || null, p_fecha: d.fecha, p_concepto: d.concepto, p_referencia: d.ref.trim(), p_cantidades: cant, p_obs: d.obs.trim(), p_motivo: d.motivo.trim() });
      if (!r || !r.ok) return setMsg({ ok: false, texto: MOTIVOS[r?.motivo] || "No se pudo guardar." });
      setMsg({ ok: true, texto: d.id ? "✓ Movimiento corregido." : `✓ Guardado: ${fFecha(d.fecha)} · ${d.ref.trim() || d.concepto}.` });
      setD((x) => ({ ...nuevo(), concepto: x.concepto }));
      onRefrescar();
    } catch { setMsg({ ok: false, texto: "No se pudo conectar. Probá de nuevo." }); }
    finally { setEnviando(false); }
  };
  const anular = async (c) => {
    const motivo = window.prompt("¿Por qué anulás este movimiento?");
    if (!motivo || !motivo.trim()) return;
    try {
      const r = await sbRpc("stock_anular", { p_legajo: empleado.legajo, p_pin: pin, p_id: c.id, p_motivo: motivo.trim() });
      setMsg(r && r.ok ? { ok: true, texto: "Movimiento anulado." } : { ok: false, texto: MOTIVOS[r?.motivo] || "No se pudo anular." });
      if (r && r.ok) { if (d.id === c.id) setD(nuevo()); onRefrescar(); }
    } catch { setMsg({ ok: false, texto: "No se pudo conectar." }); }
  };
  const editar = (c) => {
    setMsg(null);
    setD({ id: c.id, fecha: String(c.fecha).slice(0, 10), concepto: c.concepto, ref: c.referencia || "", cant: { ...c.cantidades }, obs: c.observaciones || "", motivo: "" });
  };
  // Columnas fijas al deslizar: en pantallas anchas DÍA/MES y MERCADERÍA; en el celular solo MERCADERÍA
  const ancha = typeof window !== "undefined" && window.innerWidth >= 640;
  const anchoFecha = P.corrige ? 128 : 100;
  const f1 = ancha ? { position: "sticky", left: 0, zIndex: 2, minWidth: anchoFecha, width: anchoFecha } : { minWidth: 56 };
  const f2 = { position: "sticky", left: ancha ? anchoFecha : 0, zIndex: 2, minWidth: 150, maxWidth: 210 };
  const inputQ = "w-[64px] bg-white border border-[#cfd6dd] rounded px-1.5 py-1.5 text-[16px] font-bold text-right outline-none focus:border-[#223c7e]";

  return (
    <div className="min-h-screen bg-[#eef1f4] text-[#1f2d38] font-sans flex justify-center">
      <div className="w-full max-w-7xl bg-white min-h-screen shadow-sm">
        <div className="h-1.5" style={{ background: "linear-gradient(90deg,#223c7e 0 45%,#2ba9e0 45% 72%,#e1251b 72%)" }} />
        <div className="px-4 pt-4 pb-2 flex items-center justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-widest text-[#94a1ab] font-bold">Planilla de stock · RO-1901</p>
            <h1 className="text-lg font-bold" data-stock-sucursal>{P.sucursal}</h1>
          </div>
          <button onClick={onVolver} className="text-sm font-semibold text-[#223c7e]">← Volver</button>
        </div>
        <p className="px-4 text-[12px] text-[#5c6b78] mb-2">Igual que la planilla: cada renglón es un movimiento. <b className="text-[#15803d]">+ entra</b>, <b className="text-[#b91c1c]">− sale</b>. Cargá el renglón amarillo de abajo y tocá <b>Guardar</b>. Deslizá a los costados para ver todos los productos. <b>Σ</b> Tocá cantidades para sumarlas.</p>

        {envios.map((e) => (
          <div key={e.id} className="mx-4 mb-2 rounded-xl border border-[#fcd34d] bg-[#fffbeb] px-3 py-2.5" data-envio>
            <div className="flex flex-wrap items-center gap-2 justify-between">
              <p className="text-sm"><b>🚚 Envío Nº {e.numero}</b> del {fFecha(e.fecha)} en camino: <span className="text-[#5c6b78]">{Object.keys(e.cantidades || {}).map((k) => `${k} ${e.cantidades[k]}`).join(" · ")}</span></p>
              {recibiendo?.id !== e.id && <button className="px-4 py-1.5 rounded-lg font-bold text-sm bg-[#15803d] text-white" data-envio-recibir
                onClick={() => { setMsg(null); setRecibiendo({ id: e.id, cant: { ...e.cantidades }, obs: "" }); }}>Lo recibí</button>}
            </div>
            {recibiendo?.id === e.id && (
              <div className="mt-2">
                <p className="text-xs text-[#5c6b78] mb-1">Poné lo que llegó (viene completado con lo enviado). Si algo llegó distinto, cambialo y contá qué pasó.</p>
                <div className="flex flex-wrap gap-2">
                  {Object.keys(e.cantidades || {}).map((k) => (
                    <label key={k} className="text-[11px] font-bold text-[#5c6b78] flex flex-col w-[70px]">{k}
                      <input inputMode="numeric" value={recibiendo.cant[k] ?? ""} data-envio-prod={k}
                        onChange={(ev) => setRecibiendo((x) => ({ ...x, cant: { ...x.cant, [k]: ev.target.value } }))}
                        className="bg-white border border-[#cfd6dd] rounded px-1 py-1 text-[13px] font-semibold text-right" />
                    </label>
                  ))}
                </div>
                <input value={recibiendo.obs} onChange={(ev) => setRecibiendo((x) => ({ ...x, obs: ev.target.value }))} maxLength={1000} placeholder="Observaciones (opcional)"
                  className="w-full mt-2 bg-white border border-[#cfd6dd] rounded-lg px-2.5 py-1.5 text-sm" data-envio-obs />
                <div className="flex gap-3 mt-2 items-center">
                  <button onClick={confirmarRecepcion} disabled={enviando} className="px-4 py-1.5 rounded-lg font-bold text-sm bg-[#223c7e] text-white disabled:opacity-60" data-envio-confirmar>Confirmar recepción</button>
                  <button onClick={() => setRecibiendo(null)} className="text-sm text-[#5c6b78] underline">Cancelar</button>
                </div>
              </div>
            )}
          </div>
        ))}

        <div ref={planilla} className="overflow-auto max-h-[calc(100vh-230px)] border-y border-[#e3e8ed]" data-stock-planilla>
          <table className="border-collapse min-w-full">
            <thead className="sticky top-0 z-30 shadow-[0_2px_4px_rgba(15,23,42,.08)]">
              <tr className="bg-[#e0f2fe]">
                <td className={`${tdIzq} bg-[#e0f2fe]`} style={f1}></td>
                <td className={`${tdIzq} bg-[#e0f2fe] font-extrabold text-[#075985]`} style={f2}>STOCK ACTUAL</td>
                {productos.map((p) => <td key={p} className={`${tdNum} !text-[17px] font-extrabold text-[#075985] ${colorNum(stock[p])}`} data-stock-actual={p}>{num(stock[p]) || "0"}</td>)}
                <td className={tdCls}></td>
              </tr>
              <tr className="bg-[#f6f8fa]">
                <th className={`${thCls} bg-[#f6f8fa] text-left`} style={f1}>DÍA/MES</th>
                <th className={`${thCls} bg-[#f6f8fa] text-left`} style={f2}>MERCADERÍA</th>
                {productos.map((p) => <th key={p} className={thProd}>{p}</th>)}
                <th className={thCls}></th>
              </tr>
            </thead>
            <tbody>
              {!cargas.length && <tr><td colSpan={productos.length + 3} className="px-3 py-3 text-sm text-[#5c6b78] bg-white">Todavía no hay movimientos en los últimos días.</td></tr>}
              {cargas.map((c) => {
                const ed = c.abierto || P.corrige;
                const elegido = d.id === c.id;
                return (
                  <tr key={c.id} className={elegido ? "bg-[#fef3c7]" : "bg-white"} data-stock-carga>
                    <td className={`${tdIzq} ${elegido ? "bg-[#fef3c7]" : "bg-white"}`} style={f1}>{fCorta(c.fecha)}</td>
                    <td className={`${tdIzq} !whitespace-normal ${elegido ? "bg-[#fef3c7]" : "bg-white"}`} style={f2}>
                      <span className="font-semibold">{c.referencia || c.concepto}</span>
                      {c.referencia && <span className="block text-[10.5px] text-[#94a1ab]">{c.concepto}</span>}
                      {!c.abierto && <span title="Día cerrado"> 🔒</span>}
                      {c.modificado && <span className="ml-1 text-[10px] font-bold px-1 rounded bg-[#fef3c7] text-[#92400e]">corregido</span>}
                      {c.observaciones && <span title={c.observaciones}> 💬</span>}
                    </td>
                    {productos.map((p) => { const k = c.id + "|" + p; return <td key={p} onClick={() => marcar(k)} data-sel={k}
                      className={`${tdNum} cursor-pointer select-none ${colorNum((c.cantidades || {})[p])} ${sel[k] ? "!bg-[#dbeafe] shadow-[inset_0_0_0_2px_#2563eb]" : ""}`}>{num((c.cantidades || {})[p])}</td>; })}
                    <td className={tdIzq}>
                      {ed && <span className="flex gap-2 text-[11px] font-semibold"><button className="text-[#223c7e]" onClick={() => editar(c)}>✎</button><button className="text-[#b91c1c]" onClick={() => anular(c)}>Anular</button></span>}
                    </td>
                  </tr>
                );
              })}
              <tr className="bg-[#fffbeb]" data-stock-nueva>
                <td className={`${tdIzq} align-top bg-[#fffbeb]`} style={f1}>
                  {P.corrige
                    ? <input type="date" value={d.fecha} max={P.hoy} onChange={(e) => set("fecha")(e.target.value)} className="w-[118px] bg-white border border-[#cfd6dd] rounded px-1 py-1 text-[12px]" data-stock-fecha />
                    : <select value={d.fecha} onChange={(e) => set("fecha")(e.target.value)} className="bg-white border border-[#cfd6dd] rounded px-1 py-1 text-[12px]" data-stock-fecha>
                        <option value={P.hoy}>Hoy {fCorta(P.hoy)}</option>
                        {(P.ayer_abierto || d.fecha === ayer) && <option value={ayer}>Ayer {fCorta(ayer)}</option>}
                      </select>}
                </td>
                <td className={`${tdIzq} align-top bg-[#fffbeb]`} style={f2}>
                  <div className="flex flex-col gap-1">
                  <select value={d.concepto} onChange={(e) => set("concepto")(e.target.value)} className="w-full bg-white border border-[#cfd6dd] rounded px-1 py-1 text-[12px]" data-stock-concepto title={SIGNO[tipo.signo || "±"]}>
                    {tipos.map((t) => <option key={t.nombre}>{t.nombre}</option>)}
                    {d.concepto && !tipos.some((t) => t.nombre === d.concepto) && <option>{d.concepto}</option>}
                  </select>
                  <input value={d.ref} onChange={(e) => set("ref")(e.target.value)} maxLength={120} placeholder={(tipo.ayuda || "Referencia") + (tipo.ref ? " *" : "")}
                    className="w-full bg-white border border-[#cfd6dd] rounded px-1 py-1 text-[12px]" data-stock-ref />
                  </div>
                </td>
                {productos.map((p) => (
                  <td key={p} className={`${tdCls} align-top`}>
                    <input inputMode="numeric" value={d.cant[p] ?? ""} placeholder={tipo.signo === "-" ? "−" : tipo.signo === "+" ? "+" : ""} title={p}
                      onChange={(e) => setD((x) => ({ ...x, cant: { ...x.cant, [p]: e.target.value } }))} className={inputQ} data-prod={p} />
                  </td>
                ))}
                <td className={tdCls}></td>
              </tr>
            </tbody>
          </table>
        </div>

        {(() => {
          const por = {};
          Object.keys(sel).forEach((k) => { const i = k.lastIndexOf("|"), id = k.slice(0, i), p = k.slice(i + 1), c = cargas.find((x) => x.id === id); if (!c) return;
            por[p] = por[p] || { suma: 0, n: 0 }; por[p].suma += Number((c.cantidades || {})[p] || 0); por[p].n++; });
          const ps = Object.keys(por);
          if (!ps.length) return null;
          return (
            <div className="fixed left-1/2 -translate-x-1/2 bottom-4 z-50 flex flex-wrap gap-x-4 gap-y-1 items-center bg-[#1e3a8a] text-white rounded-2xl px-4 py-2.5 shadow-xl max-w-[94vw]" data-stock-suma>
              <b>Σ</b>
              {ps.map((p) => <span key={p} className="text-[15px]"><b>{p}</b> {Number(por[p].suma).toLocaleString("es-AR")} <small className="opacity-75">({por[p].n} {por[p].n === 1 ? "celda" : "celdas"})</small></span>)}
              <button onClick={() => setSel({})} className="text-xs font-bold bg-white/15 rounded-lg px-2.5 py-1">✕ Limpiar</button>
            </div>
          );
        })()}

        <div className="px-4 py-3 max-w-2xl">
          {d.id && <p className="text-xs font-bold text-[#92400e] bg-[#fef3c7] rounded-lg px-3 py-2 mb-2">✎ Corrigiendo el renglón marcado · <button className="underline" onClick={() => setD(nuevo())}>cancelar</button></p>}
          <p className="text-[12px] text-[#5c6b78]" data-stock-signo>{d.concepto}: {SIGNO[tipo.signo || "±"]}{tipo.signo === "-" ? " (cargá los números sin el menos)" : ""}.</p>
          {!P.corrige && !P.ayer_abierto && <p className="text-[11px] text-[#5c6b78] mt-1">Lo de ayer se podía cargar hasta las 10 h. Si falta algo, avisale a tu encargado.</p>}
          <div className="flex flex-wrap gap-3 mt-2 items-end">
            <label className="text-[10px] uppercase tracking-widest text-[#94a1ab] flex-1 min-w-[200px]">Observaciones
              <input value={d.obs} onChange={(e) => set("obs")(e.target.value)} maxLength={1000} placeholder="Opcional" className="w-full bg-[#f1f4f7] border border-[#cfd6dd] rounded-lg px-2.5 py-2 text-sm normal-case tracking-normal text-[#1f2d38] outline-none mt-1" />
            </label>
            {cerrado && P.corrige && (
              <label className="text-[10px] uppercase tracking-widest text-[#92400e] flex-1 min-w-[200px]">🔒 Día cerrado · motivo
                <input value={d.motivo} onChange={(e) => set("motivo")(e.target.value)} maxLength={300} className="w-full bg-[#f1f4f7] border border-[#cfd6dd] rounded-lg px-2.5 py-2 text-sm normal-case tracking-normal text-[#1f2d38] outline-none mt-1" data-stock-motivo />
              </label>
            )}
            <button onClick={guardar} disabled={enviando} className="px-6 py-2.5 rounded-xl font-bold text-sm bg-[#223c7e] text-white disabled:opacity-60" data-stock-guardar>
              {enviando ? "Guardando…" : d.id ? "Guardar la corrección" : "Guardar"}
            </button>
          </div>
          {msg && <p className={`text-sm font-semibold mt-3 ${msg.ok ? "text-[#15803d]" : "text-[#b91c1c]"}`} data-stock-msg>{msg.texto}</p>}
          <p className="text-[11px] text-[#94a1ab] mt-3">Se ven los movimientos de los últimos 10 días. El stock actual es la suma de todos los movimientos de la sucursal.</p>
        </div>
      </div>
    </div>
  );
}
