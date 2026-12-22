import { useState } from "react";
import { sbRpc } from "../lib/supabase.js";

// Stock de la sucursal (RO-1901) desde el fichaje (legajo + PIN).
// La sucursal sale de la ficha del empleado. Se carga la fecha, la
// "mercadería" y la cantidad de cada producto. Hoy, y ayer hasta las 10 h,
// se corrige libremente; después el día queda cerrado y solo corrige (con
// motivo) quien tiene el tilde "Corrige días cerrados". Todo queda registrado.

const inputCls = "w-full bg-[#f1f4f7] border border-[#cfd6dd] rounded-lg px-2.5 py-2 text-sm outline-none mt-1";
const labelCls = "text-[10px] uppercase tracking-widest text-[#94a1ab]";
const fFecha = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const MOTIVOS = {
  dia_cerrado: "Ese día ya está cerrado: pedile a tu encargado o a Administración que lo corrija.",
  falta_motivo: "Para corregir un día cerrado contá el motivo.", sin_cantidades: "No cargaste ninguna cantidad.",
  concepto: "Elegí la mercadería.", fecha: "Revisá la fecha.", sin_permiso: "No tenés permiso para cargar el stock.",
  pin_incorrecto: "Tu sesión venció: volvé a entrar.", no_existe: "Esa carga ya no existe.", sucursal: "Esa carga es de otra sucursal.",
};
const ayerDe = (hoy) => { const d = new Date(hoy + "T12:00:00"); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); };
const resumen = (c) => Object.keys(c || {}).map((k) => `${k} ${c[k]}`).join(" · ");

