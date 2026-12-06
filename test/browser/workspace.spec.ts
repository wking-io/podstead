import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";
import { Schema } from "effect";
import { outputs } from "../../packages/contracts/src/index";
import { browserOrigin, freePort, uniqueSlug } from "../browser-server";

const exec = promisify(execFile);

const worker = browserOrigin();

test("a clean workspace previews and saves a real private revision, then renders an authored view", async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(180_000);
  const previewPort = await freePort();
  const preview = `http://127.0.0.1:${previewPort}`;
  const directory = await mkdtemp(join(tmpdir(), "podstead-workspace-browser-"));
  const workspace = join(directory, "workspace");
  const profile = join(directory, "connection.json");
  const slug = uniqueSlug("workspace");
  const errors: Array<string> = [];
  page.on("pageerror", (error) => errors.push(error.message));

  const environment = {
    ...process.env,
    PODSTEAD_URL: worker,
    PODSTEAD_MCP_TOKEN: "",
    PODSTEAD_MCP_TOKEN_FILE: "",
  };

  try {
    const created = await request.post("/api/v1/create_podcast", {
      headers: { Origin: worker },
      data: { slug, title: "Workspace rehearsal", idempotencyKey: crypto.randomUUID() },
    });

    expect(created.ok()).toBe(true);
    await exec(
      process.execPath,
      [resolve("packages/cli/dist/main.js"), "workspace", "init", workspace, "--local"],
      { env: environment },
    );
    await writeFile(profile, JSON.stringify({ url: worker }));
    const cli = join(workspace, "node_modules/@podstead/cli/dist/main.js");

    const child = spawn(
      process.execPath,
      [cli, "workspace", "dev", workspace, "--profile", profile, "--port", String(previewPort)],
      { env: environment, stdio: ["ignore", "pipe", "pipe"] },
    );

    let logs = "";
    child.stdout.on("data", (data: Buffer) => {
      logs += data.toString();
    });
    child.stderr.on("data", (data: Buffer) => {
      logs += data.toString();
    });

    try {
      await expect
        .poll(
          async () => {
            if (child.exitCode !== null) {
              throw new Error(logs);
            }

            return fetch(preview)
              .then((response) => response.status)
              .catch(() => 0);
          },
          { timeout: 30_000 },
        )
        .toBe(200);
      await page.goto(preview);
      await expect(page.getByRole("heading", { name: "Nothing to show yet" })).toBeVisible();

      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });

        for (const width of [320, 390, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          await page.screenshot({
            path: testInfo.outputPath(`workspace-empty-${width}-${colorScheme}.png`),
            fullPage: true,
          });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
        }
      }

      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

      const status = await page.evaluate(
        async (input) =>
          (
            await fetch("/api/v1/save_podcast", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(input),
            })
          ).status,
        {
          slug,
          idempotencyKey: crypto.randomUUID(),
          revision: 1,
          show: { title: "Saved from the workspace" },
        },
      );

      expect(status).toBe(200);
      await page.goto("about:blank");

      const saved = await exec(
        process.execPath,
        [cli, "podcast", "get", slug, "--profile", profile, "--json"],
        { env: environment },
      );

      const savedData = Schema.decodeUnknownSync(outputs.get_podcast)(JSON.parse(saved.stdout));
      expect(savedData.show.title).toBe("Saved from the workspace");
      expect(savedData.manifest.show).toBeNull();

      const source = `import {createRoot} from 'react-dom/client';
import {Effect} from 'effect';
import {createClient} from '@podstead/sdk';
import {TaskFrame,ResourceHeader,Section} from '@podstead/ui';
import {Text} from '@cloudflare/kumo/components/text';
import '@podstead/ui/style.css';
document.documentElement.dataset.mode=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
const sdk=createClient({url:location.origin});
const data=await Effect.runPromise(sdk.call('get_podcast',{slug:${JSON.stringify(slug)}}));
const root=document.getElementById('root');
if(!root)throw new Error('Missing root');
createRoot(root).render(<TaskFrame><ResourceHeader title="Review saved title" application="Podstead" subtitle={data.show.slug}/><Section title="Private revision"><Text>{data.show.title}</Text></Section><Section title="Published revision"><Text>{data.releasedShow?.title ?? 'Not published'}</Text></Section></TaskFrame>);`;

      await writeFile(join(workspace, "src/main.tsx"), source);
      await exec("npm", ["run", "build"], {
        cwd: workspace,
        env: environment,
        maxBuffer: 4 * 1024 * 1024,
      });
      await readFile(join(workspace, "dist/index.html"), "utf8");

      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });

        for (const width of [320, 390, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          await page.goto(preview);
          await expect(page.getByRole("heading", { name: "Review saved title" })).toBeVisible();
          await expect(page.getByText("Saved from the workspace", { exact: true })).toBeVisible();
          await expect(page.getByText("Not published", { exact: true })).toBeVisible();
          await page.screenshot({
            path: testInfo.outputPath(`workspace-authored-${width}-${colorScheme}.png`),
            fullPage: true,
          });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
        }
      }

      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      if (child.exitCode === null) {
        const stopped = once(child, "exit");
        child.kill("SIGTERM");
        await stopped;
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
