import { dismissWithEscape } from "../dialog";
import { expect, test, type Page } from "@playwright/test";

async function checkWidth(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}

test("campaign links, task examples and both entry paths work on phones and desktops", async ({ page }) => {
  for (const width of [360, 760, 768, 1586]) {
    await page.setViewportSize({ width, height: width === 1586 ? 992 : 844 });
    await page.goto("/?topic=lambing&utm_source=field");
    await expect(page.locator("h1")).toContainText("with which ewe?");
    if (width === 360) {
      await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15000 }).toBe(true);
      expect(await page.evaluate(() => (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).type)).toBe("navigate");
    }
    await page.evaluate(() => document.fonts.ready);
    await checkWidth(page);
    await page.getByRole("button", { name: /Growth Follow/ }).click();
    await expect(page.locator("h1")).toContainText("gaining weight?");
    await expect(page).toHaveURL(/topic=growth&utm_source=field/);
    await page.getByRole("button", { name: /Health Look/ }).click();
    await expect(page.locator("h1")).toContainText("last treated?");
    await page.getByRole("button", { name: "BREEDLOG home" }).click();
    await expect(page.locator("h1")).toContainText("Even offline.");
    await page.evaluate(async () => {
      await document.fonts.ready;
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    await page.screenshot({ animations: "disabled", path: test.info().outputPath("landing-" + width + ".png"), fullPage: true });
    await page.getByRole("button", { name: "How it works" }).click();
    await expect(page.getByRole("dialog")).toContainText("30 active animals");
    await dismissWithEscape(page.getByRole("dialog"));
    await page.getByRole("link", { name: "Sign in" }).click();
    await expect(page.getByTestId("form-login")).toBeVisible();
    await page.getByRole("button", { name: "Forgot password?" }).click();
    await expect(page.getByTestId("form-recovery-request")).toBeVisible();
    await page.goto("/");
    await page.getByRole("link", { name: "Start my free flock book" }).click();
    await expect(page.getByTestId("form-register")).toBeVisible();
    await checkWidth(page);
    await page.screenshot({ animations: "disabled", path: test.info().outputPath("register-" + width + ".png"), fullPage: true });
  }
});

