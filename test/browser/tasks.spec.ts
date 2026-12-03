import type { AppBridge } from "@modelcontextprotocol/ext-apps/app-bridge";
import { Schema } from "effect";
import { outputs, ErrorCode, Asset } from "../../packages/contracts/src/index";

declare global {
  interface Window {
    result?: Parameters<NonNullable<AppBridge["onupdatemodelcontext"]>>[0];
  }
}

import type { Operation } from "../../packages/contracts/src/index";
import { operationData } from "../operation-response";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { test, expect } from "@playwright/test";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { build } from "esbuild";
import { browserOrigin, uniqueSlug } from "../browser-server";

const origin = browserOrigin();

test("CLI publishes without a studio; task edits stay private and run in an MCP Apps host", async ({
  page,
  request,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "podstead-cli-flow-"));
  const slug = uniqueSlug("cli");

  const run = async <A>(schema: Schema.Codec<A>, ...args: Array<string>) =>
    Schema.decodeUnknownSync(schema)(
      JSON.parse(
        (
          await promisify(execFile)(
            process.execPath,
            [
              resolve("packages/cli/dist/main.js"),
              ...args,
              "--url",
              origin,
              "--profile",
              join(directory, "profile.json"),
              "--json",
            ],
            {
              env: {
                ...process.env,
                PODSTEAD_MCP_TOKEN: "",
                PODSTEAD_MCP_TOKEN_FILE: "",
              },
            },
          )
        ).stdout,
      ),
    );

  const input = async <T>(name: string, value: T) => {
    const path = join(directory, name + ".json");
    await writeFile(path, JSON.stringify(value));

    return path;
  };

  const op = async <K extends Operation, T>(name: K, data: T) => {
    const result = await request.post(`/api/v1/${name}`, { headers: { Origin: origin }, data });
    expect(result.ok(), await result.text()).toBe(true);

    return (await operationData(name, result)).value;
  };

  try {
    await run(
      outputs.create_podcast,
      "podcast",
      "create",
      slug,
      "--title",
      "CLI show",
      "--key",
      "create",
    );
    await expect(
      run(
        Schema.Json,
        "call",
        "get_podcast",
        "--file",
        await input("invalid-read", { slug, unexpected: true }),
      ),
    ).rejects.toThrow(/unexpected/);
    await page.goto("/");

    const png = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = c.height = 1400;

      return c.toDataURL("image/png").split(",")[1];
    });

    await writeFile(join(directory, "cover.png"), Buffer.from(png, "base64"));

    const cover = await run(
      Asset,
      "upload",
      slug,
      "cover.png",
      "--upload-root",
      directory,
      "--key",
      "cover",
    );

    const show = await run(
      outputs.save_podcast,
      "podcast",
      "update",
      slug,
      "--file",
      await input("show", {
        title: "CLI show",
        description: "Made headlessly",
        author: "Owner",
        email: "owner@example.com",
        cover,
      }),
    );

    const audio = await run(
      Asset,
      "upload",
      slug,
      resolve("test/fixtures/silence.mp3"),
      "--upload-root",
      resolve("test/fixtures"),
      "--key",
      "audio",
    );

    const episode = await run(
      outputs.save_episode,
      "episode",
      "create",
      slug,
      "--file",
      await input("episode", { title: "CLI episode", audio, duration: 1 }),
      "--key",
      "episode",
    );

    expect(
      (await run(outputs.validate, "episode", "validate", slug, "--id", episode.id)).valid,
    ).toBe(true);
    expect((await run(outputs.validate, "episode", "validate", slug)).valid).toBe(true);
    const openedShow = await run(outputs.open_view, "view", "show-setup", "--show", slug);
    expect(new URL(openedShow.url).searchParams.get("view")).toBe("show-setup");

    const release = await run(
      outputs.prepare_release,
      "release",
      "prepare",
      "--show",
      slug,
      "--show-revision",
      String(show.revision),
      "--episode",
      episode.id,
      "--revision",
      String(episode.revision),
      "--key",
      "prepare",
    );

    await run(
      outputs.publish_release,
      "release",
      "publish",
      "--show",
      slug,
      "--id",
      release.id,
      "--key",
      "publish",
    );
    await expect
      .poll(async () => {
        const f = await request.get(`/local/shows/${slug}/feed.xml`);

        return f.ok() && (await f.text()).includes("CLI episode");
      })
      .toBe(true);
    await page.goto(`/task/index.html?view=episode-review&slug=${slug}&id=${episode.id}`);
    await expect(page.getByLabel("Episode title")).toHaveValue("CLI episode");
    await expect(page.locator("audio")).toHaveAttribute("src", /\/api\/preview\//);
    await page.getByLabel("Episode title").fill("Private browser correction");
    await page.getByRole("button", { name: "Save private revision" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    expect(await (await request.get(`/local/shows/${slug}/feed.xml`)).text()).not.toContain(
      "Private browser correction",
    );
    let linkRequestsFail = true;
    let preparations = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/api/v1/prepare_release")) {
        preparations += 1;
      }
    });
    await page.route("**/api/v1/open_view", async (route) => {
      if (linkRequestsFail) {
        await route.fulfill({
          status: 503,
          json: { error: { code: "Storage", message: "Unavailable", retryable: true } },
        });
      } else {
        await route.continue();
      }
    });
    await page.getByRole("button", { name: "Prepare release", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: /^Release prepared/ })).toContainText(
      "Release prepared. Review links are unavailable.",
    );
    expect(preparations).toBe(1);
    linkRequestsFail = false;
    await page.getByRole("button", { name: "Retry follow-up", exact: true }).click();
    await expect(page.getByRole("link", { name: "Review publication" })).toBeVisible();
    expect(preparations).toBe(1);
    await page.unroute("**/api/v1/open_view");
    await page.setViewportSize({ width: 320, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: "test-results/task-review-mobile.png", fullPage: true });
    await page.goto(`/task/index.html?view=show-setup&slug=${slug}&id=${episode.id}`);

    const showPreparation = page.waitForResponse((response) =>
      response.url().endsWith("/api/v1/prepare_release"),
    );

    await page.getByRole("button", { name: "Prepare release", exact: true }).click();

    const preparedShow = Schema.decodeUnknownSync(
      Schema.Struct({ value: outputs.prepare_release }),
    )(await (await showPreparation).json()).value;

    expect(preparedShow.showRevision).not.toBeNull();
    expect(preparedShow.episodeId).toBeNull();
    expect(preparedShow.episodeRevision).toBeNull();
    expect(preparedShow.expectedEpisode).toBeNull();

    const local = new Client({ name: "Product CLI test", version: "1" });

    try {
      await local.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [
            resolve("packages/cli/dist/main.js"),
            "mcp",
            "--stdio",
            "--url",
            origin,
            "--profile",
            join(directory, "profile.json"),
          ],
          env: { PATH: process.env.PATH ?? "", PODSTEAD_MCP_TOKEN: "" },
        }),
      );

      const read = await local.callTool({
        name: "get_episode",
        arguments: { slug, id: episode.id },
      });

      expect(
        Schema.decodeUnknownSync(Schema.Struct({ result: outputs.get_episode }))(
          read.structuredContent,
        ).result.working.title,
      ).toBe("Private browser correction");

      const stale = await local.callTool({
        name: "save_episode",
        arguments: {
          slug,
          id: episode.id,
          revision: 1,
          episode: { title: "Stale" },
          idempotencyKey: "stale",
        },
      });

      expect(
        Schema.decodeUnknownSync(Schema.Struct({ error: Schema.Struct({ code: ErrorCode }) }))(
          stale.structuredContent,
        ).error.code,
      ).toBe("Conflict");
      const resource = await local.readResource({ uri: "ui://podstead/task-v1.html" });
      expect(resource.contents[0].mimeType).toContain("text/html");
    } finally {
      await local.close();
    }

    const host = await build({
      stdin: {
        contents: `import {AppBridge,PostMessageTransport} from '@modelcontextprotocol/ext-apps/app-bridge';
      const iframe=document.querySelector('iframe');const bridge=new AppBridge(null,{name:'Test host',version:'1'},{serverTools:{},updateModelContext:{}});
      bridge.oncalltool=async p=>{const r=await fetch('/api/v1/'+p.name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p.arguments)});const body=await r.json();return r.ok?{content:[{type:'text',text:JSON.stringify(body.value)}],structuredContent:{result:body.value}}:{isError:true,content:[{type:'text',text:body.error.message}]};};
      bridge.onupdatemodelcontext=async p=>{window.result=p;return {};};
      bridge.oninitialized=async()=>{await bridge.sendToolInput({arguments:{slug:${JSON.stringify(slug)},view:'episode-review',id:${JSON.stringify(episode.id)}}});await bridge.sendToolResult({content:[],structuredContent:{result:{context:{slug:${JSON.stringify(slug)},view:'episode-review',id:${JSON.stringify(episode.id)}}}}});};
      await bridge.connect(new PostMessageTransport(iframe.contentWindow,iframe.contentWindow));iframe.src='/__mcp-resource';`,
        resolveDir: process.cwd(),
      },
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
    });

    await page.route("**/__mcp-resource", async (route) =>
      route.fulfill({
        contentType: "text/html",
        body: await readFile("public/task/inline.html", "utf8"),
      }),
    );
    await page.route("**/__host.js", (route) =>
      route.fulfill({ contentType: "text/javascript", body: host.outputFiles[0].text }),
    );
    await page.route("**/__host", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<iframe title="Task" style="width:100%;height:900px"></iframe><script type="module" src="/__host.js"></script>',
      }),
    );
    await page.goto("/__host");
    const frame = page.frameLocator("iframe");
    await expect(frame.getByLabel("Episode title")).toHaveValue("Private browser correction");
    await frame.getByRole("button", { name: "Return to agent" }).click();
    await expect.poll(() => page.evaluate(() => Boolean(window.result))).toBe(true);
    const registry = await op("list_views", {});
    expect(registry.views).toHaveLength(7);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("show task creates private metadata and reports conflicts without losing form edits", async ({
  page,
  request,
}) => {
  const slug = uniqueSlug("task");
  await page.goto(`/task/index.html?view=show-setup&slug=${slug}`);
  await page.getByLabel("Show title").fill("Task show");
  const create = page.getByRole("button", { name: "Create podcast" });
  await expect(create).toBeEnabled();
  await create.focus();
  await expect(create).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Save private revision" })).toBeVisible();
  await request.post("/api/v1/save_podcast", {
    headers: { Origin: origin },
    data: {
      slug,
      revision: 1,
      show: { title: "Other editor" },
      idempotencyKey: crypto.randomUUID(),
    },
  });
  await page.getByLabel("Show title").fill("My unsaved changes");
  const save = page.getByRole("button", { name: "Save private revision" });
  await expect(save).toBeEnabled();
  await save.focus();
  await expect(save).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("changed");
  await expect(page.getByLabel("Show title")).toHaveValue("My unsaved changes");
});

