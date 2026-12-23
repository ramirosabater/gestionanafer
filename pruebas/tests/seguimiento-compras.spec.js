// Seguimiento de compras: solicitud del sector → orden de compra → recepciones
// (parcial y total) → tablero. Datos inventados.
import { test, expect } from "@playwright/test";
import { baseDePrueba, abrirGestion, escrituras } from "../apoyo/gestion.js";
import { datosCompras, FACTURAS } from "../apoyo/datos-compras.js";

const ARTS = [
  { id: "a_g", codigo: "00001", descripcion: "Guantes de nitrilo", unidad: "Caja", categoria: "Seguridad", activo: true, proveedores: ["bien"] },
  { id: "a_c", codigo: "00002", descripcion: "Correa A-42", unidad: "Unidad", categoria: "Repuestos", activo: true, proveedores: [] },
];
// Lo último que se le pagó a Ferretería: guantes 1.500 y correa 8.000 (sale el precio de la OC)
const F_PRECIOS = { id: "fp", proveedor_id: "bien", numero: "B-00", fecha: "2026-09-01", monto: 1, estado: "pagada",
  articulos: [{ articulo_id: "a_g", cantidad: 1, precio: 1500, importe: 1500 }, { articulo_id: "a_c", cantidad: 1, precio: 8000, importe: 8000 }] };
const conArticulos = (extra = {}) => ({ ...datosCompras({ articulos: ARTS, facturas: [...FACTURAS, F_PRECIOS] }), ...extra });

const ultima = async (page, tabla) => (await escrituras(page, tabla)).map((x) => x[2]);
const OCULTO = { grid: "oculta", branches: "oculta", company: "oculta", occasional: "oculta", day: "oculta", dashboard: "oculta",
  compras: "oculta", pagos: "oculta", tesoreria: "oculta", comercial: "oculta", rrhh: "oculta" };

function conJefe(db) {
  db.__cuentas["jefe@anafer.test"] = "clave123";
  db.app_config[0].roles.push({ id: "jefe", nombre: "Jefe de sector", manageAccess: false, permisos: { ...OCULTO, solicitudes: "editar" } });
  db.usuarios.push({ email: "jefe@anafer.test", activo: true, perfil: "jefe" });
  return db;
}
const SOL = {
  id: "sol_1", numero: 1, fecha: "2026-10-01", sector: "Mantenimiento", solicitante: "jefe@anafer.test", necesaria_para: "2099-12-31", urgente: false,
  motivo: "Sopladora 2", estado: "pendiente", notas_compras: "", gestiona: "", anulado_en: null,
  items: [
    { id: "it_a", articulo_id: "a_g", descripcion: "Guantes de nitrilo", cantidad: 10, unidad: "Caja", proveedor_id: "", precio: 0, oc_id: "" },
    { id: "it_b", articulo_id: "a_c", descripcion: "Correa A-42", cantidad: 4, unidad: "Unidad", proveedor_id: "", precio: 0, oc_id: "" },
  ],
};