test("Free workspace displays real herd totals, current weights and usable farm screens", async ({ page, baseURL }) => {
  if (!baseURL || !/^http:\/\/(127\.0\.0\.1|localhost):/.test(baseURL)) throw Error("Local test server required");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("link", { name: "Start my free flock book" }).click();
  await page.locator("#account-email").fill("field-" + Date.now() + "@example.test");
  await page.locator("#account-password").fill("Synthetic-local-only-password");
  await page.locator("#accepted-terms").check();
  await page.getByTestId("button-account-submit").click();
  // A click would scroll to an off-screen recovery panel and hide a broken signup.
  await expect(page.locator("#new-recovery-code")).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".flock-page")).toHaveCount(0);
  await page.locator("#saved-recovery-code").check();
  await page.getByTestId("button-save-recovery-code").click();
  await expect(page.getByTestId("button-trial-add-animals")).toBeVisible();
  const free = page.getByRole("region", { name: "Included on Free" });
  await expect(free).toContainText("30 active animals");
  await expect(free).toContainText("keep its history");
  await expect(free).toContainText("One signed-in device");
  await expect(free).not.toContainText(/Premium|printing|exports/i);
  await expect(page.getByText(/Printing and exporting records require Premium/)).toBeVisible();
  await expect(page.getByTestId("button-trial-settings")).toHaveAttribute("href", "/settings");
  for (const width of [320, 1440, 390]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.evaluate(() => document.fonts.ready);
    await checkWidth(page);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("button-trial-add-animals")).toBeInViewport({ ratio: 1 });
    for (const guide of ["tour", "manual"]) {
      await expect(page.getByRole("link", { name: "Download " + guide + " (PDF)" })).toBeVisible();
    }
    await page.screenshot({ animations: "disabled", path: test.info().outputPath(width === 390 ? "welcome.png" : "welcome-" + width + ".png"), fullPage: true });
  }
  await page.getByTestId("button-trial-add-animals").click();
  await expect(page.getByTestId("button-add-animal")).toBeVisible({ timeout: 15000 });
  let eweId: number | undefined;
  for (const animal of [
    { tagId: "EWE-101", sex: "ewe" }, { tagId: "RAM-201", sex: "ram" },
    { tagId: "LAMB-301", sex: "ewe", birthDate: new Date().toISOString().slice(0,10) },
    { tagId: "WETHER-401", sex: "wether", classification: "slaughter_cull", currentWeight: "42.5" },
    { tagId: "SOLD-501", sex: "ram", status: "sold" },
  ]) {
    const response = await page.request.post("/api/animals", { data: { status: "active", ...animal, ...(animal.tagId === "LAMB-301" ? { damId: eweId } : {}) } });
    expect(response.ok(), animal.tagId + " HTTP " + response.status()).toBeTruthy();
    if (animal.tagId === "EWE-101") eweId = (await response.json()).id;
  }
  const ai = await page.request.get("/api/ai/health");
  expect(ai.status()).toBe(403);
  expect(await ai.json()).toMatchObject({ code: "COMING_SOON" });
  for (const route of ["animals", "breeding", "health", "records", "analysis", "genetics", ""]) {
    await page.goto("/" + route);
    await expect(page.locator("main h1").first()).toBeVisible();
    await expect(page.getByText("BreedLog page failed to load")).toHaveCount(0);
    await checkWidth(page);
    await expect(page.getByRole("button", { name: /^Ask about |^Ask BreedLog/ })).toHaveCount(0);
    await expect(page.locator('[data-testid="button-export-herd"], [data-testid="btn-export-analysis-pdf"], [data-testid="btn-export-bloodlines-pdf"], [data-testid="btn-export-total-herd"]')).toHaveCount(0);
    if (!route) {
      await expect(page.locator('a[href="/animals?section=total"] h3')).toHaveText("4");
      await expect(page.locator('a[href="/animals?section=lambs"] h3')).toHaveText("1");
      await expect(page.getByTestId("cull-current-average")).toHaveText("42.5 kg");
      await expect(page.getByText("Sold 1", { exact: true })).toBeVisible();
      await expect(page.getByText("Open flock analysis")).toBeVisible();
    }
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ animations: "disabled", path: test.info().outputPath((route || "dashboard") + ".png") });
  }
  await page.goto("/lambs");
  await expect(page.getByTestId("input-search-lambs")).toBeVisible();
  await expect(page.getByTestId("button-export-lambs-pdf")).toHaveCount(0);
  await page.goto("/settings");
  await page.getByText("Data Management", { exact: true }).click();
  await expect(page.getByTestId("button-download-import-template")).toBeVisible();
  await expect(page.getByTestId("button-export-csv")).toHaveCount(0);
  await expect(page.getByTestId("button-export-pdf")).toHaveCount(0);
  await page.goto("/help");
  await expect(page.getByRole("heading", { name: "BREEDLOG user manual" })).toBeVisible();
  await page.getByText("1. Your flock at a glance", { exact: true }).click();
  await expect(page.getByText(/Enter an email you can access/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Download manual (PDF)" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download tour (PDF)" })).toBeVisible();
  await page.goto("/");
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.screenshot({ animations: "disabled", path: test.info().outputPath("desktop.png") });
  await page.getByText("Open flock analysis").click();
  await expect(page.getByTestId("page-title-data")).toBeVisible();

  // A whole-flock event is a snapshot. A sold animal stays on its record and
  // a later arrival must never appear as treated.
  const rows = await (await page.request.get("/api/animals")).json();
  const animalId = (tagId: string) => rows.find((animal: { tagId: string }) => animal.tagId === tagId).id;
  for (const [eventName, eventDate, tags] of [
    ["Flock check", "2026-03-02", ["EWE-101", "SOLD-501"]],
    ["Earlier check", "2026-01-01", ["EWE-101"]],
    ["Ram only", "2026-04-04", ["RAM-201"]],
  ] as const) {
    const response = await page.request.post("/api/flock-health-events", { data: {
      eventName, eventDate, productName: "Observation", route: "other", treatAllAnimals: tags.length > 1,
      treatments: tags.map(tag => ({ animalId: animalId(tag), route: "other" })),
    } });
    expect(response.status()).toBe(201);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/health");
  const search = page.getByRole("searchbox", { name: "Find treatments by exact tag" });
  await search.fill("EWE-10");
  await expect(page.getByText("No matching records", { exact: false })).toBeVisible();
  await search.fill("ewe-101");
  const entries = page.locator('[data-testid^="link-health-event-"]');
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toContainText("Flock check");
  await entries.first().click();
  await expect(page.getByTestId("link-animal-" + animalId("SOLD-501"))).toBeVisible();
  await expect(page.getByTestId("link-animal-" + animalId("RAM-201"))).toHaveCount(0);
  await expect(page.getByTestId("button-export-health-event")).toHaveCount(0);
  await page.getByTestId("link-animal-" + animalId("EWE-101")).click();
  await page.getByTestId("tab-health").click();
  await expect(page.getByRole("link", { name: /Flock check/ })).toBeVisible();
  await expect(page.getByText("Ram only")).toHaveCount(0);
  await expect(page.getByTestId("button-export-profile")).toHaveCount(0);
  // A direct load has no React Query history. Go offline before opening Health.
  await page.reload();
  await expect(page.getByTestId("tab-health")).toBeVisible();
  await page.context().setOffline(true);
  try {
    await page.getByTestId("tab-health").click();
    await expect(page.getByRole("link", { name: /Flock check/ })).toBeVisible();
    await expect(page.getByText("Ram only")).toHaveCount(0);
    await page.getByRole("link", { name: /Flock check/ }).click();
    await expect(page.getByTestId("text-event-name")).toHaveText("Flock check");
    await expect(page.getByTestId("link-animal-" + animalId("SOLD-501"))).toBeVisible();
  } finally {
    await page.context().setOffline(false);
  }
  await page.goto("/animals/" + animalId("LAMB-301"));
  await expect(page.getByText("EWE-101", { exact: true }).first()).toBeVisible();
  await page.getByTestId("tab-weights").click();
  for (const kg of ["12.5", "15.5"]) {
    await page.getByPlaceholder("New weight...").fill(kg);
    await page.getByTestId("button-add-weight").click();
    await expect(page.getByText(kg + " kg", { exact: true }).first()).toBeVisible();
  }
  await page.reload();
  await page.getByTestId("tab-weights").click();
  for (const kg of ["12.5", "15.5"]) await expect(page.getByText(kg + " kg", { exact: true }).first()).toBeVisible();
  await checkWidth(page);
});

test("stored light theme and installed app sign-in are preserved", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("breedlog_theme", "light");
    Object.defineProperty(navigator, "standalone", { value: true });
  });
  await page.goto("/");
  await expect(page.getByTestId("form-login")).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/light/);
});
