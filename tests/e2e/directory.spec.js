import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const fixture = {
  localities: [
    { id: "tafi-4137", locality_name: "Tafí del Valle", province_name: "Tucumán", department_name: "Tafí del Valle" },
    { id: "san-miguel", locality_name: "San Miguel de Tucumán", province_name: "Tucumán", department_name: "Capital" },
    { id: "cordoba-cap", locality_name: "Córdoba", province_name: "Córdoba", department_name: "Capital" },
  ],
  communities: [
    { id: "community-tafi", locality_id: "tafi-4137", display_name: "Tafí del Valle", status: "active", public_fields: { app_url: "https://community.example.test/tafi" } },
  ],
  postal_codes: [
    { id: "postal-tafi", locality_id: "tafi-4137", code: "4137", label: "Tafí del Valle", status: "active" },
    { id: "postal-san-miguel", locality_id: "san-miguel", code: "4000", label: "San Miguel de Tucumán", status: "active" },
    { id: "postal-cordoba", locality_id: "cordoba-cap", code: "5000", label: "Córdoba", status: "active" },
  ],
};

test.beforeEach(async ({ page }) => {
  await page.route("**/functions/v1/directory", route =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fixture) })
  );
  await page.goto("/directorio.html");
  await expect(page.locator("#province option")).toHaveCount(3);
});

test("selector de localidad disponible con todas las provincias", async ({ page }) => {
  const locality = page.locator("#locality");
  await expect(locality).toBeEnabled();
  await expect(locality.locator("option")).toHaveText([
    "Todas las localidades", "Córdoba", "San Miguel de Tucumán", "Tafí del Valle",
  ]);
  await locality.selectOption("tafi-4137");
  await expect(page.locator("#results .item")).toHaveCount(1);
  await expect(page.locator("#results")).toContainText("Tafí del Valle");
});

test("selectores y filtro por provincia", async ({ page }) => {
  await page.locator("#province").selectOption("Tucumán");
  await expect(page.locator("#locality")).toBeEnabled();
  await expect(page.locator("#locality option")).toHaveText([
    "Todas las localidades", "San Miguel de Tucumán", "Tafí del Valle",
  ]);
});

test("busca código 4137 y ofrece acceso a la comunidad", async ({ page }) => {
  await page.locator("#q").fill("4137");
  await page.locator("#searchButton").click();
  await expect(page.locator("#results")).toContainText("Tafí del Valle");
  await expect(page.locator("#results .tag")).toContainText("4137");
  await expect(page.locator(".community-entry-link")).toHaveAttribute("href", "https://community.example.test/tafi");
});

test("busca por nombre al pulsar Enter", async ({ page }) => {
  await page.locator("#q").fill("tafi del valle");
  await page.locator("#q").press("Enter");
  await expect(page.locator("#results")).toContainText("Tafí del Valle");
});

test("normaliza acentos y muestra estado vacío", async ({ page }) => {
  await page.locator("#q").fill("Cordoba");
  await expect(page.locator("#results")).toContainText("Córdoba");
  await page.locator("#q").fill("localidad inexistente");
  await expect(page.locator("#results")).toContainText("No encontramos coincidencias");
});

test("conserva la cinta argentina durante la búsqueda", async ({ page }) => {
  const ribbon = page.locator(".argentina-ribbon");
  await expect(ribbon).toBeVisible();
  await expect(ribbon).toHaveAttribute("aria-label", /bandera argentina/i);
  const before = await ribbon.evaluate(el => getComputedStyle(el).backgroundImage);
  await page.locator("#q").fill("4137");
  await page.locator("#searchButton").click();
  expect(await ribbon.evaluate(el => getComputedStyle(el).backgroundImage)).toBe(before);
});

test("auditoría básica de accesibilidad axe", async ({ page }) => {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
});

test("la vista móvil no genera desbordamiento horizontal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("#q")).toBeVisible();
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width);
});

test("el directorio real conserva el código 4137 y el acceso comunitario", async ({ request }) => {
  const response = await request.get("https://xmkztxreosmcaffrikfd.supabase.co/functions/v1/directory", {
    headers: {
      apikey: "sb_publishable_vFVYnxjkmtnGCJVC1HgToQ_sjjcwkzq",
      Origin: "https://racam-argentina.vercel.app",
    },
    timeout: 30000,
  });
  expect(response.ok()).toBeTruthy();
  const payload = await response.json();
  expect(Array.isArray(payload.localities)).toBeTruthy();
  expect(Array.isArray(payload.communities)).toBeTruthy();
  expect(Array.isArray(payload.postal_codes)).toBeTruthy();

  const postal = payload.postal_codes.find(item => item.code === "4137" && item.status === "active");
  expect(postal, "Debe existir el código postal activo 4137 en el directorio real").toBeTruthy();
  const locality = payload.localities.find(item => String(item.id) === String(postal.locality_id));
  expect(locality?.locality_name).toMatch(/Tafí del Valle/i);
  const community = payload.communities.find(item =>
    String(item.locality_id) === String(locality.id) && item.status === "active"
  );
  expect(community, "Tafí del Valle debe conservar su comunidad activa").toBeTruthy();
  const appUrl = community.public_fields?.app_url;
  expect(appUrl).toBeTruthy();
  expect(new URL(appUrl).protocol).toBe("https:");
});

for (const [label, url] of [
  ["publicación en LinkedIn", "https://es.linkedin.com/"],
  ["Instagram", "https://www.instagram.com/"],
]) {
  test(`el enlace a ${label} navega en la misma pestaña y permite volver`, async ({ page }) => {
    await page.route(url + "**", route =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<title>Destino externo de prueba</title>" })
    );
    const link = page.getByRole("link", { name: label });
    await expect(link).toBeVisible();
    await expect(link).not.toHaveAttribute("target", "_blank");
    await link.click();
    await expect(page).toHaveURL(new RegExp(new URL(url).hostname.replaceAll(".", "\\.")));
    await expect(page).toHaveTitle("Destino externo de prueba");
    await page.goBack();
    await expect(page).toHaveURL(/directorio\.html$/);
  });
}
