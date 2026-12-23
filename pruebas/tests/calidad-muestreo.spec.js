// Calidad › Muestreo diario (RO-0206): planilla con valores fuera de referencia
// en rojo, carga y anulación, referencias en ⚙, permisos del personal, Sifoncito
// y carga desde el fichaje con legajo + PIN.
import { test, expect } from "@playwright/test";
import { baseDePrueba, abrirGestion, escrituras } from "../apoyo/gestion.js";

const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function mas(n) { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); }
const HOY = iso(new Date());
const ANIO = new Date().getFullYear();
const diaDelAnio = (f) => { const d = new Date(f + "T12:00:00"); return Math.round((d - new Date(d.getFullYear(), 0, 1, 12)) / 864e5) + 1; };

// Lo de todos los días (como venía en la planilla)
const BASE = { tanque_cloro: "ok", filtro_estado: "ok", tratada_conductividad: 41, tratada_sodio: 9, lavado_temp: 70, enjuague1_gotas: 9,
  enjuague2_cloro: "ok", enjuague3_peracetico: "ok", tapas_desc_peracetico: "ok", tapas_ret_peracetico: "ok", clo2_dioxon: 0.12, clo2_fotometro: 0.12, picos_sin_rebalse: "ok" };
function mue(id, fecha, valores = {}, extra = {}) {
  return { id, fecha, hora: "11:00", lote: String(diaDelAnio(fecha)), valores: { ...BASE, ...valores }, observaciones: "", responsable: "PEREZ JUAN", creado_por: "importación", ...extra };
}
function datos(extra = {}) {
  const ANT = baseDePrueba().app_config[0].roles;
  return baseDePrueba({
    __cuentas: { "admin@anafer.test": "clave123", "compras@anafer.test": "clave123", "calidad@anafer.test": "clave123" },
    app_config: [{ id: "auth", roles: [...ANT, { id: "calver", nombre: "Calidad (ver)", manageAccess: false, permisos: { muestreo: "ver", reclamos: "oculta", ncpac: "oculta", calidash: "oculta" } }] }],
    usuarios: [...baseDePrueba().usuarios, { email: "calidad@anafer.test", activo: true, perfil: "calver" }],
    calidad_muestreo: [
      // hace 5 días: todo bien (con la conductividad de red, que es semanal)
      mue("m1", mas(-5), { red_conductividad: 498, red_cloro: "ok", dispenser_peracetico: 1 }),
      // hace 4 días: gotas bajas y anotaron qué hicieron
      mue("m2", mas(-4), { enjuague1_gotas: 6 }, { observaciones: "Se agregan 4 L de binal, una hora después da 9 gotas" }),
      // hace 3 días: ClO₂ bajo y sin observación
      mue("m3", mas(-3), { clo2_dioxon: 0.07 }),
      // anulado
      mue("m4", mas(-3), {}, { hora: "15:00", anulado_en: new Date().toISOString(), anulado_por: "admin", motivo_anulacion: "repetido" }),
    ],
    calidad_listas: [], ayudante_memoria: [],
    __rpc: {
      calidad_personal: { ok: true, empleados: [
        { legajo: 57, apellido: "Perez", nombre: "Juan", sector: "Producción", calidad_reclamos: false, calidad_acciones: false, calidad_origen: "", calidad_muestreo: true },
        { legajo: 271, apellido: "Gomez", nombre: "Ana", sector: "Producción", calidad_reclamos: false, calidad_acciones: false, calidad_origen: "", calidad_muestreo: false }] },
      calidad_set_muestreo: { ok: true },
    },
    ...extra,
  });
}
async function entrarMuestreo(page) {
  await page.locator("#home-grid .area-card", { hasText: "Calidad" }).click();
  await page.click("#tab-muestreo");
}

