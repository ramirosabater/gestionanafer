// Tesorería → Importar bancos: planilla diaria BANCOS_dd-mm.xlsx
// (FCHMOV · FECHACOBRO · NROCTA · NOMBRE · CONCEPTO · IMPORTE · RETENCIONES).
// Datos inventados.
import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";
import { baseDePrueba, abrirGestion, escrituras } from "../apoyo/gestion.js";
import { datosCompras, MEDIOS } from "../apoyo/datos-compras.js";

const aqui = dirname(fileURLToPath(import.meta.url));
const XLSX_JS = join(aqui, "../../rrhh/node_modules/xlsx/dist/xlsx.full.min.js");
const XLSX = createRequire(import.meta.url)(join(aqui, "../../rrhh/node_modules/xlsx"));

const d = (s) => new Date(s + "T00:00:00");
function planilla() {
  const filas = [
    ["FCHMOV", "FECHACOBRO", "NROCTA", "NOMBRE", "CONCEPTO", "IMPORTE", "RETENCIONES"],
    [d("2026-11-10"), null, 1, "CLIENTE UNO SA", "RETENCION DE IVA              ", null, 1000],
    [d("2026-11-10"), null, 2, "CLIENTE DOS", "TRANSFERENCIA BCO. RIO        ", 18600, null],
    [d("2026-11-10"), null, 3, "CLIENTE TRES", "TRANSFERENCIA CREDICOOP", 50000, null],
    [null, null, null, null, "TOTAL", 68600, 1000],
    [],
    [d("2026-11-10"), d("2026-11-15"), 4, "CLIENTE ECHEQ SRL", "ECHEQ                         ", 179028.32, null],
    [null, null, null, null, "TOTAL", 179028.32, null],
    [],
    [d("2026-11-10"), null, 5, "SUCURSAL CALETA", "POSNET SUCURSAL CALETA", 32058.78, null],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(filas, { cellDates: true }), "BANCOS");
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}

test("planilla de bancos: Santander / Credicoop / sucursales, echeq en su fecha de cobro, sin retenciones y sin duplicar", async ({ page }) => {
  const db = baseDePrueba(datosCompras({
    cuentas: [{ id: "bco", nombre: "Banco Santander", tipo: "banco", saldo_inicial: 0 },
              { id: "cred", nombre: "Banco Credicoop", tipo: "banco", saldo_inicial: 0 },
              { id: "caja", nombre: "Caja", tipo: "caja", saldo_inicial: 0 }],
    medios_caja: MEDIOS,
  }));
  const errores = await abrirGestion(page, db, { email: "compras@anafer.test" });
  // el lector de Excel sale del CDN: en la prueba se sirve el de rrhh/node_modules (después de abrirGestion, que corta lo externo)
  await page.route(/cdn\.jsdelivr\.net\/npm\/xlsx/, (r) => r.fulfill({ contentType: "application/javascript", body: readFileSync(XLSX_JS, "utf8") }));
  await page.click("#tab-tesoreria");
  await page.click('#subtabs-tesoreria .stabbtn[data-sub="movimientos"]');
  await page.click("#import-bancos-btn");
  await expect(page.locator("#bx-santander")).toHaveValue("bco");
  await expect(page.locator("#bx-credicoop")).toHaveValue("cred");
  await page.setInputFiles("#bx-file", { name: "BANCOS_10-11.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: planilla() });

  await expect(page.locator("#bx-body tr")).toHaveCount(5);
  await expect(page.locator("#bx-resumen")).toContainText("4 para cargar");
  await expect(page.locator("#bx-resumen")).toContainText("1 retenciones que no se cargan");
  await expect(page.locator("#bx-body tr", { hasText: "CLIENTE TRES" })).toContainText("Banco Credicoop");
  await expect(page.locator("#bx-body tr", { hasText: "SUCURSAL CALETA" })).toContainText("Banco Santander");
  await expect(page.locator("#bx-body tr", { hasText: "CLIENTE ECHEQ" })).toContainText("cobro 2026-11-15");
  await page.click("#bx-save");
  await expect(page.locator("#toast")).toContainText("4 movimientos cargados (1 echeq");

  const movs = (await escrituras(page, "movimientos")).map((x) => x[2]);
  expect(movs.map((m) => [m.cuenta_id, m.fecha, m.tipo, m.monto]).sort()).toEqual([
    ["bco", "2026-11-10", "ingreso", 18600],
    ["bco", "2026-11-10", "ingreso", 32058.78],
    ["bco", "2026-11-15", "ingreso", 179028.32],      // echeq: entra en la fecha de cobro
    ["cred", "2026-11-10", "ingreso", 50000],
  ]);
  const chq = (await escrituras(page, "cheques")).map((x) => x[2]);
  expect(chq.length).toBe(1);
  expect(chq[0]).toMatchObject({ fecha_cobro: "2026-11-15", importe: 179028.32, titular: "CLIENTE ECHEQ SRL", estado: "depositado", cuenta_id: "bco" });
  await expect(page.locator("#movimientos-body")).toContainText("Bancos");

  // la misma planilla otra vez: no se duplica
  await page.click("#import-bancos-btn");
  await page.setInputFiles("#bx-file", { name: "BANCOS_10-11.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: planilla() });
  await expect(page.locator("#bx-resumen")).toContainText("0 para cargar");
  await expect(page.locator("#bx-resumen")).toContainText("4 ya importadas");
  await expect(page.locator("#bx-save")).toBeDisabled();
  expect(errores).toEqual([]);
});
