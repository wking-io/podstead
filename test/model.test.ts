import { Schema } from "effect";
import { expect, it } from "vitest";
import {
  copyrightLine,
  copyrightYear,
  EpisodeInput,
  ShowInput,
} from "../packages/contracts/src/index";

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

const decodeCategories = (categories: Schema.Json) =>
  Schema.decodeUnknownSync(ShowInput)({ title: "Show", categories });

it("accepts up to two different Apple categories with subcategories from their own parent", () => {
  expect(
    decodeCategories([{ category: "Comedy", subcategory: "Improv" }, { category: "History" }])
      .categories,
  ).toEqual([{ category: "Comedy", subcategory: "Improv" }, { category: "History" }]);
  expect(() => decodeCategories([{ category: "Kids & Family", subcategory: "Improv" }])).toThrow(
    /not a subcategory of "Kids & Family"/,
  );
  expect(() =>
    decodeCategories([{ category: "Comedy" }, { category: "Comedy", subcategory: "Improv" }]),
  ).toThrow();
  expect(() =>
    decodeCategories([{ category: "Arts" }, { category: "Comedy" }, { category: "News" }]),
  ).toThrow();
});

it("dates automatic copyright by the latest released episode in UTC and keeps custom wording", () => {
  const firstPublishedAt = "2023-06-01T00:00:00.000Z";

  const year = copyrightYear({
    episodes: {
      older: { revision: 3, publishedAt: "2024-03-01T00:00:00.000Z" },
      latest: { revision: 1, publishedAt: "2025-12-31T23:30:00.000Z" },
    },
    firstPublishedAt,
  });

  expect(year).toBe(2025);
  expect(copyrightYear({ episodes: {}, firstPublishedAt })).toBe(2023);
  expect(copyrightLine({ mode: "automatic", holder: "Will King" }, 2025, "Wren Media")).toBe(
    "© 2025 Will King",
  );
  expect(copyrightLine({ mode: "automatic", holder: "" }, 2025, "Wren Media")).toBe(
    "© 2025 Wren Media",
  );
  expect(copyrightLine({ mode: "automatic", holder: " " }, 2025, "")).toBe("");
  expect(copyrightLine({ mode: "custom", text: "CC BY 4.0 Wren Media" }, 2025, "Owner")).toBe(
    "CC BY 4.0 Wren Media",
  );
  expect(() =>
    Schema.decodeUnknownSync(ShowInput)({
      title: "Show",
      copyrightNotice: { mode: "automatic", holder: "© 2024 Will King" },
    }),
  ).toThrow(/only the name/);
});