test("muestreo diario: planilla con lo fuera de referencia en rojo, KPIs, filtros, vista por parámetro y Sifoncito", async ({ page }) => {
  const errores = await abrirGestion(page, datos(), { email: "admin@anafer.test" });
  await entrarMuestreo(page);
  await expect(page.locator("#tab-muestreo")).toHaveClass(/active/);
  await expect(page.locator("#mu-body tr[data-id]")).toHaveCount(3);              // el anulado no se ve
  await expect(page.locator("#mu-count")).toHaveText("(3)");
  // encabezado agrupado como en la planilla
  await expect(page.locator("#mu-head tr.mu-grupos")).toContainText("Lavadora de bidones");
  await expect(page.locator("#mu-head tr.mu-grupos")).toContainText("Dióxido de cloro");
  // ClO₂ 0,07 del m3 en rojo (el mínimo del Dioxon es 0,08); el m1 sin desvíos
  await expect(page.locator('#mu-body tr[data-id="m3"] td.mu-fuera')).toHaveCount(1);
  await expect(page.locator('#mu-body tr[data-id="m3"] td.mu-fuera')).toHaveText("0,07");
  // fuera de referencia en amarillo, no en rojo
  await expect(page.locator('#mu-body tr[data-id="m3"] td.mu-fuera')).toHaveCSS("background-color", "rgb(254, 243, 199)");
  // dentro de la referencia en verde; lo no medido sin color
  await expect(page.locator('#mu-body tr[data-id="m1"] td.mu-ok').first()).toHaveCSS("background-color", "rgb(220, 252, 231)");
  await expect(page.locator('#mu-body tr[data-id="m3"] td.mu-sd').first()).not.toHaveCSS("background-color", "rgb(220, 252, 231)");
  await expect(page.locator('#mu-body tr[data-id="m1"] td.mu-fuera')).toHaveCount(0);
  await expect(page.locator('#mu-body tr[data-id="m3"] .mu-falta-obs')).toHaveCount(1);   // fuera y sin observación
  await expect(page.locator('#mu-body tr[data-id="m2"] .mu-obs')).toContainText("📝");
  // KPIs
  await expect(page.locator("#mu-kpis")).toContainText("Con algún valor fuera");
  await expect(page.locator("#mu-kpis .kpi-tile").nth(1)).toContainText("2");
  // filtro: solo con desvíos
  await page.selectOption("#mu-f-ver", "fuera");
  await expect(page.locator("#mu-body tr[data-id]")).toHaveCount(2);
  await page.selectOption("#mu-f-ver", "__anulados");
  await expect(page.locator("#mu-body tr[data-id]")).toHaveCount(1);
  await page.click('[data-limpiar="mu"]');
  await expect(page.locator("#mu-body tr[data-id]")).toHaveCount(3);
  // vista por parámetro
  await page.click('#mu-modos button[data-modo="resumen"]');
  await expect(page.locator("#mu-resumen-wrap")).toBeVisible();
  const fila = page.locator("#mu-resumen-body tr", { hasText: "ClO₂ (Dioxon)" });
  await expect(fila.locator("td").nth(2)).toHaveText("3");                     // medidos
  await expect(fila.locator("td").nth(3)).toContainText("1");                  // fuera
  await expect(fila.locator("svg.mu-spark")).toHaveCount(1);
  // Sifoncito: atrasado, semanales sin medir hace más de 8 días no (se midió hace 5) y desvío sin observación
  await expect(page.locator("#ayuda-sug")).toContainText("Miré el muestreo diario");
  await expect(page.locator("#ayuda-sug")).toContainText("El último muestreo cargado es del");
  await expect(page.locator("#ayuda-sug")).toContainText("1 muestreo de esta semana con valores fuera de referencia");
  await expect(page.locator("#ayuda-sug")).not.toContainText("semanales");
  expect(errores).toEqual([]);
});

