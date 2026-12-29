import { test, expect } from "@playwright/test";

for (const [width, height, theme] of [[390, 844, "dark"], [1366, 900, "light"]] as const) {
  test(`annual Premium checkout, interrupted return and verified access at ${width}px`, async ({ browser, baseURL }) => {
    if (!baseURL || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(baseURL)) throw Error("Loopback test server only");
    const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: "allow", locale: "en-NA",
      extraHTTPHeaders: { "x-browser-payment-fixture": "annual" } });
    const page = await context.newPage();
    let attempts = 0, redirects = 0;
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
    try {
      await context.addInitScript(mode => localStorage.setItem("breedlog_theme", mode), theme);
      // Intercept every request before it leaves this browser. A provider
      // navigation is rendered locally and is never forwarded to a real host.
      await context.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin === "https://fixture.today.com.na") {
          redirects++;
          return route.fulfill({ contentType: "text/html", body: "<title>Local checkout simulation</title><p>Local fixture</p>" });
        }
        if (url.origin !== baseURL) return route.fulfill({ status: 204 });
        if (url.pathname === "/api/billing/checkout-session") attempts++;
        if (url.pathname.startsWith("/api/")) {
          return route.continue({ headers: { ...route.request().headers(), "x-browser-payment-fixture": "annual" } });
        }
        return route.continue();
      });
      const email = "farm" + width + "-" + Date.now().toString(36) + "@example.test";
      const register = await context.request.post(baseURL + "/api/auth/register", {
        headers: { "x-browser-payment-fixture": "annual" },
        data: { email, password: "Local-only-registration", acceptedTerms: true },
      });
      expect(register.status()).toBe(201);
      await page.goto(baseURL + "/settings#premium");
      await expect(page).toHaveTitle(/breedlog/i);
      const card = page.locator("#premium");
      await expect(card).toContainText("N$799", { timeout: 20000 });
      await expect(card).toContainText("N$79.99");
      await expect(page.locator("vite-error-overlay")).toHaveCount(0);
      const upgrade = card.getByRole("button", { name: "Upgrade to Premium" });
      await card.scrollIntoViewIfNeeded();
      await expect(upgrade).toBeEnabled();
      await page.screenshot({ path: test.info().outputPath("annual-" + width + ".png"), animations: "disabled" });
      await card.locator("summary").click();
      await card.getByLabel("Display currency").selectOption("ZAR");
      await expect(card).toContainText("R799");
      await expect(upgrade).toHaveCount(0);
      await card.getByRole("button", { name: "View annual price in NAD" }).click();
      await expect(upgrade).toBeEnabled();
      await upgrade.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByLabel("Email")).toHaveValue(email);
      await expect(dialog).toContainText("No automatic renewal");
      await expect(dialog).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: test.info().outputPath("review-" + width + ".png"), animations: "disabled" });
      await dialog.getByLabel("First name").fill("Test");
      await dialog.getByLabel("Last name").fill("Farmer");
      await dialog.getByLabel("Mobile number").fill("0000000000");
      const submit = dialog.getByRole("button", { name: "Continue to PayToday" });
      await context.setOffline(true);
      await expect(submit).toBeDisabled();
      await context.setOffline(false);
      await expect(submit).toBeEnabled();
      const created = page.waitForResponse(resp => resp.url().endsWith("/api/billing/checkout-session"));
      await submit.click();
      const opened = await created;
      expect(opened.status()).toBe(201);
      await expect(page).toHaveTitle("Local checkout simulation");
      // The hosted navigation destroys the checkout response's browser context.
      // Discover the order through the signed-in workspace, just as a new tab would.
      const catalog = await context.request.get(baseURL + "/api/billing/catalog?currency=NAD", {
        headers: { "x-browser-payment-fixture": "annual" },
      });
      const order = (await catalog.json()).pendingOrder;
      expect(order).toMatch(/^BREEDLOG-[A-F0-9]{32}$/);
      expect(redirects).toBe(1);

      await page.goto(baseURL + "/api/billing/paytoday/return?order=" + order + "&status=success&token=fake");
      await expect(page).toHaveURL(baseURL + "/settings#premium");
      await expect(card).toContainText("Payment awaiting confirmation");
      await expect(upgrade).toHaveCount(0);
      await page.reload();
      await card.getByRole("button", { name: "Check payment status" }).click();
      await expect(card).toContainText("Premium is active");
      await expect(card).toContainText("Paid until");
      await expect(upgrade).toHaveCount(0);
      await page.getByText("Data Management", { exact: true }).click();
      await expect(page.getByTestId("button-export-csv")).toBeVisible();
      await expect(page.getByRole("button", { name: /Ask BreedLog/i })).toHaveCount(0);
      expect(attempts).toBe(1);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}
