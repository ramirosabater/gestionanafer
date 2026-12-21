// Tablero Comercial · Atención al cliente: Dispenser FC sale de la facturación
// (productos 32, 36/63 y 37) y, en los meses sin facturación, de la planilla
// importada. Las llamadas del sistema se cargan a mano mes a mes.
import { test, expect } from "@playwright/test";
import { baseDePrueba, abrirGestion } from "../apoyo/gestion.js";

const MENSUAL = [];
for (let mes = 1; mes <= 11; mes++) {
  const real = mes >= 10 ? 100000000 : 0;   // facturación cargada solo en octubre y noviembre
  MENSUAL.push({ anio: 2026, mes, unidad: "Compañía", presu_qty: 0, presu_monto: 90000000, real_qty: 0, real_monto: real });
  MENSUAL.push({ anio: 2026, mes, unidad: "Familia", presu_qty: 0, presu_monto: 50000000, real_qty: 0, real_monto: real / 2 });
}
const PROD = [
  { anio: 2026, mes: 11, unidad: "Familia", producto: "VENTA MAQUINA FRIO CALOR", producto_clave: "VENTA MAQUINA FRIO CALOR", presu_qty: 0, presu_monto: 0, real_qty: 17, real_monto: 5000000 },
  { anio: 2026, mes: 11, unidad: "Empresas", producto: "REPUESTOS MAQ F C", producto_clave: "63", presu_qty: 0, presu_monto: 0, real_qty: 7, real_monto: 300000 },
  { anio: 2026, mes: 11, unidad: "Empresas", producto: "SERVICIO TECNICO / SANEO DE DISPENSER", producto_clave: "x37", presu_qty: 0, presu_monto: 0, real_qty: 10, real_monto: 513900 },
  { anio: 2026, mes: 11, unidad: "Familia", producto: "SODA 1.500 CC.", producto_clave: "03", presu_qty: 0, presu_monto: 0, real_qty: 900, real_monto: 999999 },
];
function atencionInicial() {
  return [
    { periodo: "2026-01-01", dfc_venta: 8, dfc_repuestos: 52, dfc_servicios: 1, dfc_total: 1930510, pedido_serv_tec: null, ll_dp: 11, ll_rs: 0, ll_bp: 26, ll_npr: 2, ll_pp_llamada: 8, ll_pp_redes: 0, ll_pp_email: 1, ll_pp_wpp: 1031 },
    { periodo: "2026-10-01", dfc_venta: 0, dfc_repuestos: 22, dfc_servicios: 11, dfc_total: 582300, pedido_serv_tec: 59, ll_dp: 4, ll_rs: 1, ll_bp: 20, ll_npr: 13, ll_pp_llamada: 0, ll_pp_redes: 0, ll_pp_email: 0, ll_pp_wpp: 1184 },
    { periodo: "2026-11-01", dfc_venta: 17, dfc_repuestos: 7, dfc_servicios: 10, dfc_total: 5813900, pedido_serv_tec: 42, ll_dp: 6, ll_rs: 1, ll_bp: 17, ll_npr: 12, ll_pp_llamada: 0, ll_pp_redes: 0, ll_pp_email: 0, ll_pp_wpp: 1136 },
  ];
}