test("muestreo nuevo: lote del día, valor fuera en rojo, pide observación antes de guardar y se anula en vez de borrarse", async ({ page }) => {
  const errores = await abrirGestion(page, datos(), { email: "admin@anafer.test" });
  await entrarMuestreo(page);
  await page.locator("#ayuda-sug").getByRole("button", { name: "Mañana me recordás" }).click();
  await page.click("#mu-nuevo");
  await expect(page.locator("#mu-fecha")).toHaveValue(HOY);
  await expect(page.locator("#mu-lote")).toHaveValue(String(diaDelAnio(HOY)));
  // cambiar la fecha recalcula el lote (mientras no se haya tocado)
  await page.fill("#mu-fecha", mas(-1));
  await page.locator("#mu-fecha").dispatchEvent("change");
  await expect(page.locator("#mu-lote")).toHaveValue(String(diaDelAnio(mas(-1))));
  await page.fill("#mu-fecha", HOY);
  await page.locator("#mu-fecha").dispatchEvent("change");
  await page.fill("#mu-resp", "GOMEZ ANA");
  await page.fill('[data-k="lavado_temp"]', "60");
  await expect(page.locator('.mu-campo:has([data-k="lavado_temp"])')).toHaveClass(/fuera/);
  await expect(page.locator('[data-k="lavado_temp"]')).toHaveCSS("background-color", "rgb(254, 243, 199)");
  await expect(page.locator("#mu-aviso")).toContainText("Temp. lavado");
  await page.fill('[data-k="enjuague1_gotas"]', "9");
  await expect(page.locator('.mu-campo:has([data-k="enjuague1_gotas"])')).toHaveClass(/ok/);
  await expect(page.locator('[data-k="enjuague1_gotas"]')).toHaveCSS("background-color", "rgb(220, 252, 231)");
  await page.fill('[data-k="clo2_dioxon"]', "0,1x");
  await expect(page.locator('[data-k="clo2_dioxon"]')).toHaveClass(/mu-invalido/);
  await page.fill('[data-k="clo2_dioxon"]', "0,15");
  await page.locator('.mu-check[data-k="picos_sin_rebalse"] button[data-v="no"]').click();
  await expect(page.locator("#mu-aviso")).toContainText("Picos");
  // "todo conforme" marca solo los controles sin número que estaban vacíos
  await page.click("#mu-conformes");
  await expect(page.locator('.mu-check[data-k="tanque_cloro"]')).toHaveAttribute("data-v", "ok");
  await expect(page.locator('.mu-check[data-k="picos_sin_rebalse"]')).toHaveAttribute("data-v", "no");
  // 1er Guardar: avisa que falta la observación y no guarda
  await page.click("#mu-save");
  await expect(page.locator("#toast")).toContainText("no anotaste qué se hizo");
  expect((await escrituras(page, "calidad_muestreo")).length).toBe(0);
  await page.fill("#mu-obs", "Se ajusta la caldera y se vuelve a medir: 68 ºC");
  await page.click("#mu-save");
  await expect(page.locator("#muestreo-overlay")).not.toHaveClass(/show/);
  const m = (await escrituras(page, "calidad_muestreo")).map((x) => x[2]).pop();
  expect(m).toMatchObject({ fecha: HOY, lote: String(diaDelAnio(HOY)), responsable: "GOMEZ ANA", creado_por: "admin@anafer.test", revision: "5" });
  expect(m.valores).toMatchObject({ lavado_temp: 60, enjuague1_gotas: 9, clo2_dioxon: 0.15, picos_sin_rebalse: "no", tanque_cloro: "ok", red_cloro: "ok" });
  expect(m.valores.red_conductividad).toBeUndefined();                          // lo que no se midió no se guarda
  await expect(page.locator("#mu-body tr[data-id]")).toHaveCount(4);
  await expect(page.locator(`#mu-body tr[data-id="${m.id}"] td.mu-fuera`)).toHaveCount(2);
  // anular
  await page.locator(`#mu-body tr[data-id="${m.id}"]`).click();
  await page.click("#mu-anular");
  await page.fill("#anul-motivo", "cargado dos veces");
  await page.click("#anul-ok");
  const a = (await escrituras(page, "calidad_muestreo")).map((x) => x[2]).pop();
  expect(a).toMatchObject({ id: m.id, motivo_anulacion: "cargado dos veces", anulado_por: "admin@anafer.test" });
  expect((await escrituras(page, "calidad_muestreo")).every((x) => x[1] === "upsert")).toBe(true);   // nunca se borra
  await expect(page.locator("#mu-body tr[data-id]")).toHaveCount(3);
  expect(errores).toEqual([]);
});