test("el jefe de sector carga su solicitud con su usuario y solo ve Solicitudes", async ({ page }) => {
  const errores = await abrirGestion(page, conJefe(baseDePrueba(conArticulos({ solicitudes_compra: [], recepciones: [] }))), { email: "jefe@anafer.test" });
  await expect(page.locator("#tab-solicitudes")).toBeVisible().catch(async () => { await page.getByText("Administración").first().click(); });
  await expect(page.locator("#view-solicitudes")).toBeVisible();
  await expect(page.locator("#tab-compras")).toBeHidden();
  await expect(page.locator("#sc-f-mias")).toBeChecked();
  await page.click("#sc-nueva");
  await expect(page.locator("#sol-compras")).toBeHidden();
  await page.click("#sol-save");
  await expect(page.locator("#toast")).toContainText("sector");
  await page.selectOption("#sol-sector", "Mantenimiento");
  await page.fill("#sol-para", "2026-11-20");
  await page.check("#sol-urgente");
  const filas = page.locator("#sol-items tbody tr");
  // se elige de la base de artículos (no hay campo libre ni precio)
  await expect(filas.nth(0).locator("input.i-desc")).toHaveCount(0);
  await expect(page.locator("#sol-items")).not.toContainText("Precio");
  await filas.nth(0).locator("select.i-desc").selectOption("a_g");
  await expect(page.locator("#sol-items tbody tr").nth(0).locator(".u-fija")).toHaveText("Caja");
  await filas.nth(0).locator(".i-cant").fill("10");
  await filas.nth(0).locator(".i-cant").dispatchEvent("change");
  await page.click("#sol-add");
  await filas.nth(1).locator("select.i-desc").selectOption("a_c");
  // algo suelto que no está en la base: "Otro" y se escribe a mano
  await page.click("#sol-add");
  await filas.nth(2).locator("select.i-desc").selectOption("__otro");
  await page.click("#sol-save");
  await expect(page.locator("#toast")).toContainText("Escribí qué se necesita");
  await filas.nth(2).locator(".i-texto").fill("Lamparitas LED 9W");
  await filas.nth(2).locator(".i-texto").dispatchEvent("change");
  await filas.nth(2).locator(".i-cant").fill("2");
  await filas.nth(2).locator(".i-cant").dispatchEvent("change");
  await filas.nth(1).locator(".i-cant").fill("4");
  await filas.nth(1).locator(".i-cant").dispatchEvent("change");
  await page.fill("#sol-motivo", "Se cortó la correa de la sopladora 2");
  await page.click("#sol-save");
  await expect(page.locator("#sol-overlay")).not.toHaveClass(/show/);
  const s = (await ultima(page, "solicitudes_compra")).pop();
  expect([s.numero, s.sector, s.solicitante, s.urgente, s.estado, s.necesaria_para]).toEqual([1, "Mantenimiento", "jefe@anafer.test", true, "pendiente", "2026-11-20"]);
  expect(s.items.map((i) => [i.articulo_id, i.descripcion, i.cantidad, i.unidad])).toEqual([["a_g", "Guantes de nitrilo", 10, "Caja"], ["a_c", "Correa A-42", 4, "Unidad"], ["", "Lamparitas LED 9W", 2, "Unidad"]]);
  await expect(page.locator("#sc-body")).toContainText("SC-0001");
  await expect(page.locator("#sc-body")).toContainText("Pendiente");
  expect(errores).toEqual([]);
});

