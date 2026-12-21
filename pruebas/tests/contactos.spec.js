// Atención al cliente › Registro de contactos: carga rápida (pedido, reclamo de
// producto que pasa a Calidad), historial del cliente, pendientes con días
// abiertos, resolución, anulación, estadísticas y permisos.
import { test, expect } from "@playwright/test";
import { baseDePrueba, abrirGestion, escrituras } from "../apoyo/gestion.js";

const pad = (n) => String(n).padStart(2, "0");
function haceDias(n, h = 10) { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, 0, 0, 0); return d.toISOString(); }

function datos(extra = {}) {
  const ANT = baseDePrueba().app_config[0].roles;
  return baseDePrueba({
    __cuentas: { "admin@anafer.test": "clave123", "oficina@anafer.test": "clave123", "gerencia@anafer.test": "clave123" },
    app_config: [{ id: "auth", roles: [...ANT,
      { id: "oficina", nombre: "Oficina comercial", manageAccess: false, permisos: { contactos: "editar" } },
      { id: "gerencia", nombre: "Gerencia", manageAccess: false, permisos: { contactos: "ver", tableros: "ver" } }] }],
    usuarios: [...baseDePrueba().usuarios, { email: "oficina@anafer.test", activo: true, perfil: "oficina" }, { email: "gerencia@anafer.test", activo: true, perfil: "gerencia" }],
    comercial_contactos: [
      { id: "c1", numero: 1, fecha: haceDias(9), canal: "llamada", tipo: "servicio", motivo: "No enfría", cliente: "GARCIA MARTA", telefono: "2974111222", direccion: "Rivadavia 100", unidad: "Familia", detalle: "El dispenser no enfría", derivado_a: "Servicio técnico", estado: "pendiente", creado_por: "oficina@anafer.test" },
      { id: "c2", numero: 2, fecha: haceDias(3), canal: "whatsapp", tipo: "reclamo", motivo: "No pasó el repartidor", cliente: "GARCIA MARTA", telefono: "2974111222", detalle: "No le dejaron los bidones", derivado_a: "Reparto", estado: "en_curso", creado_por: "oficina@anafer.test",
        notas: [{ en: haceDias(2), por: "Juan", sector: "Reparto", texto: "Mañana pasa el camión", estado: "en_curso" }] },
      { id: "c3", numero: 3, fecha: haceDias(1, 9), canal: "whatsapp", tipo: "pedido", motivo: "", cliente: "LOPEZ SRL", estado: "resuelto", resuelto_en: haceDias(1, 9), creado_por: "oficina@anafer.test" },
      { id: "c4", numero: 4, fecha: haceDias(2, 16), canal: "llamada", tipo: "baja", motivo: "Precio", cliente: "RUIZ ANA", estado: "resuelto", creado_por: "oficina@anafer.test" },
      { id: "c5", numero: 5, fecha: haceDias(2, 11), canal: "llamada", tipo: "reclamo", motivo: "Demora en la entrega", cliente: "LOPEZ SRL", estado: "resuelto", resuelto_en: haceDias(1, 11), resolucion: "Se entregó al otro día", creado_por: "oficina@anafer.test" },
      { id: "c6", numero: 6, fecha: haceDias(2, 12), canal: "email", tipo: "consulta", motivo: "Precios", cliente: "X", estado: "resuelto", anulado_en: haceDias(1), anulado_por: "admin", motivo_anulacion: "repetido" },
    ],
    __rpc: { contactos_reclamos_calidad: [] },
    comercial_sectores: [
      { nombre: "Reparto", emails: ["reparto@empresa.test"], orden: 1, activo: true },
      { nombre: "Servicio técnico", emails: [], orden: 2, activo: true },
      { nombre: "Calidad", emails: ["calidad@empresa.test"], orden: 3, activo: true },
      { nombre: "Cobranzas", emails: [], orden: 4, activo: true },
    ],
    comercial_contactos_avisos: [{ id: 1, creado: haceDias(2), contacto_id: "c2", sector: "Reparto", tipo: "derivado", para: ["reparto@empresa.test"], ok: true }],
    ...extra,
  });
}
async function entrar(page, email, extra) {
  await page.addInitScript(() => {
    window.__FN = { "avisos-contactos": (b, DB) => { const c = DB.comercial_contactos.find((x) => x.id === b.contacto_id); const s = DB.comercial_sectores.find((x) => x.nombre === c.derivado_a);
      return { data: s && s.emails.length ? { ok: true, para: s.emails, sector: s.nombre } : { ok: false, sin_email: true, sector: c.derivado_a }, error: null }; } };
    window.__RPCFN = {
      calidad_lista: (a) => (a.p_id === "productos" ? ["B20A", "B12A"] : ["MG: cloro", "EE: insecto"]),
      contactos_buscar_cliente: (a) => (/pere/i.test(a.p_texto) ? [{ cliente: "PEREZ JUAN CARLOS", unidad: "Empresas" }] : []),
      contacto_a_calidad: (a, DB) => { const c = DB.comercial_contactos.find((x) => x.id === a.p_id); c.reclamo_id = "rec_x"; c.estado = "en_curso"; DB.__rpc.contactos_reclamos_calidad = [{ id: "rec_x", numero: 43, anio: 2026, estado: "Abierto" }]; return { ok: true, numero: 43, anio: 2026 }; },
    };
  });
  const errores = await abrirGestion(page, datos(extra), { email });
  const card = page.locator("#home-grid .area-card", { hasText: "Comercial" });
  if (await card.count()) await card.click();
  await expect(page.locator("#view-contactos")).toBeVisible();
  return errores;
}

