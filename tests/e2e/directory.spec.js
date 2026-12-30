import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";

const fixture = {
  localities: [
    { id: "tafi-4137", locality_name: "Tafí del Valle", province_name: "Tucumán", department_name: "Tafí del Valle" },
    { id: "san-miguel", locality_name: "San Miguel de Tucumán", province_name: "Tucumán", department_name: "Capital" },
    { id: "cordoba-cap", locality_name: "Córdoba", province_name: "Córdoba", department_name: "Capital" },
    { id: "duplicate-test", locality_name: "Localidad de prueba", province_name: "Provincia de prueba", department_name: "Departamento de prueba" },
  ],
  communities: [
    { id: "community-tafi", locality_id: "tafi-4137", display_name: "RACAM VECINOS Tafí del Valle", status: "active", public_fields: { app_url: "https://community.example.test/tafi" } },
  ],
  postal_codes: [
    { id: "postal-tafi", locality_id: "tafi-4137", code: "4137", label: "Tafí del Valle", status: "active" },
    { id: "postal-san-miguel", locality_id: "san-miguel", code: "4000", label: "San Miguel de Tucumán", status: "active" },
    { id: "postal-cordoba", locality_id: "cordoba-cap", code: "5000", label: "Córdoba", status: "active" },
    { id: "postal-duplicate-test", locality_id: "duplicate-test", code: "4137", label: "Localidad de prueba", status: "active" },
  ],
};

const portalHtml = readFileSync(new URL("../../racam-argentina/index.html", import.meta.url), "utf8");
const nationalKey = portalHtml.match(/const SUPABASE_KEY="([^"]+)"/)?.[1];
if (!nationalKey) throw new Error("No se encontró la clave pública del proyecto nacional.");

test.beforeEach(async ({ page }) => {
  await page.route("**/functions/v1/national-directory", route =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fixture) })
  );
  await page.goto("/racam-argentina/index.html");
  await expect(page.locator("#province option")).toHaveCount(4);
});

test("el portal abre RACAM Argentina y carga filtros nacionales", async ({ page }) => {
  await expect(page).toHaveTitle(/Directorio Nacional \| RACAM Argentina/);
  await expect(page.getByRole("heading", { name: "RACAM ARGENTINA" })).toBeVisible();
  await expect(page.locator("#locality option")).toHaveText(["Todas las localidades", "Córdoba", "Localidad de prueba", "San Miguel de Tucumán", "Tafí del Valle"]);
});

test("el selector de provincia filtra localidades", async ({ page }) => {
  await page.locator("#province").selectOption("Tucumán");
  await expect(page.locator("#locality option")).toHaveText(["Todas las localidades", "San Miguel de Tucumán", "Tafí del Valle"]);
});

test("seleccionar localidad muestra CP 4137 y acceso comunitario", async ({ page }) => {
  await page.locator("#locality").selectOption("tafi-4137");
  await expect(page.locator("#results .item")).toHaveCount(1);
  await expect(page.locator("#results")).toContainText("Tafí del Valle");
  await expect(page.locator("#results .tag")).toContainText("4137");
  await expect(page.locator(".community-entry-link")).toHaveAttribute("href", "https://community.example.test/tafi");
});

test("buscar 4137 prioriza la comunidad de Tafí del Valle", async ({ page }) => {
  await page.locator("#q").fill("4137");
  await page.locator("#searchButton").click();
  await expect(page.locator("#results")).toContainText("Tafí del Valle");
  await expect(page.locator(".community-entry-link")).toHaveAttribute("href", "https://community.example.test/tafi");
});

test("la búsqueda ignora acentos y admite Enter", async ({ page }) => {
  await page.locator("#q").fill("Cordoba");
  await page.locator("#q").press("Enter");
  await expect(page.locator("#results")).toContainText("Córdoba");
  await page.locator("#q").fill("localidad inexistente");
  await page.locator("#q").press("Enter");
  await expect(page.locator("#results")).toContainText("No encontramos coincidencias");
});