test("Compras genera la orden desde la solicitud, recibe en dos veces y queda entregada", async ({ page }) => {
  const errores = await abrirGestion(page, baseDePrueba(conArticulos({ solicitudes_compra: [SOL], recepciones: [] })), { email: "compras@anafer.test" });
  await page.click("#tab-solicitudes");
  await page.click('#subtabs-solicitudes .stabbtn[data-sub="solicitudes"]');
  await expect(page.locator("#sc-f-mias")).not.toBeChecked();
  await page.locator("#sc-body tr", { hasText: "SC-0001" }).click();
  await expect(page.locator("#sol-compras")).toBeVisible();
  const filas = page.locator("#sol-items tbody tr");
  for (const i of [0, 1]) {
    await filas.nth(i).locator(".i-prov").fill("Ferretería SA");
    await filas.nth(i).locator(".i-prov").dispatchEvent("change");
  }
  await page.selectOption("#sol-estado-sel", "cotizando");
  await page.fill("#sol-entrega", "2099-11-15");
  await page.click("#sol-generar-oc");
  await expect(page.locator("#toast")).toContainText("OC-0001");
  const oc = (await ultima(page, "ordenes_compra")).pop();
  expect([oc.proveedor_id, oc.monto, oc.estado, oc.entrega_prevista]).toEqual(["bien", 47000, "aprobada", "2099-11-15"]);
  expect(oc.items.map((i) => [i.item_id, i.cantidad, i.solicitud_id])).toEqual([["it_a", 10, "sol_1"], ["it_b", 4, "sol_1"]]);
  let s = (await ultima(page, "solicitudes_compra")).pop();
  expect(s.items.map((i) => i.oc_id)).toEqual(["oc_1", "oc_1"]);
  expect(s.gestiona).toBe("compras@anafer.test");
  await expect(page.locator("#sol-estado")).toContainText("Comprada");
  await page.click("#sol-cancel");

  // 1ª recepción: llegan los guantes y 2 de las 4 correas
  await page.click('#subtabs-solicitudes .stabbtn[data-sub="recepciones"]');
  await page.click("#rc-nueva");
  await page.selectOption("#rec-oc", "oc_1");
  const rf = page.locator("#rec-items tbody tr");
  await expect(rf.nth(1).locator(".r-cant")).toHaveValue("4");
  await rf.nth(1).locator(".r-cant").fill("2");
  await expect(page.locator("#rec-resumen")).toContainText("falta 2 Correa A-42");
  await page.fill("#rec-remito", "0001-00000077");
  await page.click("#rec-save");
  await expect(page.locator("#rec-overlay")).not.toHaveClass(/show/);
  const r1 = (await ultima(page, "recepciones")).pop();
  expect([r1.numero, r1.oc_id, r1.remito, r1.con_diferencias, r1.cierra]).toEqual([1, "oc_1", "0001-00000077", false, false]);
  expect(r1.items.map((x) => [x.item_id, x.recibido])).toEqual([["it_a", 10], ["it_b", 2]]);
  expect((await ultima(page, "ordenes_compra")).length).toBe(1); // la OC sigue Aprobada (parcial)
  await page.click('#subtabs-solicitudes .stabbtn[data-sub="solicitudes"]');
  await page.selectOption("#sc-f-estado", "");
  await expect(page.locator("#sc-body tr", { hasText: "SC-0001" })).toContainText("Recibida parcial");

  // 2ª recepción desde la orden de compra: llega el resto → OC Recibida y solicitud Entregada
  await page.click("#tab-compras");
  await page.click('#subtabs-compras .stabbtn[data-sub="ocs"]');
  await expect(page.locator("#oc-body tr", { hasText: "OC-0001" })).toContainText("recepción parcial");
  await page.locator("#oc-body tr", { hasText: "OC-0001" }).click();
  await expect(page.locator("#ocm-recepciones")).toContainText("2 de 4");
  await page.click("#ocm-recibir");
  await expect(page.locator("#rec-overlay")).toHaveClass(/show/);
  await expect(page.locator("#rec-items tbody tr").nth(0).locator(".r-cant")).toHaveValue("0");
  await expect(page.locator("#rec-items tbody tr").nth(1).locator(".r-cant")).toHaveValue("2");
  await page.click("#rec-save");
  await expect(page.locator("#toast")).toContainText("quedó recibida");
  const oc2 = (await ultima(page, "ordenes_compra")).pop();
  expect(oc2.estado).toBe("recibida");
  await page.click('#subtabs-solicitudes .stabbtn[data-sub="solicitudes"]');
  await expect(page.locator("#sc-body tr", { hasText: "SC-0001" })).toContainText("Entregada");
  // Tablero: recibido y todavía sin factura
  await page.click('#subtabs-solicitudes .stabbtn[data-sub="seguimiento"]');
  await expect(page.locator("#sg-kpis .kpi-tile", { hasText: "Recibido sin factura" })).toContainText("1");
  await expect(page.locator("#sg-sin-factura")).toContainText("OC-0001");
  expect(errores).toEqual([]);
});

