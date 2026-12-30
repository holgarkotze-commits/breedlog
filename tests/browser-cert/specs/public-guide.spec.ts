import { dismissWithEscape } from "../dialog";
import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("visitors can compare Premium without a payment or an account", async ({ page, baseURL }) => {
  if (!baseURL || !/^http:\/\/(127\.0\.0\.1|localhost):/.test(baseURL)) throw Error("Local test server required");
  const purchases: string[] = [];
  page.on("request", r => { if (r.url().includes("/api/billing/")) purchases.push(r.url()); });
  for (const width of [360, 768, 1366]) {
    await page.setViewportSize({ width, height: 820 });
    await page.goto("/?topic=growth&utm_source=field");
    const open = page.getByRole("button", { name: "Compare Premium" });
    const dialog = page.getByRole("dialog", { name: "Free or Premium?" });
    await open.click();
    await expect(dialog).toContainText("30 active animals");
    await expect(dialog).toContainText("N$799 / year");
    await expect(dialog).toContainText("up to 3 devices");
    await expect(dialog.getByRole("status")).toContainText("currently closed");
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ animations: "disabled", path: test.info().outputPath("plans-" + width + ".png") });
    await dismissWithEscape(dialog);
    await expect(page).toHaveURL(/topic=growth&utm_source=field/);
    await expect(open).toBeFocused();
  }
  const compare = page.getByRole("button", { name: "Compare Premium" });
  const modal = page.getByRole("dialog");
  await page.setExtraHTTPHeaders({ "x-browser-payment-fixture": "annual" });
  await compare.click();
  await expect(modal.getByRole("status")).toContainText("checkout is open");
  await dismissWithEscape(modal);
  // The service worker forwards API requests, so intercept at the context level.
  let unavailable = false;
  await page.context().route("**/api/public/plans", route => {
    unavailable = true;
    return route.fulfill({ status: 503 });
  });
  await compare.click();
  await expect(modal.getByRole("status")).toContainText("couldn’t check");
  expect(unavailable).toBe(true);
  await modal.getByRole("link", { name: "Sign in" }).click();
  await expect(page.getByTestId("form-login")).toBeVisible();
  await expect(modal).toHaveCount(1);
  expect(purchases).toEqual([]);
});

test("public dialogs preserve the page, campaign and unsent registration", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/?topic=growth&utm_source=field");
  const dialog = page.getByRole("dialog");
  for (const name of ["Terms", "Privacy", "Support"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(":focus")).toHaveCount(1);
    await expect(page).toHaveURL(/topic=growth&utm_source=field/);
    if (name === "Support") {
      const mail = dialog.getByRole("link", { name: "Contact support" });
      await expect(mail).toHaveAttribute("target", "_blank");
      await expect(mail).toHaveAttribute("href", /^mailto:support@stitchworx\.net\?subject=BREEDLOG%20support&body=.+/);
    }
    await dismissWithEscape(dialog);
  }
  await page.getByRole("button", {name:"How it works"}).click();
  await dialog.getByRole("link", { name: "Start my free flock book" }).click();
  await expect(page.locator('[role="dialog"]')).toHaveCount(1);
  await expect(dialog.getByTestId("form-register")).toBeVisible();
  await page.locator("#account-email").fill("guide@example.test");
  await dialog.getByRole("button", { name: "Privacy Policy" }).click();
  const privacy = page.getByRole("dialog", {name:"Privacy Policy"});
  await expect(privacy).toBeVisible();
  await expect(privacy.getByRole("button", {name:"Close"})).toBeFocused();
  await dismissWithEscape(privacy);
  await expect(dialog.getByTestId("form-register")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Privacy Policy" })).toBeFocused();
  await expect(page.locator("#account-email")).toHaveValue("guide@example.test");
  await expect(page.locator("#accepted-terms")).not.toBeChecked();
  await dismissWithEscape(dialog);
  await expect(page).toHaveURL(/topic=growth&utm_source=field/);
  await expect(dialog).toHaveCount(0);
  await page.getByRole("link", {name:"Sign in"}).click();
  await expect(dialog.getByTestId("form-login")).toBeVisible();
  await dialog.getByText("Forgot password?").click();
  await expect(dialog.getByTestId("form-recovery-request")).toBeVisible();
});

test("slideshow cycles through real campaign assets, supports pause and respects reduced motion", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toContainText("Even offline.");
  await expect(page.locator(".flock-photo[aria-hidden=false]")).toHaveAttribute("style", /lambing.webp/, { timeout: 12000 });
  await page.getByLabel("Pause slideshow").click();
  for (const name of ["Health", "Growth", "Lambing"]) {
    await page.getByRole("button", {name, exact:true}).click();
    await expect(page.locator(".flock-photo[aria-hidden=false]")).toHaveAttribute("style", new RegExp(name.toLowerCase() + ".webp"));
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByLabel("Play slideshow")).toBeVisible();
});

