import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
import { operationData } from "../operation-response";
import { Schema } from "effect";
import { operations } from "../../packages/contracts/src/index";

test("inline upload recovers a lost acknowledgement after metadata edits without retransferring", async ({
  page,
  request,
}, testInfo) => {
  const slug = `inline-upload-${Date.now()}`;

  const created = await request.post("/api/v1/create_podcast", {
    headers: { Origin: "http://localhost:8788" },
    data: { slug, title: "Inline upload", idempotencyKey: crypto.randomUUID() },
  });

  expect(created.ok()).toBe(true);

  const host = await build({
    stdin: {
      contents: `import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';
        const iframe = document.querySelector('iframe');
        const bridge = new AppBridge(null, { name: 'Upload host', version: '1' }, { serverTools: {}, updateModelContext: {} });
        bridge.oncalltool = async (params) => {
          const response = await fetch('/api/v1/' + params.name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params.arguments) });
          const body = await response.json();
          return response.ok ? { content: [], structuredContent: { result: body.value } } : { isError: true, content: [], structuredContent: { error: body.error } };
        };
        bridge.onupdatemodelcontext = async () => ({});
        bridge.oninitialized = async () => bridge.sendToolResult({ content: [], structuredContent: { result: { context: { slug: ${JSON.stringify(slug)}, view: 'episode-create' } } } });
        await bridge.connect(new PostMessageTransport(iframe.contentWindow, iframe.contentWindow));
        iframe.src = '/__upload-resource';`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
  });

  const script = host.outputFiles.at(0);

  if (!script) {
    throw new Error("MCP upload host did not build.");
  }

  await page.route("**/__upload-resource", async (route) =>
    route.fulfill({
      contentType: "text/html",
      body: await readFile("public/task/inline.html", "utf8"),
    }),
  );
  await page.route("**/__upload-host.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: script.text }),
  );
  await page.route("**/__upload-host", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<iframe title="Upload task" style="width:100%;height:900px"></iframe><script type="module" src="/__upload-host.js"></script>',
    }),
  );

  let completions = 0;
  let parts = 0;
  page.on("request", (outgoing) => {
    if (new URL(outgoing.url()).pathname.endsWith(`/transfers/${slug}/part`)) {
      parts++;
    }
  });
  await page.route(`**/api/transfers/${slug}/complete?*`, async (route) => {
    completions++;
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "Transport", message: "Connection interrupted.", retryable: true },
      }),
    });
  });

  await page.goto("/__upload-host");
  const task = page.frameLocator("iframe");
  const audio = task.getByLabel("Finished audio");
  const file = testInfo.outputPath("episode.mp3");
  await writeFile(file, "ID3audio");
  await audio.setInputFiles(file);
  await expect(task.getByRole("alert")).toContainText("Connection interrupted.");
  await task.getByLabel("Episode title").fill("Edited while retrying");
  await audio.setInputFiles(file);
  await expect(
    task.getByText("Upload ready. Save a private revision to keep these changes."),
  ).toBeVisible();
  await expect(task.getByLabel("Episode title")).toHaveValue("Edited while retrying");
  expect(parts).toBe(1);
  expect(completions).toBe(1);
});

