// "No soy un robot" (Cloudflare Turnstile) en el ingreso: solo aparece si
// config.js tiene TURNSTILE_SITE_KEY, y el token viaja a Supabase en el login.
import { test, expect } from "@playwright/test";
import { baseDePrueba, abrirGestion, escrituras } from "../apoyo/gestion.js";

// Turnstile simulado: se resuelve solo al toque del botón "No soy un robot"
const TURNSTILE_FALSO = () => {
  window.TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
  window.__resets = 0;
  window.turnstile = {
    render(el, op) {
      const b = document.createElement("button");
      b.type = "button"; b.id = "ts-falso"; b.textContent = "No soy un robot";
      b.onclick = () => op.callback("token-" + (window.__resets + 1));
      el.appendChild(b);
      return "w1";
    },
    reset() { window.__resets++; },
  };
};

test("sin clave del sitio no se muestra nada y se entra como siempre", async ({ page }) => {
  const db = baseDePrueba({ __cuentas: { "admin@anafer.test": "clave123" } });
  await abrirGestion(page, db);
  await expect(page.locator("#login-captcha")).toBeHidden();
  await page.fill("#login-email", "admin@anafer.test");
  await page.fill("#login-password", "clave123");
  await page.click("#login-btn");
  await expect(page.locator("#view-home")).toBeVisible();
});

test("con clave: pide resolver el control y manda el token a Supabase", async ({ page }) => {
  await page.addInitScript(TURNSTILE_FALSO);
  const db = baseDePrueba({ __cuentas: { "admin@anafer.test": "clave123" }, __captchaObligatorio: true });
  const errores = await abrirGestion(page, db);
  await expect(page.locator("#login-captcha")).toBeVisible();
  await page.fill("#login-email", "admin@anafer.test");
  await page.fill("#login-password", "mala");
  await page.click("#login-btn");
  await expect(page.locator("#login-error")).toContainText("No soy un robot");      // todavía no lo resolvió
  await page.click("#ts-falso");
  await page.click("#login-btn");
  await expect(page.locator("#login-error")).toContainText("Email o contraseña incorrectos");
  const login1 = (await escrituras(page, "__login")).pop();
  expect(login1[2]).toEqual({ captchaToken: "token-1" });
  expect(await page.evaluate(() => window.__resets)).toBe(1);                      // token de un solo uso: se pide otro
  await page.click("#ts-falso");
  await page.fill("#login-password", "clave123");
  await page.click("#login-btn");
  await expect(page.locator("#view-home")).toBeVisible();
  expect(errores).toEqual([]);
});

test("Comercial también manda el token", async ({ page }) => {
  await page.addInitScript(TURNSTILE_FALSO);
  const db = baseDePrueba({ __cuentas: { "admin@anafer.test": "clave123" } });
  await abrirGestion(page, db, { ruta: "/comercial-dashboard.html" });
  await page.fill("#login-email", "admin@anafer.test");
  await page.fill("#login-password", "clave123");
  await page.click("#ts-falso");
  await page.click("#login-btn");
  await expect.poll(async () => (await escrituras(page, "__login")).length).toBe(1);
  expect((await escrituras(page, "__login"))[0][2]).toEqual({ captchaToken: "token-1" });
});

test("panel de RR.HH.: manda el token de Turnstile al ingresar", async ({ page }) => {
  await page.addInitScript(TURNSTILE_FALSO);
  let cuerpo = null;
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const url = r.request().url();
    if (/\/auth\/v1\/token\?grant_type=password/.test(url)) { cuerpo = JSON.parse(r.request().postData()); return r.fulfill({ status: 400, contentType: "application/json", body: '{"error":"invalid_grant"}' }); }
    return r.fulfill({ status: 200, contentType: "application/json", body: "[]" });
  });
  await page.goto("/fichaje/admin.html");
  await page.getByPlaceholder("Email").fill("rrhh@anafer.test");
  await page.getByPlaceholder("Contraseña").fill("x");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("No soy un robot", { exact: false }).last()).toBeVisible();   // pide resolverlo
  expect(cuerpo).toBeNull();
  await page.click("#ts-falso");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect.poll(() => cuerpo).not.toBeNull();
  expect(cuerpo.gotrue_meta_security).toEqual({ captcha_token: "token-1" });
  await expect(page.getByText("Email o contraseña incorrectos")).toBeVisible();
});