async function abrirTablero(page, { sinTabla = false, contactos = [] } = {}) {
  const atencion = atencionInicial(), posts = [];
  const errores = await abrirGestion(page, baseDePrueba(), { email: "admin@anafer.test", ruta: "/comercial-dashboard.html" });
  const json = (r, body, status = 200) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route(/\/rest\/v1\//, async (r) => {
    const u = new URL(r.request().url()), tabla = u.pathname.split("/").pop(), off = +(u.searchParams.get("offset") || 0);
    if (tabla === "comercial_mensual") return json(r, off ? [] : MENSUAL);
    if (tabla === "comercial_producto_mensual") return json(r, off ? [] : PROD);
    if (tabla === "comercial_altas_bajas") return json(r, []);
    if (tabla === "top_clientes") return json(r, []);
    if (tabla === "comercial_contactos") return json(r, off ? [] : contactos);
    if (tabla === "comercial_atencion_mes") {
      if (sinTabla) return json(r, { code: "PGRST205", message: "Could not find the table 'public.comercial_atencion_mes' in the schema cache" }, 404);
      if (r.request().method() === "POST") {
        const body = JSON.parse(r.request().postData()); posts.push({ url: u.search, prefer: r.request().headers()["prefer"], body });
        body.forEach((f) => { const i = atencion.findIndex((x) => x.periodo === f.periodo); if (i >= 0) Object.assign(atencion[i], f); else atencion.push(f); });
        return r.fulfill({ status: 201, body: "" });
      }
      return json(r, atencion);
    }
    return json(r, []);
  });
  await page.reload();
  await page.waitForLoadState("networkidle");
  return { errores, posts };
}

test("Dispenser FC sale de la facturación y, sin facturación, de la planilla; llamadas del sistema por mes", async ({ page }) => {
  const { errores } = await abrirTablero(page);
  const disp = page.locator("#atDisp");
  await expect(disp.locator("tbody tr")).toHaveCount(3);   // ene (planilla), oct y nov (facturación)
  const ene = disp.locator("tbody tr").nth(0), oct = disp.locator("tbody tr").nth(1), nov = disp.locator("tbody tr").nth(2);
  await expect(ene).toContainText("planilla");
  await expect(ene.locator("td").nth(1)).toHaveText("8");
  await expect(ene.locator("td").nth(4)).toContainText("$1.930.510");
  // octubre tiene facturación (sin dispensers): no usa lo de la planilla
  await expect(oct).not.toContainText("planilla");
  await expect(oct.locator("td").nth(2)).toHaveText("0");
  await expect(oct.locator("td").nth(5)).toHaveText("59");
  // noviembre: de la facturación (por descripción, por código 63 y por nombre del 37); la soda no cuenta
  await expect(nov.locator("td").nth(1)).toHaveText("17");
  await expect(nov.locator("td").nth(2)).toHaveText("7");
  await expect(nov.locator("td").nth(3)).toHaveText("10");
  await expect(nov.locator("td").nth(4)).toContainText("$5.813.900");
  await expect(disp.locator("tfoot")).toContainText("25");
  await expect(page.locator("#atDispSub")).toContainText("según facturación y planilla");
  // llamadas: total por mes y del período
  const llam = page.locator("#atLlam");
  await expect(llam.locator("tbody tr")).toHaveCount(3);
  await expect(llam.locator("tbody tr").nth(0).locator("td").last()).toContainText("1.079");
  await expect(llam.locator("tfoot td").last()).toHaveText("3.473");
  // filtro por unidad: Familia solo ve lo de Familia y no usa la planilla
  await page.selectOption("#unidad", "Familia");
  await expect(disp.locator("tbody tr")).toHaveCount(2);
  await expect(disp.locator("tfoot td").nth(1)).toHaveText("17");
  await expect(disp.locator("tfoot td").nth(2)).toHaveText("0");
  // filtro de meses
  await page.selectOption("#unidad", "Compañía");
  await page.selectOption("#mesDesde", "10");
  await expect(llam.locator("tbody tr")).toHaveCount(1);
  expect(errores).toEqual([]);
});