for (const recovery of ["different-file", "aborted-session", "busy-session"]) {
  test(`upload can restart after ${recovery}`, async ({ page, request }, testInfo) => {
    const slug = `restart-${Date.now()}`;

    const created = await request.post("/api/v1/create_podcast", {
      headers: { Origin: "http://localhost:8788" },
      data: { slug, title: "Upload recovery", idempotencyKey: crypto.randomUUID() },
    });

    expect(created.ok()).toBe(true);
    const keys: Array<string> = [];
    page.on("request", (outgoing) => {
      if (outgoing.url().endsWith("/api/v1/prepare_upload")) {
        keys.push(
          Schema.decodeUnknownSync(operations.prepare_upload.input)(outgoing.postDataJSON())
            .idempotencyKey,
        );
      }
    });
    const failedPart = `**/api/transfers/${slug}/part?*`;
    await page.route(failedPart, async (route) => {
      if (recovery === "aborted-session") {
        const abort = new URL(route.request().url());
        abort.pathname = abort.pathname.replace(/\/part$/, "");
        abort.searchParams.delete("part");

        const result = await request.delete(abort.href, {
          headers: { Origin: "http://localhost:8788" },
        });

        expect(result.ok()).toBe(true);
      }

      await route.fulfill({
        status: recovery === "different-file" ? 503 : 409,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: recovery === "different-file" ? "Transport" : "Conflict",
            message:
              recovery === "aborted-session" ? "Upload was aborted." : "Connection interrupted.",
            retryable: recovery !== "aborted-session",
          },
        }),
      });
    });
    await page.goto(`/task/index.html?view=episode-create&slug=${slug}`);
    const audio = page.getByLabel("Finished audio");
    const first = testInfo.outputPath("episode.mp3");
    await writeFile(first, "ID3audio");
    await audio.setInputFiles(first);
    await expect(page.getByRole("alert")).toContainText(
      recovery === "aborted-session" ? "Select the file again" : "Connection interrupted",
    );
    await page.unroute(failedPart);
    const second = recovery === "different-file" ? testInfo.outputPath("replacement.mp3") : first;

    if (recovery === "different-file") {
      await writeFile(second, "ID3replacement-audio");
    }

    await audio.setInputFiles(second);
    await expect(
      page.getByText("Upload ready. Save a private revision to keep these changes."),
    ).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(keys).toHaveLength(2);

    if (recovery === "busy-session") {
      expect(keys[1]).toBe(keys[0]);
    } else {
      expect(keys[1]).not.toBe(keys[0]);
    }
  });
}

for (const recovery of ["retry", "save-and-upload"]) {
  test(`optional preview and readiness failures recover via ${recovery} without losing edits`, async ({
    page,
    request,
  }) => {
    const slug = `preview-failure-${Date.now()}`;

    const created = await request.post("/api/v1/create_podcast", {
      headers: { Origin: "http://localhost:8788" },
      data: { slug, title: "Preview failure", idempotencyKey: crypto.randomUUID() },
    });

    expect(created.ok()).toBe(true);
    await page.goto(`/task/index.html?view=episode-create&slug=${slug}`);
    await page.getByLabel("Episode title").fill("Saved episode");
    await page.getByLabel("Finished audio").setInputFiles({
      name: "episode.mp3",
      mimeType: "audio/mpeg",
      buffer: Buffer.from("ID3audio"),
    });
    await expect(
      page.getByText("Upload ready. Save a private revision to keep these changes."),
    ).toBeVisible();
    const saving = page.waitForResponse("**/api/v1/save_episode");
    await page.getByRole("button", { name: "Save private revision", exact: true }).click();
    const saved = (await operationData("save_episode", await saving)).value;
    await page.route("**/api/v1/preview_asset", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "Transport", message: "Preview offline", retryable: true },
        }),
      }),
    );
    await page.route("**/api/v1/validate", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "Transport", message: "Checks offline", retryable: true },
        }),
      }),
    );
    await page.goto(`/task/index.html?view=episode-review&slug=${slug}&id=${saved.id}`);
    await expect(page.getByLabel("Episode title")).toHaveValue("Saved episode");
    await expect(page.getByRole("note")).toContainText(
      "Audio preview is unavailable. Readiness checks are unavailable.",
    );
    await page.getByLabel("Episode title").fill("Unsaved edit");
    await page.unroute("**/api/v1/validate");

    if (recovery === "save-and-upload") {
      await page.getByRole("button", { name: "Save private revision", exact: true }).click();
      await expect(page.getByRole("note")).toHaveText("Audio preview is unavailable.");
      await page.unroute("**/api/v1/preview_asset");
      await page.getByLabel("Finished audio").setInputFiles({
        name: "replacement.mp3",
        mimeType: "audio/mpeg",
        buffer: Buffer.from("ID3replacement"),
      });
      await expect(
        page.getByText("Upload ready. Save a private revision to keep these changes."),
      ).toBeVisible();
    } else {
      await page.unroute("**/api/v1/preview_asset");
      await page.getByRole("button", { name: "Retry media and checks", exact: true }).click();
    }

    await expect(page.getByRole("note")).toHaveCount(0);
    await expect(page.locator("audio")).toHaveAttribute("src", /preview/);
    await expect(page.getByLabel("Episode title")).toHaveValue("Unsaved edit");
  });
}