test("homepage guides require no signup and installation does not count as a request", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", req => {
    if (req.url().endsWith("/api/guide-downloads")) requests.push(req.postDataJSON().guide);
  });
  await page.setViewportSize({width: 360, height: 800});
  await page.goto("/?utm_source=field");
  await page.getByRole("button",{name:"Take the tour"}).click();
  await expect(page.getByRole("dialog",{name:"About BREEDLOG"})).toBeVisible();
  await dismissWithEscape(page.getByRole("dialog",{name:"About BREEDLOG"}));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(requests).toEqual([]);
  for (const id of ["manual","tour"]) {
    const pending = page.waitForEvent("download");
    await page.getByRole("link", {name: "Download " + id + " (PDF)"}).click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe("BREEDLOG-" + id + ".pdf");
    expect(await file.failure()).toBeNull();
    await expect(page).toHaveURL(/utm_source=field/);
  }
  await expect.poll(() => requests).toEqual(["manual","tour"]);
});

test("all tour screens load and both PDFs download, including both guides in the installed app offline", async ({page}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "About BREEDLOG" }).click();
  const dialog = page.getByRole("dialog");
  const choose = dialog.getByLabel("Choose slide");
  const chapters: {id:string;title:string;photo?:{alt:string;file:string}}[] =
    JSON.parse(await readFile("client/src/content/flock-tour.json", "utf8"));
  expect(chapters.length).toBeGreaterThanOrEqual(39);
  const guide = JSON.parse(await readFile("client/src/content/field-guide.json","utf8"));
  expect(chapters.map(c=>c.id)).toEqual(guide.map((c: {id:string})=>c.id));
  const files = chapters.flatMap(c=>c.photo ? [c.photo.file] : []);
  expect(files.length).toBeGreaterThanOrEqual(34);
  expect(new Set(files).size).toBe(files.length);
  const stage = dialog.locator('.tour-stage[aria-hidden="false"]');
  await expect(choose.locator("option")).toHaveCount(chapters.length);
  await expect(choose.getByRole("option", { name: /Ask BREEDLOG/ })).toHaveCount(1);
  await page.keyboard.press("ArrowRight");
  await expect(choose).toHaveValue("1");
  await stage.hover();
  await page.mouse.wheel(0, 130);
  await expect(choose).toHaveValue("2");
  await page.keyboard.press("Home");
  await expect(choose).toHaveValue("0");
  for (const width of [360, 1440]) {
    await page.setViewportSize({width, height: 820});
    for (let i=0;i<chapters.length;i++) {
      await choose.selectOption(String(i));
      await expect(stage.locator(".tour-text h3")).toHaveText(chapters[i].title);
      if (chapters[i].id === "ask") await expect(stage.locator(".tour-text")).toContainText("unavailable on Free");
      const photo = chapters[i].photo;
      if (photo) await expect(stage.getByAltText(photo.alt, {exact:true})).toHaveAttribute("src", "/guide/tour/" + photo.file);
      await stage.locator("img").evaluateAll(images => Promise.all(images.map(img => (img as HTMLImageElement).decode())));
      await expect(stage.locator(".tour-screen img")).toHaveAttribute("src", "/guide/tour/screens/" + chapters[i].id + ".png");
      expect(await stage.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    }
  }
  await dialog.getByLabel("Restart tour").click();
  await expect(choose).toHaveValue("0");
  await stage.getByLabel("Enlarge photograph").click();
  await expect(page.getByRole("dialog",{name:"Photograph"})).toBeVisible();
  await dismissWithEscape(page.getByRole("dialog",{name:"Photograph"}));
  await expect(stage.getByLabel("Enlarge photograph")).toBeFocused();
  await stage.getByLabel("Enlarge app screen").click();
  await expect(page.getByRole("dialog",{name:"App screen"})).toBeVisible();
  await dismissWithEscape(page.getByRole("dialog",{name:"App screen"}));
  await expect(stage.getByLabel("Enlarge app screen")).toBeFocused();
  await dialog.getByLabel("Tour progress").focus();
  await expect(dialog.getByLabel("Tour progress")).toBeFocused();
  await page.keyboard.press("End");
  await expect(choose).toHaveValue(String(chapters.length-1));
  await dialog.locator(".tour-track").evaluate(el => el.scrollLeft = 2 * el.clientWidth);
  await expect(choose).toHaveValue("2");
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), {timeout:15000}).toBe(true);
  const requests: string[] = [];
  page.on("request", req => {
    if (req.url().endsWith("/api/guide-downloads")) requests.push(req.url());
  });
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect.poll(() => page.evaluate(async () => (await caches.match("/guide/za/BREEDLOG-manual.pdf"))?.headers.get("content-type")), {timeout:15000}).toContain("application/pdf");
  for (const key of ["tour","manual"]) {
    if (key === "tour") {
      await expect.poll(() => page.evaluate(async () => (await caches.match("/guide/tour/BREEDLOG-tour.pdf"))?.headers.get("content-type")), {timeout:30000}).toContain("application/pdf");
      expect(requests).toHaveLength(0);
      await page.context().setOffline(true);
    }
    const file = "BREEDLOG-" + key + ".pdf";
    const folder = key === "tour" ? "tour" : "za";
    const download = page.waitForEvent("download", {timeout:10000});
    await dialog.locator('a[href="/guide/' + folder + '/' + file + '"]').click();
    const saved = await download;
    expect(saved.suggestedFilename()).toBe(file);
    const pdf = await readFile(await saved.path());
    expect(pdf.subarray(0,5).toString()).toBe("%PDF-");
    expect(pdf.equals(await readFile("client/public/guide/" + folder + "/" + file))).toBe(true);
  }
});
