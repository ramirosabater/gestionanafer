// Stock de sucursales (RO-1901): la sucursal carga desde el fichaje con
// legajo + PIN; hasta las 10 h del día siguiente corrige libremente, después
// el día queda cerrado (solo corrige con motivo quien tiene el tilde).
// Gestión ve la planilla por sucursal y mes, corrige con motivo y ve el historial.
import { test, expect } from "@playwright/test";
import { baseDePrueba, abrirGestion, escrituras } from "../apoyo/gestion.js";

const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const HOY = iso(new Date());
const dias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const PRODUCTOS = ["S1500", "B20A", "B12A", "DFC"];

// ---------- Fichaje ----------
async function fichaje(page, permisos, respuestas = {}) {
  const llamadas = [];
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const req = r.request(), url = new URL(req.url());
    const json = (b) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
    if (!url.host.endsWith("supabase.co")) return r.abort();
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const fn = url.pathname.replace("/rest/v1/rpc/", ""), body = JSON.parse(req.postData() || "{}");
      llamadas.push([fn, body]);
      if (fn === "login_empleado") return json({ ok: true, empleado: { legajo: 397, nombre: "Sergio", apellido: "Nogues", horario_id: null, locales_asignados: [] }, fichajes_hoy: [] });
      if (fn === "mi_equipo") return json({ ok: true, modo: "gps" });
      if (fn === "calidad_mis_permisos") return json({ ok: true, reclamos: false, acciones: false, muestreo: false });
      if (fn === "stock_mis_permisos") return json(permisos);
      if (respuestas[fn]) return json(typeof respuestas[fn] === "function" ? respuestas[fn](body) : respuestas[fn]);
      return json({ ok: true });
    }
    return json([]);
  });
  await page.goto("/fichaje/");
  await page.getByPlaceholder("Legajo").fill("397");
  await page.getByPlaceholder("PIN").first().fill("1234");
  await page.getByPlaceholder("PIN").first().press("Enter");
  return llamadas;
}
const permisos = (extra = {}) => ({ ok: true, carga: true, corrige: false, sucursal: "KM5", hoy: HOY, ayer_abierto: false, productos: PRODUCTOS,
  conceptos: ["Mercadería recibida", "Stock al cierre"], cargas: [
    { id: "s1", fecha: dias(-3), concepto: "Stock al cierre", cantidades: { B20A: 40 }, observaciones: "", modificado: false, abierto: false },
  ], ...extra });

test("fichaje: la sucursal carga el stock de hoy; lo de días cerrados no se puede tocar", async ({ page }) => {
  const errores = []; page.on("pageerror", (e) => errores.push(e.message));
  const llamadas = await fichaje(page, permisos(), { stock_guardar: { ok: true, id: "s2" } });
  await expect(page.locator("[data-btn-stock]")).toContainText("Stock de la sucursal · KM5");
  await expect(page.locator("[data-btn-stock]")).toContainText("falta hoy");
  await page.click("[data-btn-stock]");
  await expect(page.locator("[data-stock-sucursal]")).toHaveText("KM5");
  // sin el tilde: solo hoy (ayer ya cerró a las 10 h)
  await expect(page.locator("[data-stock-fecha] option")).toHaveCount(1);
  await expect(page.locator("[data-stock-grid] input")).toHaveCount(4);
  // la carga de hace 3 días está cerrada: no se puede corregir
  await expect(page.locator("[data-stock-carga]").first()).toContainText("🔒");
  await expect(page.locator("[data-stock-carga]").first()).not.toContainText("Corregir");
  await page.click("[data-stock-guardar]");
  await expect(page.locator("[data-stock-msg]")).toContainText("ninguna cantidad");
  await page.fill('[data-prod="B20A"]', "1x");
  await page.click("[data-stock-guardar]");
  await expect(page.locator("[data-stock-msg]")).toContainText("Revisá B20A");
  await page.fill('[data-prod="B20A"]', "120");
  await page.fill('[data-prod="S1500"]', "1.200");
  await page.selectOption("[data-stock-concepto]", "Stock al cierre");
  await page.click("[data-stock-guardar]");
  await expect(page.locator("[data-stock-msg]")).toContainText("Stock de KM5 guardado");
  const g = llamadas.filter((x) => x[0] === "stock_guardar").map((x) => x[1]);
  expect(g).toEqual([{ p_legajo: 397, p_pin: "1234", p_id: null, p_fecha: HOY, p_concepto: "Stock al cierre", p_cantidades: { B20A: 120, S1500: 1200 }, p_obs: "", p_motivo: "" }]);
  expect(errores).toEqual([]);
});

