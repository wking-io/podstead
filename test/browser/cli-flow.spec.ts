import { Schema } from "effect";
import { outputs, ErrorCode, Asset } from "../../packages/contracts/src/index";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { test, expect } from "@playwright/test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { browserOrigin, uniqueSlug } from "../browser-server";

const origin = browserOrigin();

test("CLI publishes without a studio, keeps corrections private and serves stdio MCP", async ({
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
    await run(
      outputs.save_episode,
      "call",
      "save_episode",
      "--file",
      await input("correction", {
        slug,
        id: episode.id,
        revision: episode.revision,
        episode: { title: "Private correction" },
        idempotencyKey: "correction",
      }),
    );
    expect(await (await request.get(`/local/shows/${slug}/feed.xml`)).text()).not.toContain(
      "Private correction",
    );

    const updatedShow = await run(
      outputs.save_podcast,
      "podcast",
      "update",
      slug,
      "--file",
      await input("show-update", {
        title: "CLI show",
        description: "Updated headlessly",
        author: "Owner",
        email: "owner@example.com",
        cover,
      }),
    );

    const preparedShow = await run(
      outputs.prepare_release,
      "release",
      "prepare",
      "--show",
      slug,
      "--show-revision",
      String(updatedShow.revision),
      "--key",
      "prepare-show",
    );

    expect(preparedShow.showRevision).toBe(updatedShow.revision);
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
      ).toBe("Private correction");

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
      expect((await local.listTools()).tools.map((t) => t.name)).not.toContain("open_view");
    } finally {
      await local.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
