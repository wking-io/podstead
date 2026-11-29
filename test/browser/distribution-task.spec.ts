import assert from "node:assert/strict";
import { Schema } from "effect";
import { Provider, DistributionInput } from "../../packages/contracts/src/index";
import type { AppBridge } from "@modelcontextprotocol/ext-apps/app-bridge";

declare global {
  interface Window {
    bridge: AppBridge;
    calls: Array<string>;
    requestedLink?: string;
    failLink?: boolean;
    failResult?: boolean;
    savedResult?: Parameters<NonNullable<AppBridge["onupdatemodelcontext"]>>[0];
  }
}

import type { Operation } from "../../packages/contracts/src/index";
import { operationData } from "../operation-response";
import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";

const origin = "http://localhost:8788";

test("distribution task tracks progress, preserves conflicts, and fits a phone without submitting", async ({
  page,
  request,
}) => {
  const slug = `distribution-task-${Date.now()}`;

  const op = async <K extends Operation, T>(name: K, data: T) => {
    const response = await request.post(`/api/v1/${name}`, { headers: { Origin: origin }, data });
    expect(response.ok(), await response.text()).toBe(true);

    return (await operationData(name, response)).value;
  };

  await op("create_podcast", {
    slug,
    title: "Distribution task show",
    idempotencyKey: crypto.randomUUID(),
  });
  const opened = await op("open_view", { slug, view: "distribution" });
  const calls: Array<string> = [];
  const errors: Array<string> = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/")) {
      calls.push(new URL(request.url()).pathname.split("/").at(-1) ?? "");
    }
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(opened.url);
  await expect(
    page.getByRole("heading", { name: "Distribute podcast", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Directories cannot fetch localhost feeds.", { exact: false }),
  ).toBeVisible();
  await expect(page.getByLabel("RSS feed")).toHaveValue(`${origin}/local/shows/${slug}/feed.xml`);
  // The design contract must survive Kumo's reset and the packaged stylesheet.
  await expect(page.getByRole("heading", { name: "Distribute podcast", exact: true })).toHaveCSS(
    "font-size",
    "20px",
  );
  await expect(page.getByRole("heading", { name: "Distribute podcast", exact: true })).toHaveCSS(
    "font-weight",
    "600",
  );
  await expect(page.locator("main")).toHaveCSS("font-size", "14px");
  await expect(page.getByRole("button", { name: "Spotify details", exact: true })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(
    page.getByRole("region", { name: "Spotify", exact: true }).getByLabel("Notes"),
  ).toBeHidden();

  const spotify = page.getByRole("region", { name: "Spotify", exact: true });
  const apple = page.getByRole("region", { name: "Apple Podcasts", exact: true });
  await apple.getByRole("button", { name: "Apple Podcasts details", exact: true }).click();
  await expect(apple.getByRole("link", { name: "Open Apple Podcasts" })).toHaveAttribute(
    "href",
    /submitfeed=/,
  );
  await spotify.getByRole("button", { name: "Spotify details", exact: true }).click();
  await spotify.getByLabel("Status").selectOption("listed");
  await spotify.getByLabel("Listening link").fill("https://open.spotify.com/show/Example123");
  await spotify.getByLabel("Notes").fill("Local test: already claimed.");
  await spotify.getByRole("button", { name: "Save progress", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Saved.");
  await page.reload();
  await spotify.getByRole("button", { name: "Spotify details", exact: true }).click();
  await expect(spotify.getByLabel("Status")).toHaveValue("listed");
  await expect(spotify.getByLabel("Notes")).toHaveValue("Local test: already claimed.");
  await expect(spotify.getByRole("link", { name: "View listing" })).toHaveAttribute(
    "href",
    "https://open.spotify.com/show/Example123",
  );

  // Another tab saves a newer revision; this view must preserve the owner's unsaved text.
  const report = await op("get_distribution", { slug });
  const destination = report.providers.find((p) => p.id === "spotify");
  assert.ok(destination);
  const saved = destination.record;
  await op("save_distribution", {
    slug,
    provider: "spotify",
    revision: saved.revision,
    record: {
      status: "needs_attention",
      listingUrl: saved.listingUrl,
      notes: "Saved by another tab",
    },
    idempotencyKey: crypto.randomUUID(),
  });
  await spotify.getByLabel("Notes").fill("My unsaved notes");
  await apple.getByRole("button", { name: "Apple Podcasts details", exact: true }).click();
  await apple.getByLabel("Notes").fill("Other platform edits");
  await page.getByRole("button", { name: "Refresh readiness" }).click();
  await expect(page.getByRole("status")).toContainText("Checks updated.");
  await expect(spotify.getByLabel("Notes")).toHaveValue("My unsaved notes");
  await spotify.getByRole("button", { name: "Spotify details", exact: true }).click();
  await spotify.getByRole("button", { name: "Save progress", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Your edits are still here");
  await expect(spotify.getByLabel("Notes")).toHaveValue("My unsaved notes");
  await spotify.getByRole("button", { name: "Reload" }).click();
  await expect(spotify.getByLabel("Notes")).toHaveValue("Saved by another tab");
  await expect(apple.getByLabel("Notes")).toHaveValue("Other platform edits");
  await spotify.getByLabel("Notes").fill("Merged progress");
  await spotify.getByRole("button", { name: "Save progress", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Saved.");

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `test-results/distribution-task-${width}.png`, fullPage: true });
  }

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");

  const lightCanvas = await page.evaluate(() => {
    document.documentElement.dataset.mode = "light";

    const main = document.querySelector("main");

    if (!main) {
      throw new Error("Missing task content");
    }

    return getComputedStyle(main).backgroundColor;
  });

  await page.evaluate(() => {
    document.documentElement.dataset.mode = "dark";
  });
  expect(
    await page.locator("main").evaluate((el) => getComputedStyle(el).backgroundColor),
  ).not.toBe(lightCanvas);

  const targets = await page
    .locator('[data-kumo-component="LinkButton"]:visible')
    .evaluateAll((links) => links.map((link) => link.getBoundingClientRect().height));

  expect(targets.every((height) => height >= 44)).toBe(true);
  await page.screenshot({ path: "test-results/distribution-task-dark.png", fullPage: true });
  await spotify.getByRole("button", { name: "Spotify details", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(
    spotify.getByRole("button", { name: "Spotify details", exact: true }),
  ).toHaveAttribute("aria-expanded", "false");
  expect([...new Set(calls)].sort()).toEqual([
    "capabilities",
    "get_distribution",
    "save_distribution",
  ]);
  expect(errors).toEqual([]);
});

test("a read-only agent can inspect distribution but cannot save progress", async ({
  page,
  request,
}) => {
  const slug = `distribution-read-${Date.now()}`;

  const op = async <K extends Operation, T>(name: K, data: T) => {
    const response = await request.post(`/api/v1/${name}`, { headers: { Origin: origin }, data });
    expect(response.ok(), await response.text()).toBe(true);

    return (await operationData(name, response)).value;
  };

  await op("create_podcast", {
    slug,
    title: "Read-only distribution",
    idempotencyKey: crypto.randomUUID(),
  });

  const grant = await op("create_grant", {
    shows: [slug],
    capabilities: ["podcasts:read"],
    idempotencyKey: crypto.randomUUID(),
  });

  try {
    await page.route("**/api/v1/*", (route) =>
      route.continue({
        headers: { ...route.request().headers(), Authorization: `Bearer ${grant.token}` },
      }),
    );
    await page.goto(`/task/index.html?view=distribution&slug=${slug}`);
    await expect(page.getByRole("heading", { name: "Readiness checks" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Read-only" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save progress", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Spotify details", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "Spotify", exact: true }).getByLabel("Status"),
    ).toBeDisabled();

    const forbidden = await request.post("/api/v1/save_distribution", {
      headers: { Origin: origin, Authorization: `Bearer ${grant.token}` },
      data: {
        slug,
        provider: "apple",
        revision: 0,
        record: { status: "not_submitted" },
        idempotencyKey: crypto.randomUUID(),
      },
    });

    expect(forbidden.status()).toBe(403);
  } finally {
    await op("revoke_grant", { id: grant.grant.id, idempotencyKey: crypto.randomUUID() });
  }
});

test("inline distribution uses the MCP Apps bridge for tools, links and saved results", async ({
  page,
  request,
}) => {
  const slug = `distribution-inline-${Date.now()}`;

  const created = await request.post("/api/v1/create_podcast", {
    headers: { Origin: origin },
    data: { slug, title: "Inline distribution", idempotencyKey: crypto.randomUUID() },
  });

  expect(created.ok()).toBe(true);

  const host = await build({
    stdin: {
      contents: `import {AppBridge,PostMessageTransport} from '@modelcontextprotocol/ext-apps/app-bridge';
      const iframe=document.querySelector('iframe');
      const bridge=new AppBridge(null,{name:'Distribution host',version:'1'},{openLinks:{},serverTools:{},updateModelContext:{}});
      window.calls=[];window.bridge=bridge;
      bridge.oncalltool=async p=>{window.calls.push(p.name);const r=await fetch('/api/v1/'+p.name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p.arguments)});const body=await r.json();return r.ok?{content:[],structuredContent:{result:body.value}}:{isError:true,structuredContent:{error:body.error},content:[{type:'text',text:body.error.message}]};};
      bridge.onopenlink=async p=>{if(window.failLink)throw new Error('Link unavailable');window.requestedLink=p.url;return {};};
      bridge.onupdatemodelcontext=async p=>{if(window.failResult)throw new Error('Host unavailable');window.savedResult=p;return {};};
      bridge.oninitialized=async()=>{await bridge.sendToolResult({content:[],structuredContent:{result:{context:{slug:${JSON.stringify(slug)},view:'distribution'}}}});};
      await bridge.connect(new PostMessageTransport(iframe.contentWindow,iframe.contentWindow));iframe.src='/__distribution-resource';`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
  });

  await page.route("**/__distribution-resource", async (route) =>
    route.fulfill({
      contentType: "text/html",
      body: await readFile("public/task/inline.html", "utf8"),
    }),
  );
  await page.route("**/__distribution-host.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: host.outputFiles[0].text }),
  );
  await page.route("**/__distribution-host", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<meta name="viewport" content="width=device-width,initial-scale=1"><iframe title="Distribution task" style="width:100%;height:900px;border:0"></iframe><script type="module" src="/__distribution-host.js"></script>',
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/__distribution-host");
  const frame = page.frameLocator("iframe");
  const spotify = frame.getByRole("region", { name: "Spotify", exact: true });
  await expect(spotify).toBeVisible();
  await page.evaluate(() => window.bridge.setHostContext({ theme: "dark" }));
  await expect(frame.locator("html")).toHaveAttribute("data-mode", "dark");
  await page.evaluate(() => window.bridge.setHostContext({ theme: "light" }));
  await expect(frame.locator("html")).toHaveAttribute("data-mode", "light");
  await spotify.getByRole("button", { name: "Spotify details", exact: true }).click();
  await spotify.getByRole("link", { name: "Open Spotify" }).click();
  await expect
    .poll(() => page.evaluate(() => window.requestedLink))
    .toBe("https://creators.spotify.com/");
  await page.evaluate(() => {
    window.failLink = true;
  });
  await spotify.getByRole("link", { name: "Open Spotify" }).click();
  await expect(spotify.getByRole("alert")).toContainText("This host could not open the link");
  await expect(spotify.locator(".r2cast-feedback-error")).toBeFocused();
  await page.evaluate(() => {
    window.failLink = false;
  });
  await spotify.getByLabel("Notes").fill("Prepared in the inline view");
  await spotify.getByRole("button", { name: "Save progress", exact: true }).click();
  await expect(frame.getByRole("status")).toContainText("Saved.");
  await expect.poll(() => page.evaluate(() => Boolean(window.savedResult))).toBe(true);

  const saved = Schema.decodeUnknownSync(
    Schema.Struct({ record: Schema.Struct({ notes: Schema.String }) }),
  )(
    JSON.parse(
      await page.evaluate(
        () => window.savedResult?.content?.find((block) => block.type === "text")?.text ?? "null",
      ),
    ),
  );

  expect(saved.record.notes).toBe("Prepared in the inline view");
  await page.evaluate(() => {
    window.failResult = true;
  });
  await spotify.getByLabel("Notes").fill("Saved even if the host is unavailable");
  await spotify.getByRole("button", { name: "Save progress", exact: true }).click();
  await expect(spotify.locator('[data-tone="warning"]')).toContainText(
    "Saved. Return to the agent",
  );
  await expect(spotify.getByRole("alert")).toHaveCount(0);
  await expect(spotify.getByRole("button", { name: "Save progress", exact: true })).toBeDisabled();
  await page.evaluate(() => {
    window.failResult = false;
  });
  await frame.getByRole("button", { name: "Return to agent" }).click();
  await expect(frame.getByRole("status")).toContainText("Sent to agent");

  const result = Schema.decodeUnknownSync(
    Schema.Struct({
      view: Schema.Literal("distribution"),
      providers: Schema.Array(
        Schema.Struct({
          id: Provider,
          status: DistributionInput.fields.status,
          listingUrl: Schema.String,
        }),
      ),
    }),
  )(
    JSON.parse(
      await page.evaluate(
        () => window.savedResult?.content?.find((block) => block.type === "text")?.text ?? "null",
      ),
    ),
  );

  expect(result.view).toBe("distribution");
  expect(result.providers).toHaveLength(4);
  expect(await page.evaluate(() => window.calls)).not.toContain("distribution_action");
});
