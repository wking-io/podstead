import { expect, test } from "@playwright/test";

test("pencil marks follow the theme and leave the cloud and footer links clickable", async ({ page }) => {
  await page.goto("/");
  const marks = page.locator(".pencil-ink > g > path");
  await page.locator(".pencil-ink").waitFor({ state: "attached" });
  await page.mouse.move(40, 32);
  await page.mouse.down();
  await page.mouse.move(140, 54, { steps: 12 });
  await page.mouse.up();
  await expect(marks).toHaveCount(3);
  const geometry = await marks.evaluateAll((paths) => paths.map((path) => path.getAttribute("d")));
  expect(new Set(geometry).size).toBe(3);

  const ink = await marks.first().evaluate((path) => getComputedStyle(path).fill);
  await page.getByRole("button", { name: /Change the colour theme/ }).click();
  await expect(marks).toHaveCount(3);
  await expect(marks.first()).not.toHaveCSS("fill", ink);
  expect(await marks.evaluateAll((paths) => paths.map((path) => path.getAttribute("d")))).toEqual(geometry);

  await page.locator(".site-footer").click({ position: { x: 24, y: 8 } });
  await expect(marks).toHaveCount(6);
  const docs = page.getByRole("link", { name: "Docs", exact: true });
  await expect(docs).toHaveCSS("cursor", "pointer");
  await page.route("https://podstead.wking.dev/docs/", (route) => route.fulfill({ body: "Docs" }));
  await docs.click();
  await expect(page).toHaveURL("https://podstead.wking.dev/docs/");
});