test("las localidades sin comunidad muestran Próximamente", async ({ page }) => {
  await page.locator("#locality").selectOption("cordoba-cap");
  await expect(page.locator("#results")).toContainText("Próximamente");
  await expect(page.locator("#results .community-entry-link")).toHaveCount(0);
});

test("la bandera institucional local carga completa y permanece fija", async ({ page }) => {
  const ribbon = page.locator(".argentina-ribbon");
  const flag = ribbon.locator("img");
  await expect(ribbon).toBeVisible();
  await expect(ribbon).toHaveAttribute("aria-label", /bandera argentina/i);
  await expect(flag).toHaveAttribute("src", "/assets/bandera-argentina.svg?v=20261230");
  await expect(flag).toHaveAttribute("alt", /Sol de Mayo/i);
  await expect.poll(() => flag.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect.poll(() => ribbon.evaluate(el => getComputedStyle(el).position)).toBe("fixed");
  const before = await ribbon.boundingBox();
  await page.locator("#q").fill("4137");
  await page.locator("#searchButton").click();
  const after = await ribbon.boundingBox();
  expect(after.x).toBe(before.x);
  expect(after.width).toBe(before.width);
});

test("la bandera institucional se mantiene visible en Android y pantallas estrechas", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const ribbon = page.locator(".argentina-ribbon");
  await expect(ribbon).toBeVisible();
  const box = await ribbon.boundingBox();
  expect(box.x).toBe(0);
  expect(box.width).toBe(42);
  await expect.poll(() => ribbon.locator("img").evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
});

test("el portal mantiene accesibilidad básica", async ({ page }) => {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
});

test("la vista móvil no genera desbordamiento horizontal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("#q")).toBeVisible();
  const dimensions = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width);
});

test("los enlaces de LinkedIn e Instagram navegan en la misma pestaña", async ({ page }) => {
  for (const item of [
    { name: /publicación en LinkedIn/i, url: "https://es.linkedin.com/" },
    { name: "Instagram", url: "https://www.instagram.com/" },
  ]) {
    await page.route(item.url + "**", route => route.fulfill({ status: 200, contentType: "text/html", body: "<title>Destino externo de prueba</title>" }));
    const link = page.getByRole("link", { name: item.name });
    await expect(link).toBeVisible();
    await expect(link).not.toHaveAttribute("target", "_blank");
    await link.click();
    await expect(page).toHaveURL(new RegExp(new URL(item.url).hostname.replaceAll(".", "\\.")));
    await expect(page).toHaveTitle("Destino externo de prueba");
    await page.goBack();
    await expect(page).toHaveURL(/racam-argentina\/index\.html$/);
  }
});

test("el endpoint nacional real conserva CP 4137 y la comunidad activa", async ({ request }) => {
  const response = await request.get("https://rmttldhnccirmvxgbmzw.supabase.co/functions/v1/national-directory", {
    headers: { apikey: nationalKey, Origin: "https://racam-argentina.vercel.app" },
    timeout: 30000,
  });
  expect(response.ok()).toBeTruthy();
  const payload = await response.json();
  expect(Array.isArray(payload.localities)).toBeTruthy();
  expect(Array.isArray(payload.communities)).toBeTruthy();
  expect(Array.isArray(payload.postal_codes)).toBeTruthy();
  const locality = payload.localities.find(item => /Tafí del Valle/i.test(item.locality_name || ""));
  expect(locality, "Debe existir Tafí del Valle en el directorio nacional").toBeTruthy();
  const postal = payload.postal_codes.find(item =>
    item.code === "4137" && item.status === "active" && String(item.locality_id) === String(locality.id)
  );
  expect(postal, "Tafí del Valle debe conservar el CP activo 4137 aunque el catálogo tenga códigos repetidos").toBeTruthy();
  const community = payload.communities.find(item => String(item.locality_id) === String(locality.id) && item.status === "active");
  expect(community, "Tafí del Valle debe conservar su comunidad activa").toBeTruthy();
  expect(new URL(community.public_fields?.app_url).hostname).toBe("racam-vecinos.vercel.app");
});
