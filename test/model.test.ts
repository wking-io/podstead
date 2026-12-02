import { Schema } from "effect";
import { expect, it } from "vitest";
import { EpisodeInput, ShowInput } from "../packages/contracts/src/index";

it("preserves canonical metadata defaults and strict agent input", () => {
  expect(Schema.decodeUnknownSync(ShowInput)({ title: "A show" })).toMatchObject({
    title: "A show",
    description: "",
    email: "",
    language: "en",
    feedLimit: 200,
  });
  expect(Schema.decodeUnknownSync(EpisodeInput)({ title: "Episode" })).toMatchObject({
    title: "Episode",
    duration: 0,
    explicit: false,
    type: "full",
    season: null,
    number: null,
  });
  expect(() =>
    Schema.decodeUnknownSync(EpisodeInput)(
      { title: "Episode", status: "published" },
      { onExcessProperty: "error" },
    ),
  ).toThrow();
  expect(() => Schema.decodeUnknownSync(ShowInput)({ title: "bad\u0001text" })).toThrow();
  expect(() =>
    Schema.decodeUnknownSync(ShowInput)({ title: "Show", email: "person@@example.com" }),
  ).toThrow();
});