test("tablero: demoradas, facturado sin recepción y diferencias; exporta RG-0708", async ({ page }) => {
  const OC = { id: "oc_7", numero: 7, proveedor_id: "bien", fecha: "2026-09-20", descripcion: "SC-0002", monto: 10000, estado: "aprobada",
    items: [{ item_id: "it_x", solicitud_id: "sol_2", descripcion: "Tornillos", cantidad: 100, unidad: "Unidad", precio: 100 }], entrega_prevista: "2026-09-30" };
  const OC8 = { id: "oc_8", numero: 8, proveedor_id: "serv", fecha: "2026-10-02", descripcion: "SC-0003", monto: 5000, estado: "aprobada",
    items: [{ item_id: "it_y", solicitud_id: "sol_3", descripcion: "Pintura", cantidad: 2, unidad: "Litro", precio: 2500 }] };
  const sol2 = { ...SOL, id: "sol_2", numero: 2, sector: "Producción", necesaria_para: "2026-09-25", items: [{ id: "it_x", descripcion: "Tornillos", cantidad: 100, unidad: "Unidad", proveedor_id: "bien", precio: 100, oc_id: "oc_7" }] };
  const sol3 = { ...SOL, id: "sol_3", numero: 3, sector: "Calidad", necesaria_para: "2099-01-01", items: [{ id: "it_y", descripcion: "Pintura", cantidad: 2, unidad: "Litro", proveedor_id: "serv", precio: 2500, oc_id: "oc_8" }] };
  const REC = { id: "rec_1", numero: 1, fecha: "2026-10-05", oc_id: "oc_8", proveedor_id: "serv", remito: "R-1", items: [{ item_id: "it_y", descripcion: "Pintura", pedido: 2, recibido: 3 }],
    con_diferencias: true, cierra: false, observaciones: "Vino una lata de más", anulado_en: null, archivos: [] };
  const F7 = { id: "f7", proveedor_id: "bien", numero: "B-77", fecha: "2026-10-03", monto: 12100, estado: "pendiente", oc_id: "oc_7" };
  const errores = await abrirGestion(page, baseDePrueba({ ...datosCompras({ ordenes_compra: [OC, OC8], facturas: [F7] }), solicitudes_compra: [SOL, sol2, sol3], recepciones: [REC] }), { email: "compras@anafer.test" });
  await page.click("#tab-solicitudes");
  await page.click('#subtabs-solicitudes .stabbtn[data-sub="solicitudes"]');
  await expect(page.locator("#sc-body tr", { hasText: "SC-0002" })).toContainText("⏰");
  await page.selectOption("#sc-f-estado", "");
  await expect(page.locator("#sc-body tr", { hasText: "SC-0003" })).toContainText("Entregada"); // llegó (de más): completa
  await page.click('#subtabs-solicitudes .stabbtn[data-sub="seguimiento"]');
  await expect(page.locator("#sg-kpis .kpi-tile", { hasText: "Demoradas" })).toContainText("1");
  await expect(page.locator("#sg-demoradas")).toContainText("SC-0002");
  await expect(page.locator("#sg-sin-recepcion")).toContainText("B-77");
  await expect(page.locator("#sg-diferencias")).toContainText("Vino una lata de más");
  await expect(page.locator("#sg-sin-factura")).toContainText("OC-0008");

  await page.click('#subtabs-solicitudes .stabbtn[data-sub="solicitudes"]');
  const [descarga] = await Promise.all([page.waitForEvent("download"), page.click("#sc-exportar")]);
  expect(descarga.suggestedFilename()).toMatch(/^RG-0708 Seguimiento de compras/);
  const txt = (await (await import("node:fs/promises")).readFile(await descarga.path(), "utf8")).replace(/^﻿/, "");
  const lineas = txt.split("\r\n");
  expect(lineas[0]).toBe("FECHA SOLICITUD;NRO SOLICITUD;SECTOR;INSUMO;CANTIDAD;PROVEEDOR;ESTADO;FECHA PEDIDO;FECHA ENTREGA;OBSERVACIONES;FACTURA ASOCIADA;MONTO FINAL");
  expect(lineas).toContain("01/10/2026;2;Producción;Tornillos;100;Ferretería SA;Demorado;20/09/2026;;Sopladora 2;B-77;12100");
  expect(lineas.find((l) => l.includes(";3;Calidad;"))).toContain(";Entregado;02/10/2026;05/10/2026;");
  expect(errores).toEqual([]);
});