for (const view of ["show-setup", "episode-review"] as const) {
  test(`${view} keeps a saved result and new edits when readiness refresh fails`, async ({
    page,
    request,
  }) => {
    const slug = uniqueSlug(`outcome-${view}`);

    const call = async <K extends Operation, T>(operation: K, data: T) => {
      const response = await request.post(`/api/v1/${operation}`, {
        headers: { Origin: origin },
        data,
      });

      expect(response.ok()).toBe(true);

      return (await operationData(operation, response)).value;
    };

    await call("create_podcast", { slug, title: "Original", idempotencyKey: "create" });

    const episode =
      view === "episode-review"
        ? await call("save_episode", {
            slug,
            id: crypto.randomUUID(),
            revision: 0,
            episode: { title: "Original" },
            idempotencyKey: "episode",
          })
        : null;

    await page.goto(
      `/task/index.html?view=${view}&slug=${slug}${episode ? `&id=${episode.id}` : ""}`,
    );

    const title = page.getByLabel(view === "show-setup" ? "Show title" : "Episode title", {
      exact: true,
    });

    await expect(title).toHaveValue("Original");
    let unavailable = true;
    await page.route("**/api/v1/validate", async (route) => {
      if (unavailable) {
        await route.fulfill({
          status: 503,
          json: { error: { code: "Storage", message: "Unavailable", retryable: true } },
        });
      } else {
        await route.continue();
      }
    });
    const saving = Promise.withResolvers<void>();
    const releaseSave = Promise.withResolvers<void>();
    let saves = 0;
    await page.route(
      `**/api/v1/${view === "show-setup" ? "save_podcast" : "save_episode"}`,
      async (route) => {
        saves += 1;
        saving.resolve();
        await releaseSave.promise;
        await route.continue();
      },
    );
    await title.fill("Submitted revision");
    await page.getByRole("button", { name: "Save private revision" }).click();
    await saving.promise;
    await title.fill("Keep these later edits");
    releaseSave.resolve();
    await expect(page.getByRole("status").filter({ hasText: /^Saved\./ })).toContainText(
      "Saved. Readiness checks are unavailable.",
    );
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(title).toHaveValue("Keep these later edits");

    const savedTitle = episode
      ? (await call("get_episode", { slug, id: episode.id })).working.title
      : (await call("get_podcast", { slug })).show.title;

    expect(savedTitle).toBe("Submitted revision");
    unavailable = false;
    await page.getByRole("button", { name: "Retry follow-up", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: /^Saved\./ })).toHaveText("Saved.");
    await expect(title).toHaveValue("Keep these later edits");
    expect(saves).toBe(1);
    await page.getByRole("button", { name: "Save private revision" }).click();
    await expect(page.getByRole("status").filter({ hasText: /^Saved\./ })).toHaveText("Saved.");
    expect(saves).toBe(2);
  });
}

test("creation refresh preserves edits made after the podcast was created", async ({ page }) => {
  const slug = uniqueSlug("creation-edits");
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let reads = 0;
  await page.route("**/api/v1/capabilities", async (route) => {
    reads += 1;

    if (reads === 2) {
      entered.resolve();
      await release.promise;
    }

    await route.continue();
  });
  await page.goto(`/task/index.html?view=show-setup&slug=${slug}`);
  await page.getByLabel("Show title", { exact: true }).fill("Created title");
  await page.getByRole("button", { name: "Create podcast", exact: true }).click();
  await entered.promise;
  await page.getByLabel("Show title", { exact: true }).fill("Edits during refresh");
  release.resolve();
  await expect(page.getByRole("status").filter({ hasText: "Podcast created." })).toBeVisible();
  await expect(page.getByLabel("Show title", { exact: true })).toHaveValue("Edits during refresh");
});
