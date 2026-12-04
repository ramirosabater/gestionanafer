// Tablero Comercial: el archivo de facturación del mes se lee igual si viene
// con ";" (del sistema) o con tabulaciones y números "a la castellana" (abierto
// y guardado con Excel): "1.397.382" = 1397,382 y "$ 739.523,19" en el total.
import { test, expect } from "@playwright/test";
import { baseDePrueba, abrirGestion } from "../apoyo/gestion.js";

const T = "\t";
const ENC = ["FECHA_DESDE", "FECHA_HASTA", "IDVENDEDOR", "TIPOCLI", "DESCRIPCION", "IDPRODUCTO", "DESCRIPCION", "CANTIDAD", "PRECIO_PROMEDIO", "VENTA_BRUTA", "VENTA_NETA"].join(T);
const filas = [
  ["1/11/2026", "30/11/2026", "1", "1", "FAMILIA", "3", "SODA 1.500 CC.", "275", "1.397.382", "384280", "317586.78"],   // precio con 3 decimales mal guardado
  ["1/11/2026", "30/11/2026", "1", "2", "NEGOCIO", "12", "BIDON 12 L.", "1344", "3454.62", "4643009,28", "3.837.197.751"], // neta: 3837197,751
  ["1/11/2026", "30/11/2026", "2", "2", "NEGOCIO", "12", "BIDON 12 L.", "0", "0", "0", "0"],
  ["", "", "", "", "", "", "", "1619", "", " $ 5.027.289,28 ", ""],                                                      // total que agrega Excel
];
const archivo = [ENC, ...filas.map((f) => f.join(T))].join("\r\n") + "\r\n";

test("archivo de facturación guardado con Excel: lee tabulaciones, fechas y números y controla con el total", async ({ page }) => {
  const db = baseDePrueba();
  const llamadas = [];
  const errores = await abrirGestion(page, db, { email: "admin@anafer.test", ruta: "/comercial-dashboard.html" });
  await page.route(/\/rest\/v1\/rpc\/cargar_facturacion_mes/, async (r) => { llamadas.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' }); });
  let dialogo = "";
  page.on("dialog", (d) => { dialogo = d.message(); d.accept(); });
  await page.setInputFiles("#factFile", { name: "Facturación_Noviembre_2026.xls", mimeType: "application/vnd.ms-excel", buffer: Buffer.from(archivo, "latin1") });
  await expect.poll(() => llamadas.length).toBe(1);
  expect(dialogo).toContain("Coincide con el total del archivo");
  const { p_periodo, p_filas } = llamadas[0];
  expect(p_periodo).toBe("2026-11-01");
  const soda = p_filas.find((f) => f.producto === "SODA 1.500 CC.");
  expect(soda).toMatchObject({ idproducto: "03", cantidad: 275, venta_bruta: 384280, venta_neta: 317586.78 });
  const b12 = p_filas.find((f) => f.producto === "BIDON 12 L.");
  expect(b12).toMatchObject({ idproducto: "12", cantidad: 1344, venta_bruta: 4643009.28, venta_neta: 3837197.75 });
  expect(errores.filter((e) => !/cargar|fetch|Failed to load/i.test(e))).toEqual([]);
});