test("fichaje: quien corrige días cerrados elige cualquier fecha y tiene que poner el motivo", async ({ page }) => {
  const llamadas = await fichaje(page, permisos({ corrige: true }), { stock_guardar: { ok: true, id: "s1" } });
  await page.click("[data-btn-stock]");
  await page.locator("[data-stock-carga]").first().getByText("Corregir").click();
  await expect(page.locator('[data-prod="B20A"]')).toHaveValue("40");
  await page.fill('[data-prod="B20A"]', "45");
  await page.click("[data-stock-guardar]");
  await expect(page.locator("[data-stock-msg]")).toContainText("contá el motivo");
  await page.fill("[data-stock-motivo]", "Se contó mal");
  await page.click("[data-stock-guardar]");
  await expect(page.locator("[data-stock-msg]")).toContainText("Carga corregida");
  const g = llamadas.filter((x) => x[0] === "stock_guardar").map((x) => x[1]).pop();
  expect(g).toMatchObject({ p_id: "s1", p_fecha: dias(-3), p_cantidades: { B20A: 45 }, p_motivo: "Se contó mal" });
});

test("fichaje: si no carga stock, no aparece el botón", async ({ page }) => {
  await fichaje(page, { ok: true, carga: false });
  await expect(page.getByText("Mi historial")).toBeVisible();
  await expect(page.locator("[data-btn-stock]")).toHaveCount(0);
});

// ---------- Gestión ----------
function datos(extra = {}) {
  const ANT = baseDePrueba().app_config[0].roles;
  return baseDePrueba({
    __cuentas: { "admin@anafer.test": "clave123", "logistica@anafer.test": "clave123" },
    app_config: [{ id: "auth", roles: [...ANT, { id: "logi", nombre: "Logística", manageAccess: false, permisos: { stock: "ver", grid: "editar" } }] }],
    usuarios: [...baseDePrueba().usuarios, { email: "logistica@anafer.test", activo: true, perfil: "logi" }],
    stock_listas: [{ id: "productos", valores: PRODUCTOS }, { id: "conceptos", valores: ["Mercadería recibida", "Stock al cierre"] }, { id: "sucursales", valores: ["KM5", "KM8", "Caleta"] }],
    stock_cargas: [
      { id: "a1", sucursal: "KM5", fecha: HOY, concepto: "Stock al cierre", cantidades: { B20A: 100, S1500: 20 }, observaciones: "", creado_en: new Date().toISOString(), creado_por: "Legajo 397 · Nogues, Sergio", historial: [] },
      { id: "a2", sucursal: "KM8", fecha: HOY, concepto: "Mercadería recibida", cantidades: { B20A: 50 }, observaciones: "remito 123", creado_en: new Date().toISOString(), creado_por: "Legajo 400 · Paz, Ana", historial: [] },
      { id: "a3", sucursal: "KM5", fecha: HOY, concepto: "Stock al cierre", cantidades: { DFC: 2 }, creado_en: new Date().toISOString(), creado_por: "x", historial: [], anulado_en: new Date().toISOString(), anulado_por: "x", motivo_anulacion: "repetida" },
    ],
    __rpc: { stock_guardar_gestion: { ok: true, id: "a1" }, stock_anular_gestion: { ok: true },
      stock_personal: { ok: true, empleados: [{ legajo: 397, apellido: "Nogues", nombre: "Sergio", sector: "KM5", stock_carga: true, stock_sucursal: "KM5", stock_corrige: false }, { legajo: 400, apellido: "Paz", nombre: "Ana", sector: "", stock_carga: false, stock_sucursal: "", stock_corrige: false }] },
      stock_set_personal: { ok: true } },
    ...extra,
  });
}
async function entrarGestion(page, email) {
  const errores = await abrirGestion(page, datos(), { email });
  const card = page.locator("#home-grid .area-card", { hasText: "Logística" });
  if (await card.count()) await card.click();
  await page.click("#tab-stock");
  await expect(page.locator("#view-stock")).toBeVisible();
  return errores;
}

