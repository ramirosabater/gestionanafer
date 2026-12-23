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
async function fichaje(page, permisos, respuestas = {}, op = {}) {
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
  if (op.sinEntrar) return llamadas;
  await page.goto("/fichaje/");
  await page.getByPlaceholder("Legajo").fill("397");
  await page.getByPlaceholder("PIN").first().fill("1234");
  await page.getByPlaceholder("PIN").first().press("Enter");
  return llamadas;
}
const MOVS = [
  { nombre: "Venta del día", signo: "-", ref: false, ayuda: "Opcional" },
  { nombre: "Remito de descarga", signo: "+", ref: true, ayuda: "Nº de remito" },
  { nombre: "Cambio de envase", signo: "±", ref: false, ayuda: "Opcional" },
  { nombre: "Ajuste de inventario", signo: "±", ref: true, ayuda: "Motivo", autorizado: true },
];
const permisos = (extra = {}) => ({ ok: true, carga: true, corrige: false, sucursal: "KM5", hoy: HOY, ayer_abierto: false, productos: PRODUCTOS,
  movimientos: MOVS, stock: { B20A: 75, S1500: -2 }, cargas: [
    { id: "s1", fecha: dias(-3), concepto: "Remito de descarga", referencia: "RTO9562", cantidades: { B20A: 40 }, observaciones: "", modificado: false, abierto: false },
    { id: "s0", fecha: dias(-3), concepto: "Venta del día", referencia: "", cantidades: { B20A: -12, S1500: -2 }, observaciones: "", modificado: false, abierto: false },
  ], ...extra });

test("fichaje: la planilla muestra el stock actual y los movimientos; la sucursal carga un renglón nuevo", async ({ page }) => {
  const errores = []; page.on("pageerror", (e) => errores.push(e.message));
  const llamadas = await fichaje(page, permisos(), { stock_guardar: { ok: true, id: "s2" } });
  await expect(page.locator("[data-btn-stock]")).toContainText("Stock de la sucursal · KM5");
  await expect(page.locator("[data-btn-stock]")).toContainText("falta hoy");
  await page.click("[data-btn-stock]");
  await expect(page.locator("[data-stock-sucursal]")).toHaveText("KM5");
  // como la planilla: STOCK ACTUAL arriba, una columna por producto, renglón por movimiento
  await expect(page.locator("[data-stock-planilla] thead th")).toHaveText(["DÍA/MES", "MERCADERÍA", ...PRODUCTOS, ""]);
  await expect(page.locator('[data-stock-actual="B20A"]')).toHaveText("75");
  await expect(page.locator('[data-stock-actual="S1500"]')).toHaveText("-2");
  await expect(page.locator("[data-stock-carga]")).toHaveCount(2);
  await expect(page.locator("[data-stock-carga]").first()).toContainText("RTO9562");
  await expect(page.locator("[data-stock-carga]").nth(1)).toContainText("-12");
  // sin el tilde: solo hoy, y los días cerrados no se tocan; el ajuste (solo autorizados) no aparece
  await expect(page.locator("[data-stock-fecha] option")).toHaveCount(1);
  await expect(page.locator("[data-stock-concepto] option")).toHaveText(["Venta del día", "Remito de descarga", "Cambio de envase"]);
  await expect(page.locator("[data-stock-nueva] input[data-prod]")).toHaveCount(4);
  await expect(page.locator("[data-stock-carga]").first()).toContainText("🔒");
  await expect(page.locator("[data-stock-carga]").first().getByText("Anular")).toHaveCount(0);
  await page.click("[data-stock-guardar]");
  await expect(page.locator("[data-stock-msg]")).toContainText("ninguna cantidad");
  await page.fill('[data-prod="B20A"]', "1x");
  await page.click("[data-stock-guardar]");
  await expect(page.locator("[data-stock-msg]")).toContainText("Revisá B20A");
  await page.fill('[data-prod="B20A"]', "120");
  await page.fill('[data-prod="S1500"]', "1.200");
  await page.selectOption("[data-stock-concepto]", "Remito de descarga");
  await expect(page.locator("[data-stock-signo]")).toContainText("Entra");
  await page.click("[data-stock-guardar]");
  await expect(page.locator("[data-stock-msg]")).toContainText("referencia");
  await page.fill("[data-stock-ref]", "RTO 1042253");
  await page.click("[data-stock-guardar]");
  await expect(page.locator("[data-stock-msg]")).toContainText("Guardado");
  const g = llamadas.filter((x) => x[0] === "stock_guardar").map((x) => x[1]);
  expect(g).toEqual([{ p_legajo: 397, p_pin: "1234", p_id: null, p_fecha: HOY, p_concepto: "Remito de descarga", p_referencia: "RTO 1042253", p_cantidades: { B20A: 120, S1500: 1200 }, p_obs: "", p_motivo: "" }]);
  expect(errores).toEqual([]);
});