test("✎ Cargar mes: guarda las llamadas y el pedido de servicio técnico del mes y actualiza el cuadro", async ({ page }) => {
  const { errores, posts } = await abrirTablero(page);
  await page.click("#atCargar");
  await expect(page.locator("#atOverlay")).toBeVisible();
  // por defecto el mes pasado, con lo que ya tenía cargado
  await expect(page.locator("#atMes")).toHaveValue(/-\d\d-01$/);
  await page.selectOption("#atMes", "2026-11-01");
  await expect(page.locator("#at_ll_pp_wpp")).toHaveValue("1136");
  await expect(page.locator("#atTotal")).toHaveText("1.172");
  await page.fill("#at_ll_dp", "9");
  await expect(page.locator("#atTotal")).toHaveText("1.175");
  await page.fill("#at_pedido_serv_tec", "4x");
  await page.click("#atGuardar");
  await expect(page.locator("#atMsg")).toContainText("número entero");
  await page.fill("#at_pedido_serv_tec", "45");
  await page.click("#atGuardar");
  await expect(page.locator("#atOverlay")).toBeHidden();
  await expect(page.locator("#atAviso")).toContainText("Guardado noviembre 2026");
  expect(posts).toHaveLength(1);
  expect(posts[0].url).toContain("on_conflict=periodo");
  expect(posts[0].prefer).toContain("merge-duplicates");
  expect(posts[0].body[0]).toMatchObject({ periodo: "2026-11-01", ll_dp: 9, pedido_serv_tec: 45, ll_pp_wpp: 1136 });
  expect(posts[0].body[0]).not.toHaveProperty("dfc_total");   // lo de la planilla no se toca
  await expect(page.locator("#atLlam tbody tr").nth(2).locator("td").nth(1)).toHaveText("9");
  await expect(page.locator("#atDisp tbody tr").nth(2).locator("td").nth(5)).toHaveText("45");
  expect(errores).toEqual([]);
});

test("si falta crear la tabla en Supabase, lo dice y el resto del tablero sigue andando", async ({ page }) => {
  const { errores } = await abrirTablero(page, { sinTabla: true });
  await expect(page.locator("#atLlam")).toContainText("comercial-atencion.sql");
  await expect(page.locator("#atDisp tbody tr")).toHaveCount(2);   // oct y nov de la facturación igual se ven
  await expect(page.locator("#kpis .kpi").first()).toBeVisible();
  expect(errores).toEqual([]);
});

test("Llamadas del sistema: los meses con registro de contactos salen solos (DP, RS, BP, NPR, PP)", async ({ page }) => {
  const c = (dia, x) => ({ fecha: "2026-11-" + dia + "T13:00:00Z", ...x });
  const { errores } = await abrirTablero(page, { contactos: [
    c("03", { tipo: "reclamo", motivo: "No pasó el repartidor" }), c("04", { tipo: "reclamo", motivo: "Pinchado", reclamo_id: "r1" }),
    c("05", { tipo: "reclamo", motivo: "MG: cloro", reclamo_id: "r2" }), c("05", { tipo: "reclamo", motivo: "EE: insecto", reclamo_id: "r3" }),
    c("06", { tipo: "reclamo", motivo: "Demora en la entrega" }), c("06", { tipo: "pedido", canal: "whatsapp" }), c("07", { tipo: "pedido", canal: "llamada" }),
    c("08", { tipo: "consulta", canal: "llamada" }), c("09", { tipo: "servicio", canal: "llamada" }),
  ] });
  const llam = page.locator("#atLlam");
  const nov = llam.locator("tbody tr").nth(2);
  await expect(nov).toContainText("registro");
  // DP RS BP NPR PPllamada PPredes PPemail PPwpp Total
  await expect(nov.locator("td")).toHaveText([/Nov/, "2", "1", "1", "1", "1", "0", "0", "1", "7"]);
  await expect(llam.locator("tbody tr").nth(0)).not.toContainText("registro");   // enero: carga manual
  await expect(page.locator("#atLlamSub")).toContainText("registro de contactos y carga manual");
  await expect(llam.locator(".at-ref")).toContainText("DP disconformidad producto · RS reclamo servicio · BP bidón pinchado · NPR no pasó repartidor");
  await expect(llam.locator("thead th").nth(1)).toHaveAttribute("title", "Disconformidad producto");
  // pedidos de servicio técnico de noviembre: del registro
  await expect(page.locator("#atDisp tbody tr").nth(2).locator("td").nth(5)).toContainText("1");
  expect(errores).toEqual([]);
});