test("Gestión: planilla por sucursal, control de quién cargó hoy, totales y corrección con historial", async ({ page }) => {
  const errores = await entrarGestion(page, "admin@anafer.test");
  await expect(page.locator("#stk-hoy")).toContainText("✓ KM5");
  await expect(page.locator("#stk-hoy .stk-chip.falta")).toHaveText("· Caleta");
  // solo los productos con algo cargado; la anulada no se ve ni suma
  await expect(page.locator("#stk-tabla thead th")).toHaveText(["Fecha", "Sucursal", "Mercadería", "S1500", "B20A", "Cargó", ""]);
  await expect(page.locator("#stk-tabla tbody tr")).toHaveCount(2);
  await page.selectOption("#stk-f-suc", "KM5");
  await expect(page.locator("#stk-tabla tbody tr")).toHaveCount(1);
  await expect(page.locator("#stk-tabla tfoot")).toContainText("Stock al cierre");
  await page.check("#stk-f-anul");
  await expect(page.locator("#stk-tabla tbody tr")).toHaveCount(2);
  await page.uncheck("#stk-f-anul");
  // corregir
  await page.locator('#stk-tabla tr[data-id="a1"]').click();
  await expect(page.locator('#stkm-grid [data-prod="B20A"]')).toHaveValue("100");
  await expect(page.locator("#stkm-motivo-f")).toBeHidden();           // el día está abierto
  await page.fill("#stkm-fecha", dias(-5));                            // a un día cerrado: pide motivo
  await expect(page.locator("#stkm-motivo-f")).toBeVisible();
  await page.fill('#stkm-grid [data-prod="B20A"]', "110");
  await page.click("#stkm-save");
  await expect(page.locator("#stkm-msg")).toContainText("motivo");
  await page.fill("#stkm-motivo", "Era del lunes");
  await page.click("#stkm-save");
  await expect(page.locator("#stk-overlay")).not.toHaveClass(/show/);
  const rpc = (await escrituras(page, "__rpc")).filter((x) => x[1] === "stock_guardar_gestion").map((x) => x[2]);
  expect(rpc).toEqual([{ p_id: "a1", p_sucursal: "KM5", p_fecha: dias(-5), p_concepto: "Stock al cierre", p_cantidades: { B20A: 110, S1500: 20 }, p_obs: "", p_motivo: "Era del lunes" }]);
  // personal
  await page.click("#stk-personal-btn");
  await expect(page.locator("#stkp-lista tr[data-leg]")).toHaveCount(2);
  await page.locator('#stkp-lista tr[data-leg="400"] .stkp-suc').selectOption("Caleta");
  await page.locator('#stkp-lista tr[data-leg="400"] .stkp-cor').check();
  await expect.poll(async () => (await escrituras(page, "__rpc")).filter((x) => x[1] === "stock_set_personal").map((x) => x[2]).pop())
    .toEqual({ p_legajo: 400, p_carga: true, p_sucursal: "Caleta", p_corrige: true });
  expect(errores).toEqual([]);
});

test("Gestión: con permiso Ver se mira pero no se corrige", async ({ page }) => {
  const errores = await entrarGestion(page, "logistica@anafer.test");
  await expect(page.locator("#stk-nuevo")).toBeHidden();
  await expect(page.locator("#stk-personal-btn")).toBeHidden();
  await page.locator('#stk-tabla tr[data-id="a2"]').click();
  await expect(page.locator("#stkm-save")).toBeHidden();
  await expect(page.locator('#stkm-grid [data-prod="B20A"]')).toBeDisabled();
  expect(errores).toEqual([]);
});
