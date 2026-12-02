import { expect, test } from "@playwright/test";

test("read, search, and navigate the docs on any screen", async ({ page }, testInfo) => {
  const errors: Array<string> = [];

  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/docs/");
  await expect(page.getByRole("heading", { name: "Podstead docs", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Podstead", exact: true }).first()).toHaveAttribute(
    "href",
    "/",
  );

  if (testInfo.project.name !== "desktop") {
    await page.getByRole("button", { name: "Open navigation" }).click();
    await expect(page.getByRole("dialog", { name: "Site navigation" })).toBeVisible();
    await page
      .getByRole("dialog", { name: "Site navigation" })
      .getByRole("link", { name: "How task views work", exact: true })
      .click();
    await expect(page).toHaveURL(/\/docs\/agents\/task-views\/$/);
    await expect(page.getByRole("dialog", { name: "Site navigation" })).not.toBeVisible();
  }

  await page.getByRole("button", { name: "Search documentation" }).click();
  await page.locator("[data-search-input]").fill("schedule");
  await page.locator("[data-search-results] a[href='/docs/guides/schedule/']").click();
  await expect(page).toHaveURL(/\/docs\/guides\/schedule\/$/);
  await expect(
    page.getByRole("heading", { name: "Schedule an episode", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Dark mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");
  await expect(page.locator("body")).toHaveJSProperty(
    "scrollWidth",
    await page.evaluate(() => window.innerWidth),
  );
  await page.screenshot({ path: testInfo.outputPath("schedule-dark.png"), fullPage: true });
  expect(errors).toEqual([]);
});

test("Markdown and onboarding have the right response headers", async ({ request }) => {
  const markdown = await request.get("/docs/agents/task-views/index.md");

  expect(markdown.status()).toBe(200);
  expect(markdown.headers()["content-type"]).toContain("text/markdown");
  expect(await markdown.text()).toContain(
    "choose one of seven built-in views and supply its context",
  );

  const index = await request.get("/llms.txt");

  expect(index.status()).toBe(200);
  expect(index.headers()["content-type"]).toContain("text/plain");
  expect(await index.text()).toContain("https://podstead.wking.dev/setup.md");

  const alias = await request.get("/llm.txt");

  expect(alias.url()).toBe(new URL("/llms.txt", index.url()).href);
  expect(alias.status()).toBe(200);

  const setup = await request.get("/setup.md");

  expect(setup.status()).toBe(200);
  expect(setup.headers()["x-robots-tag"]).toContain("noindex");
  expect(setup.headers()["cache-control"]).toBe("no-cache");

  const docs = await request.get("/docs/");

  expect(docs.status()).toBe(200);
  expect(docs.headers()["x-robots-tag"]).toBeUndefined();
  expect(docs.headers().link).toContain("/docs/llms.txt");
});