test("fichaje: quien corrige días cerrados elige cualquier fecha y tiene que poner el motivo", async ({ page }) => {
  const llamadas = await fichaje(page, permisos({ corrige: true }), { stock_guardar: { ok: true, id: "s1" } });
  await page.click("[data-btn-stock]");
  await expect(page.locator("[data-stock-concepto] option")).toHaveCount(4);     // ve el ajuste de inventario
  await page.locator("[data-stock-carga]").first().getByText("✎").click();
  await expect(page.locator('[data-stock-nueva] [data-prod="B20A"]')).toHaveValue("40");
  await expect(page.locator("[data-stock-ref]")).toHaveValue("RTO9562");
  await page.fill('[data-prod="B20A"]', "45");
  await page.click("[data-stock-guardar]");
  await expect(page.locator("[data-stock-msg]")).toContainText("contá el motivo");
  await page.fill("[data-stock-motivo]", "Se contó mal");
  await page.click("[data-stock-guardar]");
  await expect(page.locator("[data-stock-msg]")).toContainText("Movimiento corregido");
  const g = llamadas.filter((x) => x[0] === "stock_guardar").map((x) => x[1]).pop();
  expect(g).toMatchObject({ p_id: "s1", p_fecha: dias(-3), p_concepto: "Remito de descarga", p_referencia: "RTO9562", p_cantidades: { B20A: 45 }, p_motivo: "Se contó mal" });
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
    stock_listas: [{ id: "productos", valores: PRODUCTOS }, { id: "movimientos", valores: MOVS }, { id: "sucursales", valores: ["KM5", "KM8", "Caleta Olivia"] }],
    stock_cargas: [
      { id: "a1", sucursal: "KM5", fecha: HOY, concepto: "Remito de descarga", referencia: "RTO9562", cantidades: { B20A: 100, S1500: 20 }, observaciones: "", creado_en: new Date().toISOString(), creado_por: "Legajo 397 · Nogues, Sergio", historial: [] },
      { id: "a2", sucursal: "KM5", fecha: HOY, concepto: "Venta del día", referencia: "", cantidades: { B20A: -30 }, observaciones: "", creado_en: new Date(Date.now() + 1000).toISOString(), creado_por: "Legajo 397 · Nogues, Sergio", historial: [] },
      { id: "a3", sucursal: "KM5", fecha: HOY, concepto: "Venta del día", referencia: "", cantidades: { DFC: -2 }, creado_en: new Date().toISOString(), creado_por: "x", historial: [], anulado_en: new Date().toISOString(), anulado_por: "x", motivo_anulacion: "repetida" },
    ],
    __rpc: { stock_guardar_gestion: { ok: true, id: "a1" }, stock_anular_gestion: { ok: true },
      stock_saldos: { ok: true, saldos: [{ sucursal: "EEUU", cantidades: { B20A: 8 }, ultima: "2026-07-31", movimientos: 312 }, { sucursal: "KM5", cantidades: { B20A: 70, S1500: 20 }, ultima: HOY, movimientos: 2 }, { sucursal: "KM8", cantidades: { B20A: 50, DFC: -1 }, ultima: dias(-1), movimientos: 9 }] },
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

test("Gestión: stock general, planilla por sucursal, renglón nuevo y corrección con historial", async ({ page }) => {
  const errores = await entrarGestion(page, "admin@anafer.test");
  await expect(page.locator("#stk-hoy")).toContainText("✓ KM5");
  await expect(page.locator("#stk-hoy .stk-chip.falta")).toHaveText(["· KM8", "· Caleta Olivia"]);
  // stock general: una fila por sucursal (también las que ya no están en la lista, como EEUU) y totales
  await expect(page.locator("#stk-tabla tbody tr")).toHaveCount(4);
  await expect(page.locator('#stk-tabla tr[data-suc="KM8"]')).toContainText("-1");
  await expect(page.locator("#stk-tabla tfoot")).toContainText("128");
  // abrir la planilla de KM5
  await page.locator('#stk-tabla tr[data-suc="KM5"]').click();
  await expect(page.locator("#stk-f-suc")).toHaveValue("KM5");
  await expect(page.locator("#stk-tabla thead tr").nth(1).locator("th")).toHaveText(["DÍA/MES", "MERCADERÍA", ...PRODUCTOS, "Cargó", ""]);
  await expect(page.locator('#stk-tabla [data-stock-actual="B20A"]')).toHaveText("70");
  await expect(page.locator("#stk-tabla tbody tr[data-id]")).toHaveCount(2);         // la anulada no se ve
  await expect(page.locator('#stk-tabla tr[data-id="a1"]')).toContainText("RTO9562");
  await expect(page.locator("#stk-tabla tfoot")).toContainText("Movimiento del mes");
  await page.check("#stk-f-anul");
  await expect(page.locator("#stk-tabla tbody tr[data-id]")).toHaveCount(3);
  await page.uncheck("#stk-f-anul");
  // renglón nuevo
  await page.selectOption("#stk-n-tipo", "Venta del día");
  await page.fill('#stk-tabla tr.stk-nueva [data-prod="B20A"]', "25");
  await page.click("#stk-n-guardar");
  await expect.poll(async () => (await escrituras(page, "__rpc")).filter((x) => x[1] === "stock_guardar_gestion").map((x) => x[2]).pop())
    .toEqual({ p_id: null, p_sucursal: "KM5", p_fecha: HOY, p_concepto: "Venta del día", p_referencia: "", p_cantidades: { B20A: 25 }, p_obs: "", p_motivo: "" });
  // corregir
  await page.locator('#stk-tabla tr[data-id="a1"] td.sticky').click();
  await expect(page.locator('#stkm-grid [data-prod="B20A"]')).toHaveValue("100");
  await expect(page.locator("#stkm-ref")).toHaveValue("RTO9562");
  await expect(page.locator("#stkm-motivo-f")).toBeHidden();           // el día está abierto
  await page.fill("#stkm-fecha", dias(-5));                            // a un día cerrado: pide motivo
  await expect(page.locator("#stkm-motivo-f")).toBeVisible();
  await page.fill('#stkm-grid [data-prod="B20A"]', "110");
  await page.click("#stkm-save");
  await expect(page.locator("#stkm-msg")).toContainText("motivo");
  await page.fill("#stkm-motivo", "Era del lunes");
  await page.click("#stkm-save");
  await expect(page.locator("#stk-overlay")).not.toHaveClass(/show/);
  const rpc = (await escrituras(page, "__rpc")).filter((x) => x[1] === "stock_guardar_gestion").map((x) => x[2]).pop();
  expect(rpc).toEqual({ p_id: "a1", p_sucursal: "KM5", p_fecha: dias(-5), p_concepto: "Remito de descarga", p_referencia: "RTO9562", p_cantidades: { B20A: 110, S1500: 20 }, p_obs: "", p_motivo: "Era del lunes" });
  // personal
  await page.click("#stk-personal-btn");
  await expect(page.locator("#stkp-lista tr[data-leg]")).toHaveCount(2);
  await page.locator('#stkp-lista tr[data-leg="400"] .stkp-suc').selectOption("Caleta Olivia");
  await page.locator('#stkp-lista tr[data-leg="400"] .stkp-cor').check();
  await expect.poll(async () => (await escrituras(page, "__rpc")).filter((x) => x[1] === "stock_set_personal").map((x) => x[2]).pop())
    .toEqual({ p_legajo: 400, p_carga: true, p_sucursal: "Caleta Olivia", p_corrige: true });
  // listas: los tipos de movimiento se editan en texto
  await page.click("#stkp-cancel");
  await page.click("#stk-listas-btn");
  await expect(page.locator("#stkl-movimientos")).toHaveValue(/Remito de descarga \| entra \| Nº de remito/);
  await page.fill("#stkl-movimientos", "Venta del día | sale\nRemito de descarga | entra | Nº de remito\nAjuste | ± | Motivo | autorizado");
  await page.click("#stkl-save");
  const listas = (await escrituras(page, "stock_listas")).filter((x) => x[3][0][1] === "movimientos").pop();
  expect(listas[2].valores).toEqual([
    { nombre: "Venta del día", signo: "-", ref: false, ayuda: "Opcional" },
    { nombre: "Remito de descarga", signo: "+", ref: true, ayuda: "Nº de remito" },
    { nombre: "Ajuste", signo: "±", ref: true, ayuda: "Motivo", autorizado: true },
  ]);
  expect(errores).toEqual([]);
});

test("Gestión: con permiso Ver se mira pero no se corrige", async ({ page }) => {
  const errores = await entrarGestion(page, "logistica@anafer.test");
  await expect(page.locator("#stk-personal-btn")).toBeHidden();
  await page.selectOption("#stk-f-suc", "KM5");
  await expect(page.locator("#stk-tabla tr.stk-nueva")).toHaveCount(0);
  await expect(page.locator("#stk-carga-pie")).toBeHidden();
  await page.locator('#stk-tabla tr[data-id="a2"] td.sticky').click();
  await expect(page.locator("#stkm-save")).toBeHidden();
  await expect(page.locator('#stkm-grid [data-prod="B20A"]')).toBeDisabled();
  expect(errores).toEqual([]);
});

test("fichaje: desde el ingreso, \"Cargar stock de la sucursal\" entra directo a la planilla", async ({ page }) => {
  const llamadas = await fichaje(page, permisos(), {}, { sinEntrar: true });
  await page.goto("/fichaje/");
  await page.getByPlaceholder("Legajo").fill("397");
  await page.getByPlaceholder("PIN").first().fill("1234");
  await page.click("[data-login-stock]");
  await expect(page.locator("[data-stock-sucursal]")).toHaveText("KM5");
  await expect(page.locator("[data-stock-planilla]")).toBeVisible();
  expect(llamadas.some((x) => x[0] === "stock_mis_permisos")).toBe(true);
});

test("fichaje: con el link ?ir=stock y sin sucursal asignada, avisa y queda en el fichaje", async ({ page }) => {
  await fichaje(page, { ok: true, carga: false }, {}, { sinEntrar: true });
  await page.goto("/fichaje/?ir=stock");
  await expect(page.getByRole("heading", { name: "Stock de la sucursal" })).toBeVisible();
  await page.getByPlaceholder("Legajo").fill("397");
  await page.getByPlaceholder("PIN").first().fill("1234");
  await page.getByPlaceholder("PIN").first().press("Enter");
  await expect(page.getByText("No cargás el stock de ninguna sucursal")).toBeVisible();
  await expect(page.locator("[data-btn-stock]")).toHaveCount(0);
});

test("Gestión: reposición con 3 días de venta, mínimo fijo, armar envío y recibirlo", async ({ page }) => {
  const db = datos({
    stock_listas: [{ id: "productos", valores: PRODUCTOS }, { id: "movimientos", valores: MOVS }, { id: "sucursales", valores: ["KM5", "KM8"] }, { id: "reposicion", valores: { dias: 3, manual: {} } }],
    stock_envios: [{ id: "e1", numero: 7, sucursal: "KM8", fecha: HOY, cantidades: { DFC: 4 }, estado: "enviado", observaciones: "" }],
  });
  db.__rpc = { ...db.__rpc,
    stock_saldos: { ok: true, saldos: [{ sucursal: "KM5", cantidades: { B20A: 10, S1500: 40, DFC: 1 }, ultima: HOY }, { sucursal: "KM8", cantidades: { B20A: 200 }, ultima: dias(-4) }] },
    stock_consumo: { ok: true, consumo: [{ sucursal: "KM5", dias: 28, ultima: HOY, ventas: { B20A: 560, S1500: 280 } }, { sucursal: "KM8", dias: 28, ultima: dias(-4), ventas: { B20A: 280 } }] },
    stock_envio_crear: { ok: true, id: "e2", numero: 8 }, stock_envio_recibir_gestion: { ok: true } };
  await abrirGestion(page, db, { email: "admin@anafer.test" });
  const errores = []; page.on("pageerror", (e) => errores.push(e.message));
  const card = page.locator("#home-grid .area-card", { hasText: "Logística" }); if (await card.count()) await card.click();
  await page.click("#tab-stock");
  await page.click("#stk-repo-btn");
  await expect(page.locator("#rep-tabla")).toBeVisible();
  // KM5 B20A: vende 20/día, mínimo 60, stock 10 → 50 a reponer y en rojo (le alcanza 0,5 días). S1500: 10/día, mín 30, stock 40 → OK (no se muestra)
  const b20 = page.locator('#rep-tabla tr[data-rep="KM5|B20A"]');
  await expect(b20).toContainText("60"); await expect(b20).toContainText("50"); await expect(b20).toContainText("Bajo");
  await expect(page.locator('#rep-tabla tr[data-rep="KM5|S1500"]')).toHaveCount(0);
  await expect(page.locator('#rep-tabla tr[data-rep-suc="KM8"]')).toHaveCount(0);           // KM8 está cubierta
  await page.selectOption("#rep-filtro", "todo");
  await expect(page.locator('#rep-tabla tr[data-rep-suc="KM8"]')).toContainText("no carga hace 4 días");
  await expect(page.locator('#rep-tabla tr[data-rep="KM8|DFC"]')).toContainText("4");        // en camino
  // DFC casi no rota (no aparece como "a reponer"): mínimo fijo 5 → 4 a reponer
  await page.fill('[data-man="KM5|DFC"]', "5"); await page.locator('[data-man="KM5|DFC"]').press("Tab");
  await page.selectOption("#rep-filtro", "reponer");
  await expect.poll(async () => (await escrituras(page, "stock_listas")).filter((x) => x[3][0][1] === "reposicion").map((x) => x[2].valores).pop()).toEqual({ dias: 3, manual: { "KM5|DFC": 5 } });
  await expect(page.locator('#rep-tabla tr[data-rep="KM5|DFC"]')).toContainText("4");
  // armar envío: viene completado con lo que hay que reponer
  await page.locator('[data-armar="KM5"]').click();
  await expect(page.locator('#stke-grid [data-prod="B20A"]')).toHaveValue("50");
  await expect(page.locator('#stke-grid [data-prod="DFC"]')).toHaveValue("4");
  await page.fill('#stke-grid [data-prod="B20A"]', "48");
  const popup = page.waitForEvent("popup");
  await page.click("#stke-save");
  const remito = await popup;
  await expect(remito.locator("body")).toContainText("Remito de envío a sucursal");
  await remito.close();
  const crear = (await escrituras(page, "__rpc")).filter((x) => x[1] === "stock_envio_crear").map((x) => x[2]).pop();
  expect(crear).toEqual({ p_sucursal: "KM5", p_cantidades: { B20A: 48, DFC: 4 }, p_obs: "" });
  // recibir desde Gestión el envío en camino de KM8
  await page.locator('[data-recibir="e1"]').click();
  await expect(page.locator('#stke-grid [data-prod="DFC"]')).toHaveValue("4");
  await page.click("#stke-save");
  await expect.poll(async () => (await escrituras(page, "__rpc")).filter((x) => x[1] === "stock_envio_recibir_gestion").map((x) => x[2]).pop())
    .toEqual({ p_id: "e1", p_cantidades: { DFC: 4 }, p_obs: "" });
  expect(errores).toEqual([]);
});

test("fichaje: la sucursal ve el envío en camino y lo recibe (con diferencias)", async ({ page }) => {
  const llamadas = await fichaje(page, permisos(), {
    stock_mis_envios: { ok: true, envios: [{ id: "e9", numero: 9, fecha: HOY, cantidades: { B20A: 300, S1500: 20 }, observaciones: "" }] },
    stock_envio_recibir: { ok: true, diferencias: true },
  });
  await page.click("[data-btn-stock]");
  await expect(page.locator("[data-envio]")).toContainText("Envío Nº 9");
  await page.click("[data-envio-recibir]");
  await expect(page.locator('[data-envio-prod="B20A"]')).toHaveValue("300");
  await page.fill('[data-envio-prod="B20A"]', "290");
  await page.fill("[data-envio-obs]", "faltaron 10");
  await page.click("[data-envio-confirmar]");
  await expect(page.locator("[data-stock-msg]")).toContainText("Envío recibido");
  const r = llamadas.filter((x) => x[0] === "stock_envio_recibir").map((x) => x[1]).pop();
  expect(r).toEqual({ p_legajo: 397, p_pin: "1234", p_id: "e9", p_cantidades: { B20A: 290, S1500: 20 }, p_obs: "faltaron 10" });
});

test("Gestión: autosuma marcando cantidades de una columna (clic, arrastre y Ctrl+clic)", async ({ page }) => {
  const errores = await entrarGestion(page, "admin@anafer.test");
  await page.selectOption("#stk-f-suc", "KM5");
  await expect(page.locator("#stk-suma")).toBeHidden();
  // B20A: a1 = 100, a2 = -30 → arrastrando de una a la otra suma 70
  const c1 = page.locator('#stk-tabla td[data-sel="a1|B20A"]'), c2 = page.locator('#stk-tabla td[data-sel="a2|B20A"]');
  await c1.hover(); await page.mouse.down(); await c2.hover(); await page.mouse.up();
  await expect(page.locator("#stk-suma")).toContainText("B20A 70");
  await expect(page.locator("#stk-suma")).toContainText("2 celdas");
  await expect(page.locator("#stk-overlay")).not.toHaveClass(/show/);   // marcar no abre el movimiento
  // Ctrl+clic suma otra columna aparte
  await page.locator('#stk-tabla td[data-sel="a1|S1500"]').click({ modifiers: ["Control"] });
  await expect(page.locator("#stk-suma")).toContainText("S1500 20");
  await expect(page.locator("#stk-suma")).toContainText("B20A 70");
  // un clic solo vuelve a empezar; Esc limpia
  await c2.click();
  await expect(page.locator("#stk-suma")).toContainText("B20A -30");
  await expect(page.locator("#stk-suma")).not.toContainText("S1500");
  await page.keyboard.press("Escape");
  await expect(page.locator("#stk-suma")).toBeHidden();
  expect(errores).toEqual([]);
});

test("fichaje: tocando cantidades se ve la suma", async ({ page }) => {
  await fichaje(page, permisos());
  await page.click("[data-btn-stock]");
  await page.locator('[data-sel="s1|B20A"]').click();
  await page.locator('[data-sel="s0|B20A"]').click();
  await expect(page.locator("[data-stock-suma]")).toContainText("B20A 28");
  await page.locator('[data-sel="s1|B20A"]').click();
  await expect(page.locator("[data-stock-suma]")).toContainText("B20A -12");
  await page.locator("[data-stock-suma] button").click();
  await expect(page.locator("[data-stock-suma]")).toHaveCount(0);
});