test("carga rápida: pedido y reclamo de producto que pasa a Calidad; historial del cliente", async ({ page }) => {
  const errores = await entrar(page, "oficina@anafer.test");
  // la oficina solo ve Comercial › Atención al cliente (sin el tablero) y entra directo
  await expect(page.locator("#tab-tableros")).toBeHidden();
  await expect(page.locator("#tab-comercial-link")).toBeHidden();
  await expect(page.locator("#brand-tag")).toHaveText("Comercial");
  await expect(page.locator("#ct-carga")).toBeVisible();
  await expect(page.locator("#ct-campos")).toBeHidden();
  // pedido por WhatsApp
  await page.click('[data-canal="whatsapp"]');
  await page.click('[data-tipo="pedido"]');
  await expect(page.locator("#ct-pend")).not.toBeChecked();
  await page.fill("#ct-cliente", "Pere");
  await expect.poll(() => page.locator("#ct-clientes-dl option").evaluateAll((o) => o.map((x) => x.value))).toContain("PEREZ JUAN CARLOS");
  await page.fill("#ct-cliente", "PEREZ JUAN CARLOS");
  await page.locator("#ct-cliente").dispatchEvent("change");
  await expect(page.locator("#ct-unidad")).toHaveValue("Empresas");
  await page.fill("#ct-detalle", "2 bidones de 20 L para el jueves");
  await page.click("#ct-guardar");
  await expect(page.locator("#ct-msg")).toContainText("guardado (pedido)");
  let w = (await escrituras(page, "comercial_contactos")).map((x) => x[2]);
  expect(w.pop()).toMatchObject({ canal: "whatsapp", tipo: "pedido", cliente: "PEREZ JUAN CARLOS", unidad: "Empresas", estado: "resuelto", detalle: "2 bidones de 20 L para el jueves" });
  await expect(page.locator("#ct-campos")).toBeHidden();   // queda listo para el siguiente
  // el canal queda elegido
  await expect(page.locator('[data-canal="whatsapp"]')).toHaveClass(/on/);

  // reclamo de producto de un cliente conocido: avisa el historial y completa el teléfono
  await page.click('[data-canal="llamada"]');
  await page.click('[data-tipo="reclamo"]');
  await expect(page.locator("#ct-pend")).toBeChecked();
  await page.click("#ct-guardar");
  await expect(page.locator("#ct-msg")).toContainText("Elegí el motivo");
  // los motivos del producto son los de Calidad
  await expect(page.locator('#ct-motivo optgroup[label^="Del producto (DP"] option')).toHaveText(["MG: cloro", "EE: insecto", "Otro problema del producto"]);
  await page.selectOption("#ct-motivo", "No pasó el repartidor");
  await expect(page.locator("#ct-derivar")).toHaveValue("Reparto");
  await expect(page.locator("#ct-producto-box")).toBeHidden();
  await page.selectOption("#ct-motivo", "MG: cloro");
  await expect(page.locator("#ct-producto-box")).toBeVisible();
  await expect(page.locator("#ct-derivar")).toHaveValue("Calidad");
  await page.fill("#ct-cliente", "garcia marta");
  await page.locator("#ct-cliente").blur();
  await expect(page.locator("#ct-hist")).toContainText("2 veces");
  await expect(page.locator("#ct-hist")).toContainText("2 pendientes");
  await expect(page.locator("#ct-tel")).toHaveValue("2974111222");
  await page.click("#ct-guardar");
  await expect(page.locator("#ct-msg")).toContainText("elegí el producto");
  await page.selectOption("#ct-prod", "B20A");
  await page.fill("#ct-lote", "L345");
  await page.click("#ct-guardar");
  await expect(page.locator("#ct-msg")).toContainText("Pasó a Calidad como reclamo Nº 43");
  await expect(page.locator("#ct-msg")).toContainText("se cierra solo cuando Calidad lo cierre");
  await expect(page.locator("#ct-msg")).not.toContainText("Se avisó por mail");   // Calidad lo trabaja en su módulo, sin mail
  w = (await escrituras(page, "comercial_contactos")).map((x) => x[2]);
  const rec = w.pop();
  expect(rec).toMatchObject({ tipo: "reclamo", motivo: "MG: cloro", estado: "pendiente", derivado_a: "Calidad", canal: "llamada" });
  const rpc = (await escrituras(page, "__rpc")).filter((x) => x[1] === "contacto_a_calidad").map((x) => x[2]);
  expect(rpc).toEqual([{ p_id: rec.id, p_producto: "B20A", p_reclamo: "MG: cloro", p_lote: "L345", p_cantidad: 1, p_desvio: "Mal gusto" }]);
  const fn = (await escrituras(page, "__funciones")).filter((x) => x[1] === "avisos-contactos").map((x) => x[2]);
  expect(fn).toEqual([]);

  // servicio técnico: se deriva solo a Servicio técnico, que no tiene email → avisa que lo cargue
  await page.click('[data-tipo="servicio"]');
  await expect(page.locator("#ct-derivar")).toHaveValue("Servicio técnico");
  await expect(page.locator("#ct-derivar option:checked")).toHaveText("Servicio técnico (sin email)");
  await page.selectOption("#ct-motivo", "No enfría");
  await page.fill("#ct-cliente", "ROJAS LUIS");
  await page.click("#ct-guardar");
  await expect(page.locator("#ct-msg")).toContainText("Servicio técnico no tiene email");
  expect((await escrituras(page, "__funciones")).filter((x) => x[1] === "avisos-contactos")).toHaveLength(1);
  // en el registro figura con el número de Calidad
  await expect(page.locator(`#ct-body tr[data-id="${rec.id}"]`)).toContainText("Calidad Nº 43");
  await expect(page.locator(`#ct-body tr[data-id="${rec.id}"]`)).toContainText("En curso · en Calidad");
  expect(errores).toEqual([]);
});

