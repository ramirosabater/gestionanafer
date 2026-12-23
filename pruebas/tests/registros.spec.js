// Registros editables: SGC · Dirección (riesgos con P × I, matriz, alta con número, corrección con historial,
// ⚙ Columnas) y Calidad › Análisis (año, pendientes de informe, permisos). Datos inventados.
import { test, expect } from "@playwright/test";
import { baseDePrueba, abrirGestion, escrituras } from "../apoyo/gestion.js";

const ANIO = new Date().getFullYear();
const RIESGOS = {
  id: "sgc_riesgos", grupo: "sgc", titulo: "Riesgos", codigo: "RG-0003", revision: "04", norma: "6.1 Acciones para abordar riesgos", descripcion: "", permiso: "sgc", orden: 3,
  columnas: [
    { k: "id", t: "ID", tipo: "id", formato: "RSG-{AAAA}-{NN}", tabla: true },
    { k: "descripcion", t: "Descripción del riesgo", tipo: "largo", tabla: true, oblig: true },
    { k: "p1", t: "P inicial (1-5)", tipo: "lista", op: ["1", "2", "3", "4", "5"] },
    { k: "i1", t: "I inicial (1-5)", tipo: "lista", op: ["1", "2", "3", "4", "5"] },
    { k: "nr1", t: "NR inicial", tipo: "calc", calc: { op: "mult", de: ["p1", "i1"] }, tabla: true },
    { k: "nivel1", t: "Nivel inicial", tipo: "calc", calc: { op: "nivel", de: "nr1", escala: [[1, 6, "BAJO", "#15803d"], [7, 12, "MEDIO", "#b45309"], [13, 25, "ALTO", "#b91c1c"]] }, tabla: true },
    { k: "responsable", t: "Responsable", tipo: "lista", libre: true, op: [], tabla: true },
    { k: "estado", t: "Estado", tipo: "lista", op: ["Pendiente", "Completado"], tabla: true },
  ],
  opciones: { resumen: ["nivel1", "estado"], matriz: { p: "p1", i: "i1", titulo: "Riesgo inicial" }, orden: "id" },
};
const FODA = { id: "sgc_foda", grupo: "sgc", titulo: "Contexto y FODA", codigo: "RG-0001", revision: "04", norma: "4.1", permiso: "sgc", orden: 1,
  columnas: [{ k: "id", t: "ID", tipo: "id", formato: "CTX-{AAAA}-{N}", tabla: true }, { k: "descripcion", t: "Descripción", tipo: "largo", tabla: true }], opciones: {} };
const ANALISIS = { id: "cal_analisis", grupo: "calidad", titulo: "Seguimiento de análisis", codigo: "RO-0203", revision: "3", norma: "8.6", permiso: "analisis", orden: 2,
  columnas: [
    { k: "fecha_envio", t: "Fecha de envío", tipo: "fecha", tabla: true, oblig: true },
    { k: "punto", t: "Punto de muestreo", tipo: "lista", libre: true, op: ["BX20 AZUL"], tabla: true },
    { k: "resultado", t: "Resultado", tipo: "lista", op: ["CUMPLE", "NO CUMPLE"], tabla: true },
    { k: "fecha_informe", t: "Fecha del informe", tipo: "fecha", tabla: true },
  ],
  opciones: { resumen: ["resultado"], filtro_fecha: "fecha_envio", orden: "fecha_envio", pendiente: { k: "fecha_informe", texto: "Sin informe" } } };
const fila = (id, registro, datos, extra = {}) => ({ id, registro, datos, creado_en: "2026-12-01T10:00:00Z", creado_por: "prueba", historial: [], ...extra });

