import { expect, type Locator } from "@playwright/test";

// A portal can be visible before Radix has registered it as the top layer.
// Wait for its opening animation, focus and pointer access before sending Escape.
export async function dismissWithEscape(dialog: Locator) {
  await expect(dialog).toHaveAttribute("data-state", "open");
  await dialog.evaluate(async el => {
    await Promise.all(el.getAnimations().map(animation => animation.finished));
  });
  await expect(dialog).toHaveCSS("pointer-events", "auto");
  await expect.poll(() => dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
  await dialog.page().keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
}