const srt = (text: string) => Buffer.from(`1\n00:00:01,000 --> 00:00:02,000\n${text}\n`);

test("episode review uploads, rejects, replaces and removes a transcript", async ({
  page,
  request,
}) => {
  const slug = `transcript-${Date.now()}`;

  const created = await request.post("/api/v1/create_podcast", {
    headers: { Origin: "http://localhost:8788" },
    data: { slug, title: "Transcripts", idempotencyKey: crypto.randomUUID() },
  });

  expect(created.ok()).toBe(true);

  const episode = await request.post("/api/v1/save_episode", {
    headers: { Origin: "http://localhost:8788" },
    data: {
      slug,
      id: crypto.randomUUID(),
      revision: 0,
      episode: { title: "Transcribed" },
      idempotencyKey: crypto.randomUUID(),
    },
  });

  const saved = (await operationData("save_episode", episode)).value;
  await page.goto(`/task/index.html?view=episode-review&slug=${slug}&id=${saved.id}`);
  const row = page.getByRole("button", { name: /^Transcripts/ });
  await expect(row).toContainText("None");
  await row.click();
  const picker = page.getByLabel("Transcript file");

  await picker.setInputFiles({
    name: "broken.srt",
    mimeType: "",
    buffer: Buffer.from("not a cue"),
  });
  await expect(page.getByRole("alert")).toContainText("This SRT file has no readable cues.");

  await picker.setInputFiles({ name: "episode.srt", mimeType: "", buffer: srt("Hello") });
  await expect(row).toContainText("SRT captions");

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace SRT captions" }).click();
  const replaced = page.waitForResponse("**/api/transfers/**/complete?**");
  await (await chooser).setFiles({ name: "fixed.srt", mimeType: "", buffer: srt("Hello again") });
  expect((await replaced).ok()).toBe(true);
  await page.getByRole("button", { name: "Save private revision", exact: true }).click();
  await expect(page.getByText("Saved.")).toBeVisible();

  const stored = await request.post("/api/v1/get_episode", {
    headers: { Origin: "http://localhost:8788" },
    data: { slug, id: saved.id },
  });

  const working = (await operationData("get_episode", stored)).value.working;
  expect(working.transcripts).toHaveLength(1);
  expect(working.transcripts[0]).toMatchObject({ captions: true, file: { bytes: 44 } });
  expect(working.guid).toBe(saved.guid);

  await page.getByRole("button", { name: "Remove SRT captions" }).click();
  await expect(row).toContainText("None");
});

test("initial metadata load can retry in place without an agent-return action in standalone views", async ({
  page,
  request,
}) => {
  const slug = `load-retry-${Date.now()}`;

  const created = await request.post("/api/v1/create_podcast", {
    headers: { Origin: "http://localhost:8788" },
    data: { slug, title: "Retry loaded show", idempotencyKey: crypto.randomUUID() },
  });

  expect(created.ok()).toBe(true);
  await page.route("**/api/v1/get_podcast", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "Transport", message: "Could not load podcast.", retryable: true },
      }),
    }),
  );
  await page.goto(`/task/index.html?view=show-setup&slug=${slug}`);
  await expect(page.getByRole("alert")).toContainText("Could not load podcast.");
  await page.unroute("**/api/v1/get_podcast");
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByLabel("Show title")).toHaveValue("Retry loaded show");
  await expect(page.getByRole("button", { name: "Return to agent", exact: true })).toHaveCount(0);
});

