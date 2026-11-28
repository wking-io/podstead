import { Schema } from "effect";
import { outputs, ErrorCode } from "../../packages/contracts/src/index";

declare global {
  interface Window {
    result?: Parameters<
      NonNullable<
        import("@modelcontextprotocol/ext-apps/app-bridge").AppBridge["onupdatemodelcontext"]
      >
    >[0];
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

const origin = "http://localhost:8788";

test("CLI publishes without a studio; task edits stay private and run in an MCP Apps host", async ({
  page,
  request,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "r2cast-cli-flow-"));
  const slug = `cli-${Date.now()}`;

  const run = async (...args: string[]) =>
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
              R2CAST_MCP_TOKEN: "",
              R2CAST_MCP_TOKEN_FILE: "",
              R2CAST_ACCESS_TOKEN_FILE: "",
            },
          },
        )
      ).stdout,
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
    await run("podcast", "create", slug, "--title", "CLI show", "--key", "create");
    await expect(
      run("call", "get_podcast", "--file", await input("invalid-read", { slug, unexpected: true })),
    ).rejects.toThrow(/unexpected/);
    await page.goto("/");

    const png = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = c.height = 1400;

      return c.toDataURL("image/png").split(",")[1];
    });

    await writeFile(join(directory, "cover.png"), Buffer.from(png, "base64"));

    const cover = await run(
      "upload",
      slug,
      "cover.png",
      "--upload-root",
      directory,
      "--key",
      "cover",
    );

    const show = await run(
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
      "upload",
      slug,
      resolve("test/fixtures/silence.mp3"),
      "--upload-root",
      resolve("test/fixtures"),
      "--key",
      "audio",
    );

    const episode = await run(
      "episode",
      "create",
      slug,
      "--file",
      await input("episode", { title: "CLI episode", audio, duration: 1 }),
      "--key",
      "episode",
    );

    expect((await run("episode", "validate", slug, "--id", episode.id)).valid).toBe(true);
    expect((await run("episode", "validate", slug)).valid).toBe(true);
    const openedShow = await run("view", "show-setup", "--show", slug);
    expect(new URL(openedShow.url).searchParams.get("view")).toBe("show-setup");

    const release = await run(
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

    await run("release", "publish", "--show", slug, "--id", release.id, "--key", "publish");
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
    await page.setViewportSize({ width: 320, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: "test-results/task-review-mobile.png", fullPage: true });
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
          env: { PATH: process.env.PATH!, R2CAST_MCP_TOKEN: "" },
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
      const resource = await local.readResource({ uri: "ui://r2cast/task-v1.html" });
      expect(resource.contents[0].mimeType).toContain("text/html");
    } finally {
      await local.close();
    }

    // Real MCP Apps bridge, forwarding tools to the same authorized HTTP adapter.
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
  const slug = `task-${Date.now()}`;
  await page.goto(`/task/index.html?view=show-setup&slug=${slug}`);
  await page.getByLabel("Show title").fill("Task show");
  const create = page.getByRole("button", { name: "Create podcast" });
  await create.focus();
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
  await save.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("changed");
  await expect(page.getByLabel("Show title")).toHaveValue("My unsaved changes");
});