test("⚙ → Calidad: referencias del muestreo y quién lo carga desde el fichaje", async ({ page }) => {
  const errores = await abrirGestion(page, datos(), { email: "admin@anafer.test" });
  await page.locator("#home-grid .area-card", { hasText: "Calidad" }).click();
  await page.click("#settings-btn");
  await page.click("#scatbtn-calidad");
  // Personal de Calidad: columna nueva
  const box = page.locator('.cal-lista[data-lista="personal"]');
  await expect(box).toContainText("1 cargan el muestreo diario");
  await box.locator('tr[data-leg="271"] .p-mue').check();
  await expect.poll(async () => (await escrituras(page, "__rpc")).filter((x) => x[1] === "calidad_set_muestreo").length).toBe(1);
  expect((await escrituras(page, "__rpc")).filter((x) => x[1] === "calidad_set_muestreo").pop()[2]).toEqual({ p_legajo: 271, p_muestreo: true });
  expect((await escrituras(page, "__rpc")).filter((x) => x[1] === "calidad_set_personal").length).toBe(0);
  await expect(box).toContainText("2 cargan el muestreo diario");
  // Referencias: bajar el mínimo del ClO₂ Dioxon de 0,08 a 0,06
  const ref = page.locator('.cal-lista[data-lista="muestreo_parametros"]');
  await expect(ref.locator('tr[data-k="clo2_dioxon"] .r-min')).toHaveValue("0.08");
  await ref.locator('tr[data-k="clo2_dioxon"] .r-min').fill("0.06");
  await ref.locator('tr[data-k="red_conductividad"] .r-act').uncheck();
  await ref.locator("[data-save]").click();
  const l = (await escrituras(page, "calidad_listas")).map((x) => x[2]).pop();
  expect(l).toEqual({ id: "muestreo_parametros", valores: [{ clave: "red_conductividad", activo: false }, { clave: "clo2_dioxon", min: 0.06 }] });
  // con la referencia nueva, el 0,07 ya no queda en rojo y la columna desactivada no se muestra
  await page.click("#settings-close");
  await page.click("#tab-muestreo");
  await expect(page.locator('#mu-body tr[data-id="m3"] td.mu-fuera')).toHaveCount(0);
  await expect(page.locator("#mu-head")).not.toContainText("Cond. red");
  expect(errores).toEqual([]);
});

test("perfil con Muestreo diario en Ver: ve la planilla pero no carga ni edita", async ({ page }) => {
  const errores = await abrirGestion(page, datos(), { email: "calidad@anafer.test" });
  await expect(page.locator("#view-muestreo")).toBeVisible();         // única pestaña → entra directo
  await expect(page.locator("#tab-reclamos")).toBeHidden();
  await expect(page.locator("#brand-tag")).toHaveText("Calidad");
  await expect(page.locator("#mu-body tr[data-id]")).toHaveCount(3);
  await expect(page.locator("#mu-nuevo")).toBeHidden();
  await page.locator('#mu-body tr[data-id="m2"]').click();
  await expect(page.locator("#mu-save")).toBeHidden();
  await expect(page.locator('[data-k="enjuague1_gotas"]')).toBeDisabled();
  await expect(page.locator('[data-k="enjuague1_gotas"]')).toHaveValue("6");
  await expect(page.locator('[data-k="clo2_dioxon"]')).toHaveValue("0,12");
  expect(errores).toEqual([]);
});

// ---------- Fichaje (operario con legajo + PIN) ----------
async function fichaje(page, permisos, extra = {}) {
  const llamadas = [];
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const req = r.request(), url = new URL(req.url());
    const json = (b) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
    if (!url.host.endsWith("supabase.co")) return r.abort();
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const fn = url.pathname.replace("/rest/v1/rpc/", ""), body = JSON.parse(req.postData() || "{}");
      llamadas.push([fn, body]);
      if (fn === "login_empleado") return json({ ok: true, empleado: { legajo: 57, nombre: "Juan", apellido: "Perez", horario_id: null, locales_asignados: [] }, fichajes_hoy: [] });
      if (fn === "mi_equipo") return json({ ok: true, modo: "gps" });
      if (fn === "calidad_mis_permisos") return json({ ok: true, hoy: HOY, anio: ANIO, proximo_numero: 1, listas: {}, reclamos: false, acciones: false, muestreo_ajustes: [], muestreo_hoy: [], ...permisos });
      if (extra[fn]) return json(typeof extra[fn] === "function" ? extra[fn](body) : extra[fn]);
      return json({ ok: true });
    }
    return json([]);
  });
  return llamadas;
}
async function entrarFichaje(page, ruta = "/fichaje/") {
  await page.goto(ruta);
  await page.getByPlaceholder("Legajo").fill("57");
  await page.getByPlaceholder("PIN").first().fill("1234");
  await page.getByPlaceholder("PIN").first().press("Enter");
}