test("upload shows live part progress and cancels cleanly without losing edits", async ({
  page,
}) => {
  const part2Entered = Promise.withResolvers<void>();
  const releasePart2 = Promise.withResolvers<void>();

  await page.route("**/api/v1/*", async (route) => {
    const operation = route.request().url().split("/").at(-1);

    if (operation === "capabilities") {
      return route.fulfill({
        json: {
          value: {
            version: "0.1.0",
            actor: { id: "owner", kind: "owner" },
            operations: [
              {
                name: "save_episode",
                description: "",
                available: true,
                capability: "drafts:write",
                mutates: true,
              },
              {
                name: "prepare_upload",
                description: "",
                available: true,
                capability: "assets:upload",
                mutates: true,
              },
            ],
            features: {},
            scheduleRevocationPolicy: "Explicit",
          },
        },
      });
    }

    if (operation === "get_podcast") {
      return route.fulfill({
        json: {
          value: {
            show: {
              slug: "progress-show",
              revision: 1,
              title: "Progress Show",
              description: "",
              author: "",
              email: "",
              language: "en",
              categories: [{ category: "Technology" }],
              copyrightNotice: { mode: "automatic", holder: "" },
              explicit: false,
              type: "episodic",
              cover: null,
              feedLimit: 200,
              publicPages: false,
              website: null,
            },
            releasedShow: null,
            manifest: { generation: 0, show: null, episodes: {} },
            episodes: [],
            releases: [],
            next: null,
          },
        },
      });
    }

    if (operation === "validate") {
      return route.fulfill({ json: { value: { valid: true, checks: [] } } });
    }

    if (operation === "prepare_upload") {
      return route.fulfill({
        json: {
          value: {
            key: "audio/test.mp3",
            uploadId: "upload-1",
            type: "audio/mpeg",
            bytes: 16,
            partBytes: 8,
            state: "uploading",
            parts: [],
            partUrl: "http://localhost:8788/api/transfers/progress-show/part?id=u1",
            completeUrl: "http://localhost:8788/api/transfers/progress-show/complete?id=u1",
            abortUrl: "http://localhost:8788/api/transfers/progress-show?id=u1",
          },
        },
      });
    }

    return route.fulfill({
      status: 404,
      json: { error: { code: "NotFound", message: "Unknown" } },
    });
  });

  await page.route("**/api/transfers/progress-show/part?*", async (route) => {
    const part = new URL(route.request().url()).searchParams.get("part");

    if (part === "1") {
      return route.fulfill({ json: { partNumber: 1, etag: "etag-1" } });
    }

    part2Entered.resolve();
    await releasePart2.promise;

    return route.abort();
  });

  await page.goto("/task/index.html?view=episode-create&slug=progress-show");
  await page.getByLabel("Episode title").fill("Keep title after cancel");
  await page.getByLabel("Finished audio").setInputFiles({
    name: "episode.mp3",
    mimeType: "audio/mpeg",
    buffer: Buffer.from("0123456789abcdef"),
  });

  await part2Entered.promise;
  await expect(page.getByText("Uploading 50%… Keep this view open.")).toBeVisible();
  const cancelButton = page.getByRole("button", { name: "Cancel upload" });
  await expect(cancelButton).toBeVisible();
  await cancelButton.click();
  releasePart2.resolve();

  await expect(page.getByRole("status").filter({ hasText: "Upload cancelled." })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByLabel("Episode title")).toHaveValue("Keep title after cancel");
  await expect(page.getByLabel("Finished audio")).toBeFocused();
});
