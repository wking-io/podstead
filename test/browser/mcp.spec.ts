import assert from "node:assert/strict";
import { Schema } from "effect";
import { mcpData, legacyDraft } from "../mcp-response";
import { assetSchema, showSchema } from "../../src/model";
import { test, expect } from "@playwright/test";
import { readFile, writeFile, mkdtemp, copyFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

test("a local MCP agent uploads playable audio; the owner reviews and publishes it", async ({
  page,
  request,
}) => {
  const vars = await readFile(".dev.vars", "utf8");
  const token = vars.match(/^MCP_TOKEN=(.+)$/m)?.[1];
  assert.ok(token);
  const headers = { Origin: "http://localhost:8788" };
  const slug = `mcp-${Date.now()}`;

  const created = await request.post("/api/shows", {
    headers,
    data: { slug, title: "The Agent Show" },
  });

  expect(created.status()).toBe(201);

  const data = Schema.decodeUnknownSync(
    Schema.Struct({
      show: Schema.Struct({ ...showSchema.fields, slug: Schema.String, revision: Schema.Number }),
    }),
  )(await created.json());

  const session = Schema.decodeUnknownSync(
    Schema.Struct({ key: Schema.String, uploadId: Schema.String }),
  )(
    await (
      await request.post(`/api/shows/${slug}/uploads`, {
        headers,
        data: { type: "image/png", bytes: 5 },
      })
    ).json(),
  );

  const query = new URLSearchParams({ key: session.key, uploadId: session.uploadId });

  const part = Schema.decodeUnknownSync(
    Schema.Struct({ partNumber: Schema.Number, etag: Schema.String }),
  )(
    await (
      await request.put(`/api/shows/${slug}/uploads/part?${query}&part=1`, {
        headers,
        data: Buffer.from("cover"),
      })
    ).json(),
  );

  const cover = Schema.decodeUnknownSync(assetSchema)(
    await (
      await request.post(`/api/shows/${slug}/uploads/complete?${query}`, { headers, data: [part] })
    ).json(),
  );

  expect(
    (
      await request.put(`/api/shows/${slug}`, {
        headers,
        data: {
          revision: data.show.revision,
          show: {
            ...data.show,
            description: "Agent drafts, human approval.",
            author: "Host",
            email: "host@example.com",
            cover,
          },
        },
      })
    ).ok(),
  ).toBe(true);

  const root = await mkdtemp(join(tmpdir(), "r2cast-mcp-"));
  const filePath = join(root, "episode.mp3");
  await copyFile("test/fixtures/silence.mp3", filePath);
  const accessFile = join(root, "access.local.json");
  const accessCheck = join(root, "check-access.mjs");
  await writeFile(
    accessFile,
    JSON.stringify({
      CF_ACCESS_CLIENT_ID: "test-agent.access",
      CF_ACCESS_CLIENT_SECRET: "test-access-secret",
    }),
  );

  await writeFile(
    accessCheck,
    `
    const original = globalThis.fetch;
    globalThis.fetch = (input, options) => {
      const headers = new Headers(options?.headers ?? input?.headers);
      if (headers.get("CF-Access-Client-Id") !== "test-agent.access" || headers.get("CF-Access-Client-Secret") !== "test-access-secret")
        throw new Error("Missing Access service credentials");
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      process.stderr.write(url.pathname === "/mcp" ? "checked-mcp-access\\n" : "checked-upload-access\\n");
      return original(input, options);
    };
  `,
  );
  const client = new Client({ name: "browser-mcp-test", version: "1.0.0" });

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", accessCheck, resolve("scripts/mcp.mjs")],
    env: {
      PODSTEAD_URL: "http://localhost:8788",
      PODSTEAD_MCP_TOKEN: token,
      PODSTEAD_UPLOAD_ROOT: root,
      PODSTEAD_ACCESS_TOKEN_FILE: accessFile,
    },
    stderr: "pipe",
  });

  const errors: Array<string> = [];
  transport.stderr?.on("data", (chunk) => errors.push(String(chunk)));

  try {
    await client.connect(transport);
    expect((await client.listTools()).tools.map((t) => t.name)).toContain("upload_episode");

    const denied = await client.callTool({
      name: "upload_episode",
      arguments: {
        slug,
        filePath: resolve("test/fixtures/silence.mp3"),
        metadata: { title: "Outside folder" },
      },
    });

    expect(denied.isError).toBe(true);
    await symlink(resolve("test/fixtures/silence.mp3"), join(root, "outside.mp3"));
    expect(
      (
        await client.callTool({
          name: "upload_episode",
          arguments: {
            slug,
            filePath: join(root, "outside.mp3"),
            metadata: { title: "Outside symlink" },
          },
        })
      ).isError,
    ).toBe(true);

    const submitted = await client.callTool(
      {
        name: "upload_episode",
        arguments: {
          slug,
          filePath,
          metadata: {
            title: "Ready for review",
            description: "Notes prepared by the agent.",
            duration: 2,
          },
        },
      },
      { timeout: 120_000 },
    );

    expect(submitted.isError, JSON.stringify(submitted)).not.toBe(true);

    const result = Schema.decodeUnknownSync(legacyDraft)(mcpData(submitted));
    assert.ok(result.episode.audio);

    expect(result.episode.status).toBe("draft");
    const readiness = await client.callTool({ name: "get_distribution", arguments: { slug } });
    expect(readiness.isError).not.toBe(true);
    expect(
      Schema.decodeUnknownSync(Schema.Struct({ studioUrl: Schema.String }))(mcpData(readiness))
        .studioUrl,
    ).toContain("view=distribution");
    const publicPath = `/local/${result.episode.audio.key.replace(/^uploads\//, "media/")}`;
    expect((await request.get(publicPath)).status()).toBe(404);

    await page.goto(result.reviewUrl);
    const dialog = page.locator("#episode-dialog");
    await expect(dialog.getByRole("heading", { name: "Review agent draft" })).toBeVisible();
    await expect(dialog.locator("#review-notice")).toBeVisible();
    await expect(page.getByText("Needs review", { exact: true })).toBeVisible();
    await expect(dialog.getByLabel("Visibility")).toHaveValue("draft");
    await dialog.locator("audio").evaluate(async (audio: HTMLAudioElement) => {
      await audio.play();
    });
    await expect
      .poll(() => dialog.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime))
      .toBeGreaterThan(0);
    await page.screenshot({ path: "test-results/mcp-review.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: "test-results/mcp-review-mobile.png", fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await dialog.getByLabel("Episode title").fill("Reviewed by the host");
    await dialog.getByLabel("Visibility").selectOption("published");
    await dialog.getByRole("button", { name: "Approve & publish" }).click();
    await expect(dialog).not.toBeVisible();
    await expect
      .poll(async () =>
        (await (await request.get(`/local/shows/${slug}/feed.xml`)).text()).includes(
          "Reviewed by the host",
        ),
      )
      .toBe(true);
    expect((await request.get(publicPath)).status()).toBe(200);

    const retried = await client.callTool({
      name: "submit_episode_draft",
      arguments: {
        slug,
        key: result.episode.audio.key,
        uploadId: "not-the-real-upload",
        metadata: { title: "Cannot replace" },
      },
    });

    expect(retried.isError).toBe(true);
    expect(errors.join(" ")).not.toContain(token);
    expect(errors.join(" ")).not.toContain("test-access-secret");
    expect(errors.join(" ")).toContain("checked-mcp-access");
    expect(errors.join(" ")).toContain("checked-upload-access");
    await page.screenshot({ path: "test-results/mcp-approved.png", fullPage: true });
  } finally {
    await client.close();
    await rm(root, { recursive: true, force: true });
  }
});
