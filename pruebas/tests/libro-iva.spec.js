// Libro IVA Digital · Compras: archivos CBTE (325 caracteres) y ALICUOTAS (84),
// con el formato de los que presenta Administración. Datos inventados.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { baseDePrueba, abrirGestion, escrituras } from "../apoyo/gestion.js";
import { datosCompras } from "../apoyo/datos-compras.js";

const PROVS = [
  { id: "pa", nombre: "Distribuidora Ñandú S.R.L.", cuit: "30-71111111-2", condicion_iva: "Responsable inscripto" },
  { id: "pc", nombre: "Pérez Juan", cuit: "20-22222222-3", condicion_iva: "Monotributo" },
  { id: "px", nombre: "Sin Cuit SA", cuit: "", condicion_iva: "Responsable inscripto" },
];
const F = (id, extra) => ({ id, estado: "pendiente", archivos: [], items: [], periodo_iva: "2026-10", ...extra });
const FACTS = [
  F("f1", { proveedor_id: "pa", numero: "A-0003-00018547", fecha: "2026-10-05", monto: 121000, neto: 100000, iva: 21000 }),
  F("f2", { proveedor_id: "pa", numero: "0043-00045379", fecha: "2026-10-04", monto: 441767.78, neto: 341512.11, iva: 71717.54, no_gravado: 28538.13 }),
  F("f3", { proveedor_id: "pc", numero: "00002-00000155", fecha: "2026-10-07", monto: 50000 }),                  // Factura C (monotributo)
  F("f4", { proveedor_id: "pa", numero: "0010-00003278", fecha: "2026-10-26", monto: 155070, comp_tipo: "003",    // NC A con dos alícuotas
            alicuotas: [{ alic: "0005", neto: 100000, iva: 21000 }, { alic: "0004", neto: 30000, iva: 3150 }], perc_iibb: 920 }),
  F("f5", { proveedor_id: "px", numero: "0001-00000001", fecha: "2026-10-10", monto: 1210, neto: 1000, iva: 210 }), // sin CUIT → aviso
  F("f6", { proveedor_id: "pa", numero: "0001-00000002", fecha: "2026-09-28", monto: 1210, periodo_iva: "2026-09" }), // otro período
  F("f7", { proveedor_id: "pa", numero: "DI-0001", fecha: "2026-10-11", monto: 500, tipo_comprobante: "debito_interno" }),
  F("f8", { proveedor_id: "pa", numero: "0001-00000003", fecha: "2026-10-12", monto: 999, estado: "anulada" }),
];

async function bajar(page, btn) {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click(btn)]);
  return { nombre: dl.suggestedFilename(), txt: readFileSync(await dl.path(), "latin1") };
}

