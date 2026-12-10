// ⚙ → Acceso → 📧 Resumen semanal: lista de destinatarios, pausa, vista previa
// y prueba (la función resumen-semanal se simula).
import { test, expect } from "@playwright/test";
import { baseDePrueba, abrirGestion, escrituras } from "../apoyo/gestion.js";

function datos(extra = {}) {
  return baseDePrueba({
    resumen_semanal: [{ id: 1, destinatarios: ["gerencia@empresa.test"], activo: true }],
    resumen_semanal_envios: [
      { id: 2, creado: "2026-12-04T12:00:05Z", destinatarios: ["gerencia@empresa.test"], prueba: false, ok: true, error: "" },
      { id: 1, creado: "2026-11-27T12:00:05Z", destinatarios: ["gerencia@empresa.test"], prueba: false, ok: false, error: "Gmail respondió 403." },
    ],
    ...extra,
  });
}
// La función resumen-semanal simulada (responde según la acción)
async function conFuncion(page) {
  await page.addInitScript(() => {
    window.__FN = { "resumen-semanal": (body) => body.accion === "vista"
      ? { data: { ok: true, asunto: "Gestión Anafer · Resumen semanal del 11/12 · sin alertas", html: "<!DOCTYPE html><html><body><h1>Resumen semanal</h1></body></html>" }, error: null }
      : { data: { ok: true, enviados: 1 }, error: null } };
  });
}
async function abrir(page) {
  await page.click("#settings-btn");
  await page.click("#scatbtn-acceso");
  await page.click('#acc-tabs button[data-acc="resumen"]');
}

test("resumen semanal: lista de destinatarios, pausa, vista previa, prueba y últimos envíos", async ({ page }) => {
  await conFuncion(page);
  const errores = await abrirGestion(page, datos(), { email: "admin@anafer.test" });
  await abrir(page);
  await expect(page.locator("#rs-para")).toHaveValue("gerencia@empresa.test");
  await expect(page.locator("#rs-activo")).toBeChecked();
  await expect(page.locator("#rs-envios")).toContainText("✓ enviado");
  await expect(page.locator("#rs-envios")).toContainText("Gmail respondió 403.");
  // un email mal escrito no se guarda
  await page.fill("#rs-para", "gerencia@empresa.test, laura@empresa\nramiro@correo.test");
  await page.click("#rs-guardar");
  await expect(page.locator("#rs-msg")).toContainText("Revisá estos emails: laura@empresa");
  expect((await escrituras(page, "resumen_semanal")).length).toBe(0);
  // bien escritos (y sin repetir) se guardan
  await page.fill("#rs-para", "Gerencia@Empresa.test, laura@empresa.test\nramiro@correo.test; gerencia@empresa.test");
  await page.click("#rs-guardar");
  await expect(page.locator("#rs-msg")).toContainText("les llega a 3 personas");
  const g = (await escrituras(page, "resumen_semanal")).pop()[2];
  expect(g).toMatchObject({ id: 1, destinatarios: ["gerencia@empresa.test", "laura@empresa.test", "ramiro@correo.test"], activo: true, actualizado_por: "admin@anafer.test" });
  // pausar
  await page.uncheck("#rs-activo");
  await page.click("#rs-guardar");
  await expect(page.locator("#rs-msg")).toContainText("pausado");
  expect((await escrituras(page, "resumen_semanal")).pop()[2].activo).toBe(false);
  // vista previa: abre el mail en otra pestaña
  const [popup] = await Promise.all([page.waitForEvent("popup"), page.click("#rs-vista")]);
  await expect(popup.locator("h1")).toHaveText("Resumen semanal");
  await expect(page.locator("#rs-msg")).toContainText("Asunto: Gestión Anafer · Resumen semanal");
  // prueba: le llega a quien la pide
  await page.click("#rs-prueba");
  await expect(page.locator("#rs-msg")).toContainText("te mandé una prueba a admin@anafer.test");
  const llamadas = (await escrituras(page, "__funciones")).filter((x) => x[1] === "resumen-semanal").map((x) => x[2].accion);
  expect(llamadas).toEqual(["vista", "prueba"]);
  expect(errores).toEqual([]);
});

test("resumen semanal: sin la función publicada o sin el SQL, avisa qué falta", async ({ page }) => {
  const db = datos({ __errores: { resumen_semanal: 'relation "public.resumen_semanal" does not exist' } });
  const errores = await abrirGestion(page, db, { email: "admin@anafer.test" });
  await abrir(page);
  await expect(page.locator("#rs-aviso")).toContainText("resumen-semanal.sql");
  await page.click("#rs-prueba");
  await expect(page.locator("#rs-msg")).toContainText("Falta publicar la función resumen-semanal");
  expect(errores).toEqual([]);
});