test("Compras marca En camino / Demorado con la orden ya hecha, se guarda, y la recepción manda", async ({ page }) => {
  const OC = { id: "oc_7", numero: 7, proveedor_id: "bien", fecha: "2026-09-20", descripcion: "SC-0001", monto: 100, estado: "aprobada",
    items: [{ item_id: "it_a", solicitud_id: "sol_1", descripcion: "Guantes de nitrilo", cantidad: 10, unidad: "Caja", precio: 10 }], entrega_prevista: "2099-01-01" };
  const sol = { ...SOL, estado: "cotizando", items: [{ ...SOL.items[0], proveedor_id: "bien", oc_id: "oc_7" }] };
  const errores = await abrirGestion(page, baseDePrueba({ ...datosCompras({ ordenes_compra: [OC] }), solicitudes_compra: [sol, { ...SOL, id: "sol_2", numero: 2 }], recepciones: [] }), { email: "compras@anafer.test" });
  await page.click("#tab-solicitudes");
  await page.click('#subtabs-solicitudes .stabbtn[data-sub="solicitudes"]');
  const fila = page.locator("#sc-body tr", { hasText: "SC-0001" });
  const sel = page.locator("#sol-estado-sel");
  const marcar = async (v) => { await fila.click(); await sel.selectOption(v); await page.click("#sol-save"); await expect(page.locator("#sol-overlay")).not.toHaveClass(/show/); };
  await expect(fila).toContainText("Comprada");
  await fila.click();
  await expect(sel.locator("option")).toHaveText(["Comprada", "En camino", "Demorado", "Rechazada (no se compra)"]);
  await expect(sel).toHaveValue("auto");
  await page.click("#sol-cancel");
  await marcar("en_camino");
  expect((await ultima(page, "solicitudes_compra")).pop().estado).toBe("en_camino");
  await expect(fila).toContainText("En camino");
  await marcar("demorado");
  await expect(fila).toContainText("Demorado");
  await page.selectOption("#sc-f-estado", "demoradas");
  await expect(page.locator("#sc-body tr")).toHaveCount(1);
  await page.selectOption("#sc-f-estado", "abiertas");
  await fila.click();
  await expect(sel).toHaveValue("demorado");
  await page.click("#sol-cancel");
  await marcar("auto");
  await expect(fila).toContainText("Comprada");
  // sin orden de compra también se puede
  const f2 = page.locator("#sc-body tr", { hasText: "SC-0002" });
  await f2.click();
  await expect(sel.locator("option")).toHaveText(["Pendiente", "Cotizando", "En camino", "Demorado", "Rechazada (no se compra)"]);
  await page.click("#sol-cancel");
  // llega todo: Entregada, aunque estuviera marcada
  await marcar("demorado");
  await page.click('#subtabs-solicitudes .stabbtn[data-sub="recepciones"]');
  await page.click("#rc-nueva");
  await page.selectOption("#rec-oc", "oc_7");
  await page.click("#rec-save");
  await expect(page.locator("#rec-overlay")).not.toHaveClass(/show/);
  await page.click('#subtabs-solicitudes .stabbtn[data-sub="solicitudes"]');
  await page.selectOption("#sc-f-estado", "");
  await expect(fila).toContainText("Entregada");
  await fila.click();
  await expect(sel).toBeDisabled();
  expect(errores).toEqual([]);
});

test("proveedor con varios emails: separados con ; sin espacios, y avisa si uno está mal", async ({ page }) => {
  const errores = await abrirGestion(page, baseDePrueba(datosCompras({})), { email: "compras@anafer.test" });
  await page.click("#tab-compras");
  await page.click('#subtabs-compras .stabbtn[data-sub="proveedores"]');
  await page.click("#new-proveedor-btn");
  await page.fill("#pm-nombre", "Prueba Emails");
  await page.fill("#pm-email", "ventas@prueba.com ; pagos@prueba");
  await page.click("#pm-save");
  await expect(page.locator("#toast")).toContainText('"pagos@prueba" no es válido');
  await expect(page.locator("#proveedor-overlay")).toHaveClass(/show/);
  await page.fill("#pm-email", " ventas@prueba.com ;  pagos@prueba.com.ar; ");
  await page.click("#pm-save");
  await expect(page.locator("#proveedor-overlay")).not.toHaveClass(/show/);
  expect((await ultima(page, "proveedores")).pop().email).toBe("ventas@prueba.com;pagos@prueba.com.ar");
  expect(errores).toEqual([]);
});

