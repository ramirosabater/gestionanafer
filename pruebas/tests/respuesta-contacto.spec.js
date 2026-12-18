// Respuesta de un sector con el link del mail (sin usuario de Gestión):
// ve el caso, elige en curso / resuelto, escribe qué se hizo y su nombre.
import { test, expect } from "@playwright/test";

const TK = "a".repeat(64);
function caso(extra = {}) {
  return { ok: true, numero: 12, fecha: new Date().toISOString(), canal: "llamada", tipo: "reclamo", motivo: "No pasó el repartidor", cliente: "GARCIA MARTA",
    telefono: "297 411-1222", direccion: "Rivadavia 100", detalle: "No le dejaron los bidones", derivado_a: "Reparto", estado: "pendiente", notas: [], ...extra };
}
async function abrir(page, inicial, token = TK) {
  const estado = { c: inicial, llamadas: [] };
  const errores = [];
  page.on("pageerror", (e) => errores.push(e.message));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/rest/v1/rpc/contacto_publico") return r.fulfill({ contentType: "application/json", body: JSON.stringify(estado.c) });
    if (u.pathname === "/functions/v1/adjuntos-drive") { estado.drive = JSON.parse(r.request().postData()); return r.fulfill({ contentType: "image/png", body: "x" }); }
    if (u.pathname === "/rest/v1/rpc/contacto_responder") {
      const a = JSON.parse(r.request().postData()); estado.llamadas.push(a);
      estado.c = { ...estado.c, estado: a.p_estado, notas: [...estado.c.notas, { en: new Date().toISOString(), por: a.p_nombre, texto: a.p_texto, estado: a.p_estado }] };
      return r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, estado: a.p_estado }) });
    }
    return r.abort();
  });
  await page.goto("/respuesta-contacto.html?t=" + token);
  return { estado, errores };
}

test("el sector responde en curso y después resuelto", async ({ page }) => {
  const { estado, errores } = await abrir(page, caso());
  await expect(page.locator("#titulo")).toHaveText("Reclamo #12 · GARCIA MARTA");
  await expect(page.locator("#datos")).toContainText("Rivadavia 100");
  await expect(page.locator('#datos a[href="tel:2974111222"]')).toBeVisible();
  await page.click("#enviar");
  await expect(page.locator("#msg")).toContainText("en curso o resuelto");
  await page.click('[data-estado="en_curso"]');
  await page.fill("#texto", "Mañana pasa el camión");
  await page.click("#enviar");
  await expect(page.locator("#msg")).toContainText("Poné tu nombre");
  await page.fill("#nombre", "Juan");
  await page.click("#enviar");
  await expect(page.locator("#msg")).toContainText("está en curso");
  await expect(page.locator("#notas")).toContainText("Juan");
  await page.click('[data-estado="resuelto"]');
  await expect(page.locator("#texto-lbl")).toHaveText("Cómo se resolvió");
  await page.fill("#texto", "Se entregaron 2 bidones");
  await page.click("#enviar");
  await expect(page.locator("#cerrado")).toContainText("ya está resuelto");
  await expect(page.locator("#form")).toBeHidden();
  expect(estado.llamadas).toEqual([
    { p_token: TK, p_nombre: "Juan", p_texto: "Mañana pasa el camión", p_estado: "en_curso" },
    { p_token: TK, p_nombre: "Juan", p_texto: "Se entregaron 2 bidones", p_estado: "resuelto" },
  ]);
  expect(errores).toEqual([]);
});

test("link inválido o incompleto", async ({ page }) => {
  await abrir(page, { ok: false });
  await expect(page.locator("#error")).toContainText("ya no es válido");
  await page.goto("/respuesta-contacto.html?t=abc");
  await expect(page.locator("#error")).toContainText("incompleto");
});

test("ve las fotos del contacto con el código del link", async ({ page }) => {
  const { estado } = await abrir(page, caso({ adjuntos: [{ id: "DRVfoto123", name: "bidon.jpg", contentType: "image/jpeg" }] }));
  await expect(page.locator("#adjs")).toContainText("📷 bidon.jpg");
  const popup = page.waitForEvent("popup");
  await page.click("#adjs button");
  await (await popup).close();
  expect(estado.drive).toEqual({ accion: "contacto", t: TK, id: "DRVfoto123" });
});