test("genera CBTE y ALICUOTAS con el formato de ARCA", async ({ page }) => {
  const errores = await abrirGestion(page, baseDePrueba(datosCompras({ proveedores: PROVS, facturas: FACTS })), { email: "compras@anafer.test" });
  await page.click("#tab-pagos");
  await page.click('#subtabs-pagos .stabbtn[data-sub="libroiva"]');
  await page.fill("#liva-mes", "2026-10");
  await page.dispatchEvent("#liva-mes", "change");
  await expect(page.locator("#liva-body tr")).toHaveCount(5);           // sin otro período, débito interno ni anulada
  await expect(page.locator("#liva-avisos")).toContainText("1 comprobante con datos para revisar");
  await expect(page.locator("#liva-body tr.liva-mal")).toContainText("CUIT");

  const cb = await bajar(page, "#liva-cbte");
  expect(cb.nombre).toBe("LIBRO_IVA_DIGITAL_COMPRAS_CBTE_102026.TXT");
  expect(cb.txt.endsWith("\r\n")).toBe(true);
  const L = cb.txt.split("\r\n").filter(Boolean);
  expect(L.length).toBe(5);
  expect(L.every((l) => l.length === 325)).toBe(true);
  const porNro = (n) => L.find((l) => l.slice(16, 36) === String(n).padStart(20, "0"));
  // Factura A simple: total, moneda, 1 alícuota, código de operación E
  const a = porNro(18547);
  expect(a.slice(0, 8)).toBe("20261005");
  expect(a.slice(8, 11)).toBe("001");
  expect(a.slice(11, 16)).toBe("00003");
  expect(a.slice(52, 54)).toBe("80");
  expect(a.slice(54, 74)).toBe("00000000030711111112");
  expect(a.slice(74, 104)).toBe("    DISTRIBUIDORA NANDU S.R.L.");   // sin acentos, a la derecha
  expect(a.slice(104, 119)).toBe("000000012100000");
  expect(a.slice(224, 239)).toBe("PES00010000001E");
  // combustible: no gravado
  expect(porNro(45379).slice(119, 134)).toBe("000000002853813");
  // Factura C: tipo 011, sin alícuotas
  const c = porNro(155);
  expect(c.slice(8, 11)).toBe("011");
  expect(c.slice(237, 239)).toBe("0E");
  // NC A con dos alícuotas y percepción de IIBB
  const nc = porNro(3278);
  expect(nc.slice(8, 11)).toBe("003");
  expect(nc.slice(179, 194)).toBe("000000000092000");
  expect(nc.slice(237, 238)).toBe("2");

  const al = await bajar(page, "#liva-alic");
  expect(al.nombre).toBe("LIBRO_IVA_DIGITAL_COMPRAS_ALICUOTAS_102026.TXT");
  const A = al.txt.split("\r\n").filter(Boolean);
  expect(A.every((l) => l.length === 84)).toBe(true);
  expect(A.length).toBe(5);                                             // A:1 + comb:1 + NC:2 + sin CUIT:1 (la C no lleva)
  const ncA = A.filter((l) => l.slice(8, 28) === "00000000000000003278");
  expect(ncA.map((l) => [l.slice(0, 3), l.slice(50, 65), l.slice(65, 69), l.slice(69, 84)])).toEqual([
    ["003", "000000010000000", "0005", "000000002100000"],
    ["003", "000000003000000", "0004", "000000000315000"],
  ]);
  expect(errores).toEqual([]);
});

test("factura: datos del Libro IVA (comprobante, período, varias alícuotas, percepciones) se guardan", async ({ page }) => {
  await abrirGestion(page, baseDePrueba(datosCompras({ proveedores: PROVS, facturas: [] })), { email: "compras@anafer.test" });
  await page.click("#tab-pagos");
  await page.click('#subtabs-pagos .stabbtn[data-sub="facturas"]');
  await page.click("#new-factura-btn");
  await page.fill("#fm-proveedor-input", "Distribuidora");
  await page.locator("#fm-proveedor-menu .combo-item").first().click();
  await page.fill("#fm-numero", "0005-00000077");
  await page.fill("#fm-fecha", "2026-09-30");
  await page.fill("#fm-monto", "156070");
  await page.locator("#fm-libro summary").click();
  await expect(page.locator("#fm-comptipo option").first()).toHaveText("Automático: Factura A");
  await page.fill("#fm-periodo", "2026-10");
  await page.selectOption("#fm-alic", "varias");
  const filas = page.locator("#fm-alics-rows .fm-alic-row");
  await filas.nth(0).locator(".fa-neto").fill("100000");
  await filas.nth(0).locator(".fa-iva").fill("21000");
  await filas.nth(1).locator(".fa-neto").fill("30000");                 // 10,5% → IVA automático 3.150
  await page.fill("#fm-perc-iva", "1920");
  await expect(page.locator("#fm-cuadre")).toContainText("= total ✓");
  await page.selectOption("#fm-centro-costo", "cc_logistica_deposito");
  await page.dispatchEvent("#fm-centro-costo", "change");
  await page.selectOption("#fm-concepto", "gasoil");
  await page.click("#fm-save");
  const f = (await escrituras(page, "facturas")).map((x) => x[2]).pop();
  expect(f).toMatchObject({ periodo_iva: "2026-10", comp_tipo: null, perc_iva: 1920, neto: 130000, iva: 24150,
    alicuotas: [{ alic: "0005", neto: 100000, iva: 21000 }, { alic: "0004", neto: 30000, iva: 3150 }] });
});