test("recepción parcial protegida: lo completo se bloquea, no se pasa de lo que falta y cerrar pide el motivo", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 620 });
  const OC = { id: "oc_2", numero: 2, proveedor_id: "bien", fecha: "2026-09-20", descripcion: "SC-0002", monto: 100, estado: "aprobada",
    items: [{ item_id: "tv", solicitud_id: "sol_2", descripcion: "televisor 40", cantidad: 1, unidad: "Unidad", precio: 1 }, { item_id: "mo", solicitud_id: "sol_2", descripcion: "mouse", cantidad: 3, unidad: "Unidad", precio: 1 }] };
  const rec = (id, numero, item_id, recibido) => ({ id, numero, fecha: "2026-10-01", oc_id: "oc_2", proveedor_id: "bien", remito: "", items: [{ item_id, descripcion: "x", recibido }], con_diferencias: false, cierra: false, archivos: [], anulado_en: null });
  const errores = await abrirGestion(page, baseDePrueba({ ...datosCompras({ ordenes_compra: [OC], facturas: [] }), solicitudes_compra: [], recepciones: [rec("r1", 1, "tv", 1)] }), { email: "compras@anafer.test" });
  await page.click("#tab-compras");
  await page.click('#subtabs-compras .stabbtn[data-sub="ocs"]');
  await page.locator("#oc-body tr", { hasText: "OC-0002" }).click();
  // la ventana de la orden entra entera: título y botones a la vista
  for (const s of ["#ocm-title", "#ocm-cancel", "#ocm-recibir", "#ocm-save"]) await expect(page.locator(s)).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: "test-results/oc.png" });
  await page.click("#ocm-recibir");
  const f = page.locator("#rec-items tbody tr"), cant = (i) => f.nth(i).locator(".r-cant");
  await expect(page.locator("#rec-oc")).toBeDisabled();
  await expect(cant(0)).toBeDisabled();
  await expect(cant(0)).toHaveValue("0");
  await expect(cant(1)).toHaveValue("3");
  await expect(page.locator("#rec-cierra")).toBeDisabled(); // no falta nada
  for (const s of ["#rec-title", "#rec-save"]) await expect(page.locator(s)).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: "test-results/rec.png" });
  // más de lo que falta: no guarda
  await cant(1).fill("4");
  await page.click("#rec-save");
  await expect(page.locator("#toast")).toContainText("falta recibir 3 y pusiste 4");
  await cant(1).fill("-1");
  await page.click("#rec-save");
  await expect(page.locator("#toast")).toContainText("tiene que ser un número");
  // cerrar con faltante pide el motivo
  await cant(1).fill("1");
  await page.check("#rec-cierra");
  await page.click("#rec-save");
  await expect(page.locator("#toast")).toContainText("por qué no va a llegar");
  await page.uncheck("#rec-cierra");
  // tildar diferencias habilita; destildar vuelve a bloquear
  await page.check("#rec-difs");
  await expect(cant(0)).toBeEnabled();
  await cant(0).fill("2");
  await page.uncheck("#rec-difs");
  await expect(cant(0)).toBeDisabled();
  await expect(cant(0)).toHaveValue("0");
  expect(await escrituras(page, "recepciones")).toEqual([]);
  // otra persona cargó una recepción mientras tanto
  await page.evaluate((r) => window.__DB.recepciones.push(r), rec("r2", 2, "mo", 2));
  await page.click("#rec-save");
  await expect(page.locator("#toast")).toContainText("Otra persona");
  await expect(cant(1)).toHaveValue("1");
  await page.click("#rec-save");
  await expect(page.locator("#toast")).toContainText("quedó recibida");
  const r = (await ultima(page, "recepciones")).pop();
  expect(r.items.map((x) => x.recibido)).toEqual([0, 1]);
  expect(errores).toEqual([]);
});

