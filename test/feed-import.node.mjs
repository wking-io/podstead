import { NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { McpServer, InMemoryTransport } from "@modelcontextprotocol/server";
import { Client } from "@modelcontextprotocol/client";
import { inspectFeed, compareFeeds } from "../packages/cli/src/feed-import.ts";
import { publicUrl, publicAddresses } from "../packages/cli/src/public-download.ts";
import { readSnapshot, registerMigrationTools } from "../packages/cli/src/migration-tools.ts";

const xml = await readFile(new URL("./fixtures/migration.xml", import.meta.url), "utf8");

const url = "https://old.example.com/feed.xml";

const run = (effect) => Effect.runPromise(effect.pipe(Effect.provide(NodeServices.layer)));

await test("preserves original GUID text, dates and HTML, and reports lossy fields", async () => {
  const feed = await Effect.runPromise(inspectFeed(xml, url));
  assert.equal(feed.episodes[0].source.guid, "0001");
  assert.equal(feed.episodes[0].source.publishedAt, "2018-01-02T14:30:00.000Z");
  assert.equal(feed.episodes[0].episode.duration, 3723);
  assert.equal(feed.episodes[0].episode.contentEncoded, "<p>Original <strong>HTML</strong>.</p>");
  assert.deepEqual(feed.episodes[0].episode.contentLinks, [
    { href: "https://www.youtube.com/watch?v=T_QNF44ui34&t=5", label: "Watch on YouTube" },
  ]);
  assert.deepEqual(feed.episodes[0].transcripts, [
    {
      url: "https://old.example.com/transcript.srt",
      type: "application/x-subrip",
      language: null,
      captions: true,
    },
  ]);
  assert.deepEqual(feed.warnings, []);

  const untranscribed = await Effect.runPromise(
    inspectFeed(xml.replace(/<podcast:transcript[^>]*\/>/, ""), url),
  );

  assert.deepEqual(compareFeeds(feed, untranscribed), [
    "0001: transcripts differ (1 in the source, 0 in the replacement).",
  ]);

  const relabeled = await Effect.runPromise(
    inspectFeed(xml.replace(">Watch on YouTube<", ">Watch<"), url),
  );

  assert.deepEqual(compareFeeds(feed, relabeled), ["0001: contentLinks differs."]);

  const changed = await Effect.runPromise(
    inspectFeed(xml.replace("Original Episode", "Replaced").replace("2018", "2019"), url),
  );

  assert.equal(compareFeeds(feed, changed).length, 2);

  const truncated = await Effect.runPromise(
    inspectFeed(
      xml.replace(
        "</item>",
        '<podcast:transcript url="https://old.example.com/transcript.txt"/></item>',
      ),
      url,
    ),
  );

  assert.match(truncated.warnings[0], /transcript/);
  assert.notDeepEqual(compareFeeds(truncated, feed), []);

  const implicit = await Effect.runPromise(
    inspectFeed(
      xml.replace(
        '<guid isPermaLink="false">0001</guid>',
        "<guid>https://old.example.com/original</guid>",
      ),
      url,
    ),
  );

  assert.equal(implicit.episodes[0].source.guidIsPermaLink, true);

  const fallback = await Effect.runPromise(
    inspectFeed(xml.replace('<guid isPermaLink="false">0001</guid>', ""), url),
  );

  assert.equal(fallback.episodes[0].source.guid, "https://old.example.com/episode.mp3");
  assert.match(fallback.warnings[0], /no GUID/);
});

await test("keeps show categories and copyright, and flags changed or unknown values", async () => {
  const feed = await Effect.runPromise(inspectFeed(xml, url));
  assert.deepEqual(feed.show.categories, [
    { category: "Comedy", subcategory: "Improv" },
    { category: "Kids & Family", subcategory: "Parenting" },
  ]);
  assert.deepEqual(feed.show.copyrightNotice, { mode: "automatic", holder: "Will King" });

  const copyright = async (line) =>
    Effect.runPromise(inspectFeed(xml.replace("© 2024 Will King", line), url));

  assert.deepEqual(compareFeeds(feed, await copyright("© 2026 Will King")), []);

  const range = await copyright("Copyright 2019-2024 Wren &amp; Co");
  assert.deepEqual(range.show.copyrightNotice, { mode: "automatic", holder: "Wren & Co" });
  assert.deepEqual(compareFeeds(feed, range), ["Show copyright differs."]);

  const changed = await Effect.runPromise(
    inspectFeed(xml.replace("Parenting", "Stories for Kids"), url),
  );

  assert.deepEqual(compareFeeds(feed, changed), ["Show categories differ."]);

  const reserved = await copyright("© 2024 Will King. All rights reserved.");
  assert.deepEqual(reserved.show.copyrightNotice, {
    mode: "custom",
    text: "© 2024 Will King. All rights reserved.",
  });
  assert.match(reserved.warnings.join("\n"), /kept as custom wording/);

  const retired = await Effect.runPromise(
    inspectFeed(
      xml.replace('"Improv"', '"Podcasting"').replace('"Comedy"', '"Games & Hobbies"'),
      url,
    ),
  );

  assert.deepEqual(retired.show.categories, [
    { category: "Kids & Family", subcategory: "Parenting" },
  ]);
  assert.match(retired.warnings[0], /"Games & Hobbies" is not a current Apple Podcasts category/);
});

await test("rejects malformed, ambiguous, oversized and unsupported inputs", async () => {
  const item = xml.slice(xml.indexOf("<item>"), xml.indexOf("</item>") + 7);
  await assert.rejects(
    Effect.runPromise(inspectFeed(xml.replace("</channel>", `${item}</channel>`), url)),
    /duplicate GUID/,
  );
  await assert.rejects(
    Effect.runPromise(inspectFeed('<!DOCTYPE rss [<!ENTITY x "unsafe">]>' + xml, url)),
    /DTD/,
  );
  await assert.rejects(
    Effect.runPromise(inspectFeed(xml.replace('length="5"', 'length="0"'), url)),
  );
  await assert.rejects(Effect.runPromise(inspectFeed(xml.replace("audio/mpeg", "audio/ogg"), url)));
  await assert.rejects(
    Effect.runPromise(inspectFeed(xml.replace("Tue, 02 Jan 2018 08:30:00 -0600", "unknown"), url)),
    /publication date/,
  );
  await assert.rejects(Effect.runPromise(inspectFeed(" ".repeat(8 * 1000 ** 2 + 1), url)), /8 MB/);
  await assert.rejects(Effect.runPromise(inspectFeed("<rss><channel>", url)), /valid XML/);
});

await test("rejects private targets, credentials, nonweb schemes and DNS rebinding addresses", () => {
  for (const target of [
    "http://localhost/x",
    "http://127.0.0.1/x",
    "http://2130706433/x",
    "http://[::1]/x",
    "https://user:secret@example.com/x",
    "file:///etc/passwd",
    "https://example.com:8443/x",
  ]) {
    assert.throws(() => publicUrl(target));
  }

  for (const address of [
    "10.0.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "192.168.1.1",
    "172.16.0.1",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
  ]) {
    assert.throws(() => publicAddresses([{ address, family: 4 }]));
  }

  assert.throws(() =>
    publicAddresses([
      { address: "8.8.8.8", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ]),
  );
  assert.equal(publicAddresses([{ address: "8.8.8.8", family: 4 }]), "8.8.8.8");
});

await test("MCP reads immutable paginated snapshots and rejects tampered or escaped files", async () => {
  const root = await mkdtemp(join(tmpdir(), "podstead-migration-test-"));
  const outside = await mkdtemp(join(tmpdir(), "podstead-migration-outside-"));
  const server = new McpServer({ name: "migration-test", version: "1" });
  const client = new Client({ name: "migration-test-client", version: "1" });
  registerMigrationTools(server, root);
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();

  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const item = xml.slice(xml.indexOf("<item>"), xml.indexOf("</item>") + 7);

    const many = xml.replace(
      item,
      Array.from({ length: 23 }, (_, index) => item.replace(">0001<", `>episode-${index}<`)).join(
        "",
      ),
    );

    const document = JSON.stringify({ url, xml: many });
    const snapshot = createHash("sha256").update(document).digest("hex");
    const name = `podstead-feed-${snapshot}.json`;
    await writeFile(join(root, name), document);
    const listed = (await client.listTools()).tools.map((tool) => tool.name);
    assert.deepEqual(
      listed.sort(),
      [
        "check_feed_redirect",
        "download_feed_asset",
        "inspect_podcast_feed",
        "verify_podcast_migration",
      ].sort(),
    );
    const first = await client.callTool({ name: "inspect_podcast_feed", arguments: { snapshot } });
    assert.equal(first.isError, undefined);
    assert.equal(first.structuredContent.result.episodes.length, 20);
    assert.equal(first.structuredContent.result.next, 20);

    const last = await client.callTool({
      name: "inspect_podcast_feed",
      arguments: { snapshot, after: 20 },
    });

    assert.equal(last.structuredContent.result.episodes.length, 3);
    assert.equal(last.structuredContent.result.next, null);

    const forbidden = await client.callTool({
      name: "inspect_podcast_feed",
      arguments: { url: "http://127.0.0.1/feed" },
    });

    assert.equal(forbidden.isError, true);
    await writeFile(join(root, name), "changed");
    await assert.rejects(
      Effect.runPromise(
        readSnapshot(root, snapshot).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      ),
      /changed/,
    );
    await rm(join(root, name));
    await writeFile(join(outside, name), document);
    await symlink(join(outside, name), join(root, name));
    await assert.rejects(
      Effect.runPromise(
        readSnapshot(root, snapshot).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      ),
      /inside the upload root/,
    );
  } finally {
    await client.close();
    await server.close();
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

await test("downloads publish only complete stable bytes and preserve originals after a conflicting retry", async () => {
  const { createServer, get } = await import("node:http");
  const { storeAsset } = await import("../packages/cli/src/public-download.ts");
  const { readdir } = await import("node:fs/promises");
  const root = await mkdtemp(join(tmpdir(), "podstead-download-test-"));
  let content = "ID3xx";

  const host = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "audio/mpeg" });
    response.write(content.slice(0, 2));
    response.end(content.slice(2));
  });

  await new Promise((resolve) => {
    host.listen(0, "127.0.0.1", resolve);
  });
  const address = host.address();
  assert.ok(address && Object.hasOwn(address, "port"));

  const response = () =>
    new Promise((resolve, reject) => {
      const request = get(`http://127.0.0.1:${address.port}/audio`, resolve);
      request.on("error", reject);
    });

  try {
    const first = await Effect.runPromise(
      storeAsset(root, await response(), "snapshot:episode-1", {
        expectedBytes: 5,
        expectedType: "audio/mpeg",
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    );

    assert.equal(await readFile(first.path, "utf8"), "ID3xx");
    assert.equal(first.sha256, createHash("sha256").update("ID3xx").digest("hex"));
    assert.deepEqual(
      await Effect.runPromise(
        storeAsset(root, await response(), "snapshot:episode-1", {
          expectedBytes: 5,
          expectedType: "audio/mpeg",
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      ),
      first,
    );
    content = "ID3yy";
    await assert.rejects(
      Effect.runPromise(
        storeAsset(root, await response(), "snapshot:episode-1", {
          expectedBytes: 5,
          expectedType: "audio/mpeg",
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      ),
      /Source media changed/,
    );
    assert.equal(await readFile(first.path, "utf8"), "ID3xx");
    content = "ID3too-long";
    await assert.rejects(
      Effect.runPromise(
        storeAsset(root, await response(), "snapshot:episode-2", {
          expectedBytes: 5,
          expectedType: "audio/mpeg",
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      ),
      /exceeds/,
    );
    content = "ID3";
    await assert.rejects(
      Effect.runPromise(
        storeAsset(root, await response(), "snapshot:episode-3", {
          expectedBytes: 5,
          expectedType: "audio/mpeg",
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      ),
      /differs/,
    );
    assert.equal((await readdir(root)).length, 1);
  } finally {
    await new Promise((resolve) => {
      host.close(resolve);
    });
    await rm(root, { recursive: true, force: true });
  }
});

await test("snapshot creation is replayable and exposes only complete documents", async () => {
  const { saveSnapshot } = await import("../packages/cli/src/migration-tools.ts");
  const { readdir } = await import("node:fs/promises");
  const root = await mkdtemp(join(tmpdir(), "podstead-snapshot-test-"));

  try {
    const ids = await Promise.all([
      Effect.runPromise(saveSnapshot(root, { url, xml }).pipe(Effect.provide(NodeServices.layer))),
      Effect.runPromise(saveSnapshot(root, { url, xml }).pipe(Effect.provide(NodeServices.layer))),
    ]);

    assert.equal(ids[0], ids[1]);
    assert.equal(
      (
        await Effect.runPromise(
          readSnapshot(root, ids[0]).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
        )
      ).feed.episodes[0].source.guid,
      "0001",
    );
    assert.equal((await readdir(root)).length, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

await test("locked feeds need the owner's confirmation before download or import", async () => {
  const { saveSnapshot, inspectPodcastFeed, downloadFeedAsset } =
    await import("../packages/cli/src/migration-tools.ts");

  const root = await mkdtemp(join(tmpdir(), "podstead-lock-test-"));
  const lockedXml = xml.replace("</channel>", "<podcast:locked>yes</podcast:locked></channel>");

  try {
    const snapshot = await run(saveSnapshot(root, { url, xml: lockedXml }));
    const inspected = await run(inspectPodcastFeed(root, { snapshot, after: 0 }));
    assert.equal(inspected.lock.ownerEmail, "owner@example.com");
    assert.equal(inspected.show.locked, true);
    assert.match(inspected.lock.status, /^Locked\..*Unlock it at the current host/);
    assert.deepEqual(inspected.episodes[0].source.lock, { ownerEmail: "owner@example.com" });
    assert.equal(
      (
        await Effect.runPromise(
          inspectFeed(
            lockedXml.replace("<podcast:locked>", '<podcast:locked owner="lock@example.com">'),
            url,
          ),
        )
      ).lock.ownerEmail,
      "lock@example.com",
    );
    await assert.rejects(
      run(downloadFeedAsset(root, { snapshot })),
      /Unlock it at the current host.*--confirm-owner/,
    );
    await assert.rejects(
      run(inspectPodcastFeed(root, { snapshot, after: 0, confirmOwner: "someone@example.com" })),
      /doesn't match/,
    );

    const confirmed = await run(
      inspectPodcastFeed(root, { snapshot, after: 0, confirmOwner: "owner@example.com" }),
    );

    assert.deepEqual(confirmed.episodes[0].source.lock.confirmedOwner, {
      email: "owner@example.com",
      snapshot,
    });
    assert.equal(
      (await run(inspectPodcastFeed(root, { snapshot, after: 0 }))).lock.confirmedOwner.feedUrl,
      url,
    );

    const open = await run(saveSnapshot(root, { url, xml }));
    const unlocked = await run(inspectPodcastFeed(root, { snapshot: open, after: 0 }));
    assert.equal(unlocked.lock.locked, false);
    assert.equal(unlocked.episodes[0].source.lock, undefined);
    assert.equal(unlocked.show.locked, true);

    const sourceUnlocked = await Effect.runPromise(
      inspectFeed(xml.replace("</channel>", "<podcast:locked>no</podcast:locked></channel>"), url),
    );

    assert.equal(sourceUnlocked.show.locked, false);
    assert.match(sourceUnlocked.warnings.join("\n"), /Turn on the feed lock/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