test("pendientes: ordenados por antigüedad con días abiertos; resolver pide cómo se resolvió; anular", async ({ page }) => {
  const errores = await entrar(page, "oficina@anafer.test");
  await page.click('#ct-modos [data-modo="pendientes"]');
  await expect(page.locator("#ct-modos")).toContainText("Pendientes (2)");
  const filas = page.locator("#ct-body tr");
  await expect(filas).toHaveCount(2);
  await expect(filas.nth(0)).toContainText("No enfría");
  await expect(filas.nth(0).locator(".ct-sub.rojo")).toContainText(/hace (9|10) días/);
  await expect(filas.nth(1).locator(".ct-sub.amar").last()).toContainText(/hace (3|4) días/);
  await expect(filas.nth(1)).toContainText("⏳ Juan: Mañana pasa el camión");
  // resolver
  await filas.nth(0).click();
  await expect(page.locator("#ct-overlay")).toHaveClass(/show/);
  await page.selectOption("#ctm-estado", "resuelto");
  await page.click("#ctm-save");
  await expect(page.locator("#toast")).toContainText("cómo se resolvió");
  await page.fill("#ctm-resol", "Se cambió el equipo");
  await page.click("#ctm-save");
  await expect(page.locator("#ct-overlay")).not.toHaveClass(/show/);
  const w = (await escrituras(page, "comercial_contactos")).map((x) => x[2]).pop();
  expect(w).toMatchObject({ id: "c1", estado: "resuelto", resolucion: "Se cambió el equipo" });
  expect(w).not.toHaveProperty("numero");   // número, quién cargó y fechas los maneja la base
  await expect(page.locator("#ct-modos")).toContainText("Pendientes (1)");
  // pasar a Calidad un reclamo ya cargado: solo aparece en reclamos
  await page.locator("#ct-body tr").first().click();
  await expect(page.locator("#ctm-calidad")).toContainText("Pasar a Calidad");
  // respuestas del sector y avisos enviados; reenviar
  await expect(page.locator("#ctm-seg")).toContainText("Juan (Reparto)");
  await expect(page.locator("#ctm-seg")).toContainText("Aviso a Reparto");
  await page.click("#ctm-reenviar");
  await expect(page.locator("#toast")).toContainText("Se reenvió el aviso a Reparto");
  // anular
  await page.click("#ctm-anular");
  await page.fill("#anul-motivo", "Cargado dos veces");
  await page.click("#anul-ok");
  await expect(page.locator("#ct-modos")).toContainText("Pendientes");
  const a = (await escrituras(page, "comercial_contactos")).map((x) => x[2]).pop();
  expect(a).toMatchObject({ id: "c2", motivo_anulacion: "Cargado dos veces", anulado_por: "oficina@anafer.test" });
  expect(errores).toEqual([]);
});

