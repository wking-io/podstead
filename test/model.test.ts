import { Schema } from "effect";
import { expect, it } from "vitest";
import { agentMetadataSchema, episodeSchema, showSchema } from "../src/model";

it("preserves metadata defaults, trimming, and strict agent input", () => {
  expect(Schema.decodeUnknownSync(showSchema)({ title: "  A show  " })).toMatchObject({
    title: "A show",
    description: "",
    email: "",
    language: "en",
    feedLimit: 200,
  });
  expect(Schema.decodeUnknownSync(agentMetadataSchema)({ title: " Episode " })).toMatchObject({
    title: "Episode",
    duration: 0,
    explicit: false,
    type: "full",
    season: null,
    number: null,
  });
  expect(() =>
    Schema.decodeUnknownSync(agentMetadataSchema)(
      { title: "Episode", status: "published" },
      { onExcessProperty: "error" },
    ),
  ).toThrow();
  expect(() => Schema.decodeUnknownSync(showSchema)({ title: "bad\u0001text" })).toThrow();
  expect(() =>
    Schema.decodeUnknownSync(showSchema)({ title: "Show", email: "person@@example.com" }),
  ).toThrow();
});

it("rejects impossible publication dates and publication without audio", () => {
  const input = {
    title: "Episode",
    status: "scheduled",
    audio: { key: "audio.mp3", bytes: 5, type: "audio/mpeg" },
  };

  for (const publishAt of ["2026-02-30T10:00:00Z", "2026-12-02T25:00:00Z", "tomorrow"]) {
    expect(() => Schema.decodeUnknownSync(episodeSchema)({ ...input, publishAt })).toThrow();
  }

  expect(() =>
    Schema.decodeUnknownSync(episodeSchema)({
      ...input,
      audio: null,
      publishAt: "2026-12-02T10:00:00Z",
    }),
  ).toThrow();
  expect(
    Schema.decodeUnknownSync(episodeSchema)({ ...input, publishAt: "2026-12-02T10:00:00Z" })
      .publishAt,
  ).toBe("2026-12-02T10:00:00Z");
});