test("fichaje: el operario carga el muestreo del día; lo fuera se ve en rojo y le pide anotar qué se hizo", async ({ page }) => {
  const errores = [];
  page.on("pageerror", (e) => errores.push(e.message));
  const llamadas = await fichaje(page, { muestreo: true, muestreo_hoy: [{ hora: "08:10", lote: "1", responsable: "GOMEZ Ana" }] },
    { calidad_cargar_muestreo: { ok: true, id: "mue_x", fecha: HOY } });
  await entrarFichaje(page);
  await expect(page.locator("[data-btn-calidad]")).toHaveText(/Muestreo diario/);
  await page.click("[data-btn-calidad]");
  await expect(page.locator("[data-form-muestreo]")).toBeVisible();
  await expect(page.locator("[data-ya-hoy]")).toContainText("08:10 (GOMEZ Ana)");
  await expect(page.locator("[data-lote]")).toHaveValue(String(diaDelAnio(HOY)));
  await expect(page.locator("[data-grupo]")).toHaveCount(10);
  await page.fill('[data-k="lavado_temp"]', "70");
  await page.fill('[data-k="enjuague1_gotas"]', "7");
  await expect(page.locator('[data-param="enjuague1_gotas"]')).toHaveAttribute("data-estado", "fuera");
  await expect(page.locator('[data-k="enjuague1_gotas"]')).toHaveCSS("background-color", "rgb(254, 243, 199)");
  await page.fill('[data-k="clo2_dioxon"]', "0,12");
  await expect(page.locator('[data-param="clo2_dioxon"]')).toHaveAttribute("data-estado", "ok");
  await expect(page.locator('[data-k="clo2_dioxon"]')).toHaveCSS("background-color", "rgb(220, 252, 231)");
  await page.click("[data-todo-conforme]");
  await page.locator('[data-param="filtro_estado"] button[data-v="no"]').click();
  await expect(page.locator("[data-fuera]")).toContainText("1º enj.");
  await expect(page.locator("[data-fuera]")).toContainText("Filtro");
  // 1er toque: pide observación y no manda nada
  await page.click("[data-guardar-muestreo]");
  await expect(page.locator("[data-msg]")).toContainText("Anotá en Observaciones");
  expect(llamadas.filter((l) => l[0] === "calidad_cargar_muestreo").length).toBe(0);
  await page.fill("[data-obs]", "Se agregan 4 L de binal, una hora después da 9 gotas");
  await page.click("[data-guardar-muestreo]");
  await expect(page.locator("[data-muestreo-listo]")).toContainText("cargado");
  await expect(page.locator("[data-muestreo-listo]")).toContainText("Quedó fuera de referencia");
  const [, body] = llamadas.filter((l) => l[0] === "calidad_cargar_muestreo").pop();
  expect(body.p_legajo).toBe(57);
  expect(body.p_datos).toMatchObject({ lote: String(diaDelAnio(HOY)), observaciones: "Se agregan 4 L de binal, una hora después da 9 gotas" });
  expect(body.p_datos.valores).toMatchObject({ lavado_temp: 70, enjuague1_gotas: 7, clo2_dioxon: 0.12, filtro_estado: "no", tanque_cloro: "ok", picos_sin_rebalse: "ok" });
  expect(body.p_datos.valores.red_conductividad).toBeUndefined();
  expect(errores).toEqual([]);
});

test("fichaje: con reclamos y muestreo ve las dos pestañas; por el link de Calidad entra directo", async ({ page }) => {
  await fichaje(page, { muestreo: true, reclamos: true });
  await entrarFichaje(page, "/fichaje/?ir=calidad");
  await expect(page.locator("[data-calidad]")).toBeVisible();
  await expect(page.locator('[data-tab="reclamo"]')).toBeVisible();
  await page.click('[data-tab="muestreo"]');
  await expect(page.locator("[data-form-muestreo]")).toBeVisible();
  // un número mal escrito no se manda
  await page.fill('[data-k="lavado_temp"]', "7O");
  await expect(page.locator('[data-param="lavado_temp"]')).toHaveAttribute("data-estado", "mal");
  await page.click("[data-guardar-muestreo]");
  await expect(page.locator("[data-msg]")).toContainText("Temp. lavado");
});