function datos() {
  const ANT = baseDePrueba().app_config[0].roles;
  return baseDePrueba({
    __cuentas: { "admin@anafer.test": "clave123", "lab@anafer.test": "clave123" },
    app_config: [{ id: "auth", roles: [...ANT, { id: "lab", nombre: "Laboratorio", manageAccess: false, permisos: { analisis: "ver", reclamos: "ver" } }] }],
    usuarios: [...baseDePrueba().usuarios, { email: "lab@anafer.test", activo: true, perfil: "lab" }],
    registros_def: [FODA, RIESGOS, ANALISIS],
    registros_filas: [
      fila("r1", "sgc_riesgos", { id: `RSG-${ANIO}-01`, descripcion: "Corte de agua de red", p1: "4", i1: "4", responsable: "Producción", estado: "Completado" }),
      fila("r2", "sgc_riesgos", { id: `RSG-${ANIO}-02`, descripcion: "Reclamos sin cierre", p1: "3", i1: "4", responsable: "Calidad", estado: "Pendiente" }),
      fila("r3", "sgc_riesgos", { id: `RSG-${ANIO}-07`, descripcion: "Riesgo menor", p1: "1", i1: "2", estado: "Completado" }),
      fila("a1", "cal_analisis", { fecha_envio: "2025-11-03", punto: "BX20 AZUL", resultado: "CUMPLE", fecha_informe: "2025-11-14" }),
      fila("a2", "cal_analisis", { fecha_envio: `${ANIO}-12-01`, punto: "BX12 VERDE", resultado: "CUMPLE" }),
      fila("a3", "cal_analisis", { fecha_envio: `${ANIO}-11-02`, punto: "BX20 AZUL", resultado: "NO CUMPLE", fecha_informe: `${ANIO}-11-12` }),
    ],
  });
}
async function entrar(page, email, area) {
  const errores = [];
  page.on("pageerror", (e) => errores.push(e.message));
  await abrirGestion(page, datos(), { email });
  const card = page.locator("#home-grid .area-card", { hasText: area });
  if (await card.count()) await card.click();
  return errores;
}

test("SGC: riesgos con NR y nivel calculados, matriz, alta con el próximo número y corrección con historial", async ({ page }) => {
  const errores = await entrar(page, "admin@anafer.test", "SGC");
  await expect(page.locator("#view-sgc")).toBeVisible();   // el área tiene una sola pestaña: entra directo
  await expect(page.locator("#view-sgc .reg-tabs .stabbtn")).toHaveCount(2);
  await page.locator('#view-sgc [data-reg-tab="sgc_riesgos"]').click();
  await expect(page.locator("#view-sgc .reg-norma")).toContainText("ISO 9001:2026 · 6.1");
  const r1 = page.locator('#view-sgc tr[data-fila="r1"]');
  await expect(r1).toContainText("16"); await expect(r1).toContainText("ALTO");
  await expect(page.locator('#view-sgc tr[data-fila="r2"]')).toContainText("MEDIO");
  // resumen y matriz filtran
  await page.locator('#view-sgc [data-fk="nivel1"][data-fv="BAJO"]').click();
  await expect(page.locator("#view-sgc tr[data-fila]")).toHaveCount(1);
  await page.locator('#view-sgc [data-fk="nivel1"][data-fv="BAJO"]').click();
  await page.locator('#view-sgc .reg-matriz td[data-pv="4"][data-iv="4"]').click();
  await expect(page.locator("#view-sgc tr[data-fila]")).toHaveCount(1);
  await page.click("#view-sgc [data-reg-sincelda]");
  await expect(page.locator("#view-sgc tr[data-fila]")).toHaveCount(3);
  // alta: propone RSG-AAAA-08 y calcula en vivo
  await page.click("#view-sgc [data-reg-nuevo]");
  await expect(page.locator("#reg-f-id")).toHaveValue(`RSG-${ANIO}-08`);
  await page.selectOption("#reg-f-p1", "5"); await page.selectOption("#reg-f-i1", "3");
  await expect(page.locator('[data-calc="nr1"]')).toHaveText("15");
  await expect(page.locator('[data-calc="nivel1"]')).toHaveText("ALTO");
  await page.click("#reg-m-save");
  await expect(page.locator("#reg-m-msg")).toContainText("Descripción del riesgo");
  await page.fill("#reg-f-descripcion", "Falla del Dioxon");
  await page.fill("#reg-f-responsable", "Calidad");
  await page.click("#reg-m-save");
  await expect(page.locator("#reg-overlay")).not.toHaveClass(/show/);
  const alta = (await escrituras(page, "registros_filas")).filter((x) => x[1] === "insert").pop();
  expect(alta[2]).toMatchObject({ registro: "sgc_riesgos", datos: { id: `RSG-${ANIO}-08`, p1: "5", i1: "3", descripcion: "Falla del Dioxon", responsable: "Calidad" } });
  // un número repetido no se acepta
  await page.click("#view-sgc [data-reg-nuevo]");
  await page.fill("#reg-f-id", `RSG-${ANIO}-02`); await page.fill("#reg-f-descripcion", "x");
  await page.click("#reg-m-save");
  await expect(page.locator("#reg-m-msg")).toContainText("Ya hay otra fila");
  await page.click("#reg-m-cancel");
  // corrección
  await page.locator('#view-sgc tr[data-fila="r2"]').click();
  await page.selectOption("#reg-f-estado", "Completado");
  await page.click("#reg-m-save");
  const cambio = (await escrituras(page, "registros_filas")).filter((x) => x[1] === "update").pop();
  expect(cambio[2].datos).toMatchObject({ id: `RSG-${ANIO}-02`, estado: "Completado", p1: "3" });
  expect(cambio[3]).toEqual([["id", "r2"]]);
  expect(errores).toEqual([]);
});