test("estadísticas del período y registro con filtros y búsqueda", async ({ page }) => {
  const errores = await entrar(page, "admin@anafer.test");
  // Comercial: Atención al cliente + pestaña que lleva al Tablero comercial
  await expect(page.locator("#tab-contactos")).toBeVisible();
  await expect(page.locator("#tab-comercial-link")).toHaveAttribute("href", "comercial-dashboard.html");
  await page.selectOption("#ct-f-periodo", "30");
  // registro: el anulado no se cuenta
  await expect(page.locator("#ct-body tr")).toHaveCount(5);
  await page.fill("#ct-f-buscar", "garcia");
  await expect(page.locator("#ct-body tr")).toHaveCount(2);
  await page.fill("#ct-f-buscar", "");
  await page.selectOption("#ct-f-estado", "anulado");
  await expect(page.locator("#ct-body tr")).toHaveCount(1);
  await expect(page.locator("#ct-body tr")).toContainText("Anulado");
  await page.selectOption("#ct-f-estado", "");
  await page.click('#ct-modos [data-modo="estad"]');
  await expect(page.locator("#ct-kpis")).toContainText("Contactos5");
  await expect(page.locator("#ct-kpis")).toContainText("Reclamos2");
  await expect(page.locator("#ct-kpis")).toContainText("Altas / Bajas0 / 1");
  await expect(page.locator("#ct-kpis")).toContainText("Pendientes hoy2");
  await expect(page.locator("#ct-kpis")).toContainText("1 con 7 días o más");
  await expect(page.locator("#ct-b-tipo")).toContainText("Reclamo");
  await expect(page.locator("#ct-b-canal .barrow").first()).toContainText("Llamada");
  await expect(page.locator("#ct-b-baja")).toContainText("Precio");
  await expect(page.locator("#ct-b-clientes")).toContainText("GARCIA MARTA");
  await expect(page.locator("#ct-meses tbody tr").first()).toBeVisible();
  expect(errores).toEqual([]);
});

test("con permiso Ver: no hay carga ni botones de guardar", async ({ page }) => {
  const errores = await entrar(page, "gerencia@anafer.test");
  await expect(page.locator("#ct-carga")).toBeHidden();
  await page.locator("#ct-body tr").first().click();
  await expect(page.locator("#ctm-save")).toBeHidden();
  await expect(page.locator("#ctm-estado")).toBeDisabled();
  expect(errores).toEqual([]);
});

test("sin la tabla en Supabase avisa qué SQL falta", async ({ page }) => {
  await entrar(page, "admin@anafer.test", { __errores: { comercial_contactos: "Could not find the table 'public.comercial_contactos' in the schema cache" } });
  await expect(page.locator("#ct-aviso")).toContainText("comercial-contactos.sql");
});

test("✉ Sectores y avisos: cargar emails de cada sector", async ({ page }) => {
  const errores = await entrar(page, "oficina@anafer.test");
  await page.click("#ct-sectores-btn");
  await expect(page.locator("#cts-overlay")).toHaveClass(/show/);
  const filas = page.locator("#cts-lista .cts-fila");
  await expect(filas).toHaveCount(4);
  await filas.nth(1).locator(".cts-mails").fill("mantenimiento@empresa.test; otro");
  await page.click("#cts-save");
  await expect(page.locator("#cts-msg")).toContainText('Revisá el email "otro"');
  await filas.nth(1).locator(".cts-mails").fill("mantenimiento@empresa.test, Taller@empresa.test");
  await page.click("#cts-agregar");
  await filas.nth(4).locator(".cts-nom").fill("Depósito");
  await filas.nth(4).locator(".cts-mails").fill("deposito@empresa.test");
  await page.click("#cts-save");
  await expect(page.locator("#cts-overlay")).not.toHaveClass(/show/);
  const w = (await escrituras(page, "comercial_sectores")).map((x) => x[2]).pop();
  expect(w.find((x) => x.nombre === "Servicio técnico").emails).toEqual(["mantenimiento@empresa.test", "taller@empresa.test"]);
  expect(w.find((x) => x.nombre === "Depósito")).toMatchObject({ emails: ["deposito@empresa.test"], activo: true });
  await page.click('[data-tipo="reclamo"]');
  await expect(page.locator("#ct-derivar option")).toContainText(["Depósito"]);
  expect(errores).toEqual([]);
});

