import { test } from "node:test";
import assert from "node:assert/strict";
import { Option } from "effect";
import { tsImport } from "tsx/esm/api";

const { parseUploadLink, attachUpload } = await tsImport(
  "../apps/upload/src/upload-link.ts",
  import.meta.url,
);

const asset = { key: "uploads/link-show/a.mp3", bytes: 10, type: "audio/mpeg" };

await test("upload links need a show, a target, and an episode for audio", () => {
  assert.deepEqual(Option.getOrNull(parseUploadLink("?slug=link-show&target=cover")), {
    slug: "link-show",
    target: "cover",
  });
  assert.equal(Option.isNone(parseUploadLink("?slug=link-show&target=audio")), true);
  assert.equal(Option.isNone(parseUploadLink("?target=cover")), true);
  assert.equal(
    Option.getOrNull(parseUploadLink("?slug=link-show&target=audio&id=ep-1"))?.id,
    "ep-1",
  );
});

await test("an uploaded file is saved on the current working draft", async () => {
  const calls = [];

  const call = (name, input) => {
    calls.push([name, input]);

    if (name === "get_podcast") {
      return Promise.resolve({ show: { revision: 4 } });
    }

    if (name === "get_episode") {
      return Promise.resolve({ working: { revision: 2 } });
    }

    return Promise.resolve({});
  };

  await attachUpload({ slug: "link-show", target: "cover" }, asset, call, "key-1");
  await attachUpload({ slug: "link-show", target: "audio", id: "ep-1" }, asset, call, "key-2");

  assert.deepEqual(calls[1], [
    "save_podcast",
    { slug: "link-show", revision: 4, show: { cover: asset }, idempotencyKey: "key-1" },
  ]);
  assert.deepEqual(calls[3], [
    "save_episode",
    {
      slug: "link-show",
      id: "ep-1",
      revision: 2,
      episode: { audio: asset },
      idempotencyKey: "key-2",
    },
  ]);
});