test("SGC: ⚙ Columnas cambia la revisión, agrega una columna y una opción de lista", async ({ page }) => {
  const errores = await entrar(page, "admin@anafer.test", "SGC");
  await expect(page.locator("#view-sgc")).toBeVisible();   // el área tiene una sola pestaña: entra directo
  await page.locator('#view-sgc [data-reg-tab="sgc_riesgos"]').click();
  await page.click("#view-sgc [data-reg-cols]");
  await page.fill('#regc-def [data-def="revision"]', "05");
  await page.click("#regc-add");
  const nueva = page.locator("#regc-cols tr[data-i]").last();
  await nueva.locator('[data-c="t"]').fill("Cláusula ISO");
  await nueva.locator('[data-c="tipo"]').selectOption("lista");
  await nueva.locator('[data-c="op"]').fill("6.1\n6.3");
  await nueva.locator('[data-c="tabla"]').check();
  await page.locator('#regc-cols tr[data-i="7"] [data-c="op"]').fill("Pendiente\nEn Ejecución\nCompletado");
  await page.click("#regc-save");
  await expect(page.locator("#regc-overlay")).not.toHaveClass(/show/);
  const w = (await escrituras(page, "registros_def")).pop();
  expect(w[2].revision).toBe("05");
  expect(w[2].columnas.pop()).toEqual({ k: "clausula_iso", t: "Cláusula ISO", tipo: "lista", tabla: true, op: ["6.1", "6.3"] });
  expect(w[2].columnas.find((c) => c.k === "estado").op).toEqual(["Pendiente", "En Ejecución", "Completado"]);
  await expect(page.locator("#view-sgc .reg-table thead")).toContainText("Cláusula ISO");
  await expect(page.locator("#view-sgc h3")).toContainText("Rev. 05");
  expect(errores).toEqual([]);
});

test("Calidad › Análisis: año, sin informe y permiso de solo ver", async ({ page }) => {
  const errores = await entrar(page, "lab@anafer.test", "Calidad");
  await page.click("#tab-analisis");
  await expect(page.locator("#view-analisis tr[data-fila]")).toHaveCount(3);
  await expect(page.locator("#view-analisis tr[data-fila]").first()).toContainText(`01/12/${ANIO}`);   // lo más nuevo arriba
  await page.selectOption("#view-analisis [data-reg-anio]", String(ANIO));
  await expect(page.locator("#view-analisis tr[data-fila]")).toHaveCount(2);
  await page.check("#view-analisis [data-reg-pend]");
  await expect(page.locator("#view-analisis tr[data-fila]")).toHaveCount(1);
  await expect(page.locator('#view-analisis tr[data-fila="a2"]')).toContainText("Sin informe");
  // solo ver: sin + Nuevo ni ⚙ Columnas, y la ficha no se puede guardar
  await expect(page.locator("#view-analisis [data-reg-nuevo]")).toHaveCount(0);
  await expect(page.locator("#view-analisis [data-reg-cols]")).toHaveCount(0);
  await page.locator('#view-analisis tr[data-fila="a2"]').click();
  await expect(page.locator("#reg-m-save")).toBeHidden();
  await expect(page.locator("#reg-f-punto")).toBeDisabled();
  expect(errores).toEqual([]);
});
