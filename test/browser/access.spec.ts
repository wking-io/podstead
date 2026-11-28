import { test, expect } from "@playwright/test";

test("Access sign-in has no admin-key form and keeps review links across reauthentication", async ({
  page,
}) => {
  await page.route("**/api/session", (route) =>
    route.fulfill({ json: { mode: "access", configured: true, user: null } }),
  );
  const path = "/?show=access-show&view=distribution";
  await page.goto(path);
  await expect(page.getByRole("button", { name: "Continue with Cloudflare Access" })).toBeVisible();
  await expect(page.getByLabel("Admin key", { exact: true })).toBeHidden();

  const navigation = page.waitForURL(
    (url) => url.pathname === "/" && url.search.includes("show=access-show"),
    { waitUntil: "load" },
  );

  await page.getByRole("button", { name: "Continue with Cloudflare Access" }).click();
  await navigation;
  await expect(page).toHaveURL(new RegExp("show=access-show&view=distribution"));
  await page.screenshot({ path: "test-results/access-login.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Continue with Cloudflare Access" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Access session opens the studio, handles expired HTML responses, and signs out through Access", async ({
  page,
}) => {
  // The edge is simulated here; signed JWT verification is covered by runtime tests.
  await page.route("**/api/session", (route) =>
    route.fulfill({
      json: { mode: "access", configured: true, user: { email: "owner@example.com" } },
    }),
  );
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "A home for every story." })).toBeVisible();
  await expect(page.locator("#signed-in")).toHaveText("owner@example.com");
  await expect(page.getByLabel("Admin key", { exact: true })).toBeHidden();
  await page.route("**/api/shows", (route) =>
    route.fulfill({
      status: 401,
      contentType: "text/html",
      body: "<h1>Access login required</h1>",
    }),
  );
  await page.reload();
  await expect(page.getByRole("button", { name: "Continue with Cloudflare Access" })).toBeVisible();
  await expect(page.locator("#toast")).toContainText("Your session has ended");
  await page.unroute("**/api/shows");
  await page.getByRole("button", { name: "Continue with Cloudflare Access" }).click();
  await expect(page.getByRole("heading", { name: "A home for every story." })).toBeVisible();
  await page.route("**/cdn-cgi/access/logout", (route) =>
    route.fulfill({ contentType: "text/plain", body: "Signed out" }),
  );
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/cdn-cgi\/access\/logout$/);
});