export default function StockSucursal({ empleado, pin, permisos, onVolver, onRefrescar }) {
  const P = permisos;
  const nuevo = () => ({ id: "", fecha: P.hoy, concepto: (P.conceptos || [])[0] || "", cant: {}, obs: "", motivo: "" });
  const [d, setD] = useState(nuevo);
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState(null);
  const set = (k) => (v) => setD((x) => ({ ...x, [k]: v }));
  const ayer = ayerDe(P.hoy);
  const abierto = (f) => f === P.hoy || (f === ayer && P.ayer_abierto);
  const cerrado = !abierto(d.fecha) || (d.id && !abierto((P.cargas || []).find((c) => c.id === d.id)?.fecha));

  const guardar = async () => {
    setMsg(null);
    const cant = {};
    for (const k of Object.keys(d.cant)) {
      const t = String(d.cant[k] ?? "").trim().replace(/\./g, "");
      if (!t) continue;
      if (!/^-?\d{1,6}$/.test(t)) return setMsg({ ok: false, texto: `Revisá ${k}: tiene que ser un número entero.` });
      if (Number(t)) cant[k] = Number(t);
    }
    if (!Object.keys(cant).length) return setMsg({ ok: false, texto: MOTIVOS.sin_cantidades });
    if (cerrado && !P.corrige) return setMsg({ ok: false, texto: MOTIVOS.dia_cerrado });
    if (cerrado && !d.motivo.trim()) return setMsg({ ok: false, texto: MOTIVOS.falta_motivo });
    setEnviando(true);
    try {
      const r = await sbRpc("stock_guardar", { p_legajo: empleado.legajo, p_pin: pin, p_id: d.id || null, p_fecha: d.fecha, p_concepto: d.concepto, p_cantidades: cant, p_obs: d.obs.trim(), p_motivo: d.motivo.trim() });
      if (!r || !r.ok) return setMsg({ ok: false, texto: MOTIVOS[r?.motivo] || "No se pudo guardar." });
      setMsg({ ok: true, texto: d.id ? "✓ Carga corregida." : `✓ Stock de ${P.sucursal} guardado (${fFecha(d.fecha)} · ${d.concepto}).` });
      setD(nuevo());
      onRefrescar();
    } catch { setMsg({ ok: false, texto: "No se pudo conectar. Probá de nuevo." }); }
    finally { setEnviando(false); }
  };
  const anular = async (c) => {
    const motivo = window.prompt("¿Por qué anulás esta carga?");
    if (!motivo || !motivo.trim()) return;
    try {
      const r = await sbRpc("stock_anular", { p_legajo: empleado.legajo, p_pin: pin, p_id: c.id, p_motivo: motivo.trim() });
      setMsg(r && r.ok ? { ok: true, texto: "Carga anulada." } : { ok: false, texto: MOTIVOS[r?.motivo] || "No se pudo anular." });
      if (r && r.ok) { if (d.id === c.id) setD(nuevo()); onRefrescar(); }
    } catch { setMsg({ ok: false, texto: "No se pudo conectar." }); }
  };
  const editar = (c) => { setMsg(null); setD({ id: c.id, fecha: String(c.fecha).slice(0, 10), concepto: c.concepto, cant: { ...c.cantidades }, obs: c.observaciones || "", motivo: "" }); window.scrollTo({ top: 0, behavior: "smooth" }); };

  return (
    <div className="min-h-screen bg-[#eef1f4] text-[#1f2d38] font-sans flex justify-center">
      <div className="w-full max-w-md bg-white min-h-screen shadow-sm">
        <div className="h-1.5" style={{ background: "linear-gradient(90deg,#223c7e 0 45%,#2ba9e0 45% 72%,#e1251b 72%)" }} />
        <div className="px-5 pt-4 pb-2 flex items-center justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-widest text-[#94a1ab] font-bold">Stock de la sucursal</p>
            <h1 className="text-lg font-bold" data-stock-sucursal>{P.sucursal}</h1>
          </div>
          <button onClick={onVolver} className="text-sm font-semibold text-[#223c7e]">← Volver</button>
        </div>

        <div className="px-5 pb-4">
          {d.id && <p className="text-xs font-bold text-[#92400e] bg-[#fef3c7] rounded-lg px-3 py-2 mb-2">✎ Corrigiendo una carga · <button className="underline" onClick={() => setD(nuevo())}>cancelar</button></p>}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Fecha</label>
              {P.corrige
                ? <input type="date" value={d.fecha} max={P.hoy} onChange={(e) => set("fecha")(e.target.value)} className={inputCls} data-stock-fecha />
                : <select value={d.fecha} onChange={(e) => set("fecha")(e.target.value)} className={inputCls} data-stock-fecha>
                    <option value={P.hoy}>Hoy {fFecha(P.hoy)}</option>
                    {(P.ayer_abierto || d.fecha === ayer) && <option value={ayer}>Ayer {fFecha(ayer)}</option>}
                  </select>}
            </div>
            <div>
              <label className={labelCls}>Mercadería</label>
              <select value={d.concepto} onChange={(e) => set("concepto")(e.target.value)} className={inputCls} data-stock-concepto>
                {(P.conceptos || []).map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
          </div>
          {!P.corrige && !P.ayer_abierto && <p className="text-[11px] text-[#5c6b78] mt-1">Lo de ayer se podía cargar hasta las 10 h. Si falta algo, avisale a tu encargado.</p>}

          <div className="grid grid-cols-3 gap-2 mt-3" data-stock-grid>
            {(P.productos || []).map((p) => (
              <label key={p} className="text-[11px] font-bold text-[#5c6b78]">{p}
                <input inputMode="numeric" value={d.cant[p] ?? ""} onChange={(e) => setD((x) => ({ ...x, cant: { ...x.cant, [p]: e.target.value } }))}
                  className="w-full bg-[#f1f4f7] border border-[#cfd6dd] rounded-lg px-2 py-2 text-base font-semibold text-right outline-none mt-0.5" data-prod={p} />
              </label>
            ))}
          </div>

          <label className={labelCls + " block mt-3"}>Observaciones</label>
          <input value={d.obs} onChange={(e) => set("obs")(e.target.value)} maxLength={1000} className={inputCls} placeholder="Opcional" />
          {cerrado && P.corrige && (
            <>
              <label className={labelCls + " block mt-3 text-[#92400e]"}>🔒 Día cerrado · motivo de la corrección</label>
              <input value={d.motivo} onChange={(e) => set("motivo")(e.target.value)} maxLength={300} className={inputCls} data-stock-motivo />
            </>
          )}
          {msg && <p className={`text-sm font-semibold mt-3 ${msg.ok ? "text-[#15803d]" : "text-[#b91c1c]"}`} data-stock-msg>{msg.texto}</p>}
          <button onClick={guardar} disabled={enviando} className="mt-4 w-full py-3 rounded-xl font-bold text-sm bg-[#223c7e] text-white disabled:opacity-60" data-stock-guardar>
            {enviando ? "Guardando…" : d.id ? "Guardar la corrección" : "Guardar stock"}
          </button>
        </div>

        <div className="px-5 pb-8">
          <p className="text-[11px] uppercase tracking-widest text-[#94a1ab] font-bold mb-2">Últimos 7 días · {P.sucursal}</p>
          {!(P.cargas || []).length && <p className="text-sm text-[#5c6b78]">Todavía no hay cargas.</p>}
          {(P.cargas || []).map((c) => {
            const ed = c.abierto || P.corrige;
            return (
              <div key={c.id} className="border border-[#e3e8ed] rounded-xl px-3 py-2 mb-2" data-stock-carga>
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold">{fFecha(c.fecha)} · {c.concepto} {!c.abierto && <span title="Día cerrado">🔒</span>} {c.modificado && <span className="text-[10px] font-bold px-1.5 rounded bg-[#fef3c7] text-[#92400e]">corregida</span>}</p>
                  {ed && <span className="flex gap-3 text-xs font-semibold"><button className="text-[#223c7e]" onClick={() => editar(c)}>✎ Corregir</button><button className="text-[#b91c1c]" onClick={() => anular(c)}>Anular</button></span>}
                </div>
                <p className="text-xs text-[#5c6b78] mt-0.5">{resumen(c.cantidades)}</p>
                {c.observaciones && <p className="text-xs text-[#5c6b78]">💬 {c.observaciones}</p>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