// ---------- Tablero de Calidad (Indicadores) y Dashboards ----------
test("Indicadores de Calidad: sección Muestreo diario con KPIs, barras por mes, desvíos por parámetro, ClO₂ y semanales", async ({ page }) => {
  const errores = await abrirGestion(page, datos(), { email: "admin@anafer.test" });
  await page.locator("#home-grid .area-card", { hasText: "Calidad" }).click();
  await page.click("#tab-calidash");
  await expect(page.locator("#cd-mu")).toBeVisible();
  const k = page.locator("#cd-mu-kpis .cq-kpi");
  await expect(k.nth(0)).toContainText("3");                                   // muestreos del período (sin el anulado)
  await expect(k.nth(1)).toContainText("67%");                                 // 2 de 3 con algún valor fuera
  await expect(k.nth(1)).toContainText("2 de 3 muestreos");
  await expect(k.nth(3)).toContainText("67%");                                 // ClO₂ Dioxon en referencia: 2 de 3
  await expect(k.nth(5)).toContainText("0");                                   // semanales atrasados: se midieron hace 5 días
  await expect(page.locator("#cd-mu-evol .cq-vcol")).not.toHaveCount(0);
  await expect(page.locator("#cd-mu-param")).toContainText("ClO₂ Dioxon");
  await expect(page.locator("#cd-mu-param")).toContainText("1 / 3 · 33%");
  await expect(page.locator("#cd-mu-semanal")).toContainText("Alimentación (agua de red)");
  await expect(page.locator("#cd-mu-clo2 svg.mu-clo2 circle")).not.toHaveCount(0);
  await expect(page.locator("#cd-mu-clo2-sub")).toContainText("fuera de referencia");
  expect(errores).toEqual([]);
});

function diaDelMes(mesesAtras, dia) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - mesesAtras); d.setDate(dia); return iso(d); }
test("Dashboards: tarjeta de muestreos con desvío, lecturas de Sifoncito y alerta en el resumen", async ({ page }) => {
  const mu = [];
  // 6 meses todo bien (10 por mes) y el mes pasado el ClO₂ bajo en 8 de 10; el último muestreo, el 20 del mes pasado
  for (let m = 7; m >= 2; m--) for (let d = 1; d <= 10; d++) mu.push(mue(`a${m}_${d}`, diaDelMes(m, d)));
  for (let d = 11; d <= 20; d++) mu.push(mue(`b${d}`, diaDelMes(1, d), d <= 18 ? { clo2_dioxon: 0.07 } : {}));
  const db = datos({ calidad_muestreo: mu, calidad_reclamos: [{ id: "r1", numero: 1, fecha: diaDelMes(1, 5), producto: "B20A", estado: "Abierto" }], calidad_pac: [], tableros_opiniones: [] });
  const errores = await abrirGestion(page, db, { email: "admin@anafer.test" });
  await page.locator("#home-grid .area-card", { hasText: "Dashboards" }).click();
  // Resumen: la tarjeta de Calidad menciona el muestreo y cuenta las alertas
  await expect(page.locator(".tb-kpis-resumen")).toContainText("muestreo: 80% con desvío");
  await expect(page.locator(".tb-kpis-resumen .cq-kpi", { hasText: "Calidad" })).toContainText("alerta");
  await page.getByRole("button", { name: "🔬 Calidad" }).click();
  const card = page.locator("#tb-contenido .cq-kpi", { hasText: "Muestreos con desvío" });
  await expect(card).toContainText("80%");
  await expect(card).toContainText("promedio de los 6 meses anteriores: 0%");
  const lect = page.locator("#tb-contenido .tb-sif .tb-lect");
  await expect(lect).toContainText("ClO₂ (Dioxon) estuvo fuera de referencia en el 80%");
  await expect(lect).toContainText("no se carga hace");
  await expect(lect).toContainText("el 80% de los muestreos tuvo algún valor fuera de referencia");
  expect(errores).toEqual([]);
});