test("Depósito registra lo que llegó (sin ver importes) y Compras le da el visto final", async ({ page, context }) => {
  const OC = { id: "oc_2", numero: 2, proveedor_id: "bien", fecha: "2026-09-20", descripcion: "SC-0001", monto: 98765, estado: "aprobada",
    items: [{ item_id: "it_a", solicitud_id: "sol_1", descripcion: "Guantes de nitrilo", cantidad: 10, unidad: "Caja", precio: 5 }] };
  const sol = { ...SOL, items: [{ ...SOL.items[0], proveedor_id: "bien", oc_id: "oc_2" }] };
  const db = baseDePrueba({ ...datosCompras({ facturas: [] }), solicitudes_compra: [], recepciones: [] });
  db.ordenes_compra = []; db.proveedores = []; // la base no se las muestra a Depósito
  db.__rpc = { ordenes_para_recepcion: [{ id: "oc_2", numero: 2, proveedor_id: "bien", proveedor: "Ferretería SA", fecha: "2026-09-20", descripcion: "SC-0001", estado: "aprobada", items: OC.items, entrega_prevista: null, anulado_en: null }] };
  db.__cuentas["deposito@anafer.test"] = "clave123";
  db.app_config[0].roles.push({ id: "deposito", nombre: "Depósito", manageAccess: false, permisos: { ...OCULTO, solicitudes: "oculta", recepciones: "editar" } });
  db.usuarios.push({ email: "deposito@anafer.test", activo: true, perfil: "deposito" });
  const errores = await abrirGestion(page, db, { email: "deposito@anafer.test" });
  await expect(page.locator("#rc-nueva")).toBeVisible();
  await expect(page.locator("#sc-table")).toBeHidden();
  await expect(page.locator('#subtabs-solicitudes .stabbtn[data-sub="seguimiento"]')).toBeHidden();
  await expect(page.locator("#tab-compras")).toBeHidden();
  await page.click("#rc-nueva");
  await page.selectOption("#rec-oc", "oc_2");
  await expect(page.locator("#rec-oc")).toContainText("Ferretería SA");
  await expect(page.locator("#rec-cierra-box")).toBeHidden();
  await page.locator("#rec-items .r-cant").fill("6");
  await page.click("#rec-save");
  await expect(page.locator("#toast")).toContainText("Compras le tiene que dar el visto final");
  const r = (await ultima(page, "recepciones")).pop();
  expect([r.estado, r.cierra, r.cargado_por, r.visto_por, r.items[0].recibido]).toEqual(["por_confirmar", false, "deposito@anafer.test", undefined, 6]);
  expect(await escrituras(page, "ordenes_compra")).toEqual([]);
  await expect(page.locator("#rc-body")).toContainText("Por confirmar");
  // lo que ya cargó no se puede cargar dos veces, y no puede confirmar ni anular
  await page.click("#rc-nueva");
  await page.selectOption("#rec-oc", "oc_2");
  await expect(page.locator("#rec-items .r-cant")).toHaveValue("4");
  await expect(page.locator("#rec-items")).toContainText("6 por confirmar");
  await page.click("#rec-cancel");
  await page.locator("#rc-body tr").first().click();
  await expect(page.locator("#rec-visto")).toBeHidden();
  await expect(page.locator("#rec-anular")).toBeHidden();
  expect(errores).toEqual([]);

  // Compras
  const p2 = await context.newPage();
  const err2 = await abrirGestion(p2, baseDePrueba({ ...datosCompras({ ordenes_compra: [OC], facturas: [] }), solicitudes_compra: [sol], recepciones: [r] }), { email: "compras@anafer.test" });
  await p2.click("#tab-solicitudes");
  await p2.click('#subtabs-solicitudes .stabbtn[data-sub="solicitudes"]');
  const fila = p2.locator("#sc-body tr", { hasText: "SC-0001" });
  await expect(fila).toContainText("Comprada");
  await expect(fila).toContainText("falta el visto de Compras");
  await expect(p2.locator('#subtabs-solicitudes .stabbtn[data-sub="recepciones"]')).toContainText("(1)");
  await p2.click('#subtabs-solicitudes .stabbtn[data-sub="recepciones"]');
  await expect(p2.locator("#rc-pendientes")).toContainText("1 recepción espera el visto final");
  await p2.locator("#rc-body tr").first().click();
  await expect(p2.locator("#rec-resumen")).toContainText("todavía falta 4");
  await p2.screenshot({ path: "test-results/visto.png" });
  await p2.check("#rec-cierra");
  await p2.click("#rec-visto");
  await expect(p2.locator("#toast")).toContainText("por qué no va a llegar");
  await p2.fill("#rec-visto-nota", "El proveedor no tiene más");
  await p2.click("#rec-visto");
  await expect(p2.locator("#toast")).toContainText("quedó recibida");
  const v = (await ultima(p2, "recepciones")).pop();
  expect([v.id, v.estado, v.cierra, v.visto_por, v.visto_nota]).toEqual([r.id, "confirmada", true, "compras@anafer.test", "El proveedor no tiene más"]);
  expect((await ultima(p2, "ordenes_compra")).pop().estado).toBe("recibida");
  await expect(p2.locator("#rc-pendientes")).toBeHidden();
  expect(err2).toEqual([]);
});