async function simularDrive(page) {
  const llamadas = [];
  await page.route(/\/functions\/v1\/adjuntos-drive$/, async (r) => {
    const req = r.request(), ct = req.headers()["content-type"] || "";
    let b;
    if (ct.includes("multipart/form-data")) {
      const cuerpo = req.postDataBuffer().toString("utf8");
      const campo = (n) => (cuerpo.match(new RegExp(`name="${n}"\\r\\n\\r\\n([^\\r]*)`)) || [])[1];
      b = { accion: campo("accion"), modulo: campo("modulo"), carpetas: JSON.parse(campo("carpetas") || "[]"), archivo: (cuerpo.match(/filename="([^"]+)"/) || [])[1] };
    } else b = JSON.parse(req.postData() || "{}");
    llamadas.push(b);
    if (b.accion === "subir") return r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, archivo: { id: "DRV" + llamadas.length + "abcdefghij", name: b.archivo, contentType: "image/png", sizeBytes: 9, unidad: true } }) });
    if (b.accion === "abrir") return r.fulfill({ contentType: "image/png", body: "x" });
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });
  return llamadas;
}
const PNG = { name: "bidon.png", mimeType: "image/png", buffer: Buffer.from("89504e470d0a1a0a", "hex") };

test("fotos: se suben a Drive (Comercial › Atención al cliente), van con el reclamo a Calidad y se agregan después", async ({ page }) => {
  const errores = await entrar(page, "oficina@anafer.test");
  const drive = await simularDrive(page);
  await page.click('[data-tipo="reclamo"]');
  await page.selectOption("#ct-motivo", "EE: insecto");
  await page.selectOption("#ct-prod", "B20A");
  await page.fill("#ct-cliente", "PAZ ANA");
  await page.setInputFiles("#ct-adj-input", PNG);
  await expect(page.locator("#ct-adj-lista")).toContainText("se sube al guardar");
  await page.click("#ct-guardar");
  await expect(page.locator("#ct-msg")).toContainText("📎 1 archivo en Drive");
  await expect(page.locator("#ct-msg")).toContainText("Pasó a Calidad");
  const subida = drive.find((x) => x.accion === "subir");
  expect(subida).toMatchObject({ modulo: "comercial", archivo: "bidon.png" });
  expect(subida.carpetas[0]).toBe("Atención al cliente " + new Date().getFullYear());
  expect(subida.carpetas[1]).toMatch(/^Contacto Nº /);
  const w = (await escrituras(page, "comercial_contactos")).map((x) => x[2]);
  expect(w.pop().adjuntos).toEqual([expect.objectContaining({ id: "DRV1abcdefghij", name: "bidon.png", modulo: "comercial", unidad: true })]);
  // la foto se sube ANTES de pasar a Calidad (así va con el reclamo)
  const orden = await page.evaluate(() => window.__S.escrituras.map((x) => x[0] === "__rpc" ? x[1] : x[0]).filter((x) => x === "comercial_contactos" || x === "contacto_a_calidad"));
  expect(orden.slice(-3)).toEqual(["comercial_contactos", "comercial_contactos", "contacto_a_calidad"]);
  // agregar una foto a un contacto ya cargado y abrirla
  await page.locator('#ct-body tr[data-id="c2"]').click();
  await page.setInputFiles("#ctm-adj-input", { ...PNG, name: "remito.png" });
  await page.click("#ctm-save");
  await expect(page.locator("#ct-overlay")).not.toHaveClass(/show/);
  expect((await escrituras(page, "comercial_contactos")).map((x) => x[2]).pop()).toMatchObject({ id: "c2", adjuntos: [expect.objectContaining({ name: "remito.png" })] });
  await expect(page.locator('#ct-body tr[data-id="c2"]')).toContainText("📎1");
  await page.locator('#ct-body tr[data-id="c2"]').click();
  const popup = page.waitForEvent("popup");
  await page.locator("#ctm-adj-lista a").click();
  await (await popup).close();
  expect(drive.find((x) => x.accion === "abrir")).toMatchObject({ modulo: "comercial" });
  expect(errores).toEqual([]);
});
