import { XMLParser, XMLValidator } from "fast-xml-parser";
import { Effect, Option, Schema } from "effect";
import { LocalError } from "./errors";
import {
  ContentLink,
  EpisodeInput,
  LanguageTag,
  maxContentLinks,
  maxTranscripts,
  normalizeMediaType,
  TranscriptType,
  ShowInput,
  ImportedSource,
  FeedUrl,
  formatFileSize,
  automaticCopyright,
  categories,
  copyrightHolderLimit,
  copyrightTextLimit,
  importedEpisodeId,
  isSubcategoryOf,
  maxShowCategories,
  subcategories,
} from "@podstead/contracts";
import type { CopyrightNotice, ShowCategory } from "@podstead/contracts";

export const feedMaxBytes = 8 * 1000 ** 2;

const object = (value: Schema.Json | undefined) =>
  Schema.is(Schema.JsonObject)(value) ? value : {};

const string = (value: Schema.Json | undefined): string => {
  if (Schema.is(Schema.String)(value)) {
    return value;
  }

  const content = object(value)["#text"];

  return Schema.is(Schema.String)(content) ? content : "";
};

const list = (value: Schema.Json | undefined) =>
  value === undefined ? [] : Schema.is(Schema.Array(Schema.Json))(value) ? value : [value];

const flag = (value: Schema.Json | undefined) =>
  ["true", "yes", "explicit"].includes(string(value).trim().toLowerCase());

const optionalNumber = (value: Schema.Json | undefined) =>
  string(value).trim() ? Number(string(value)) : null;

const duration = Effect.fn(function* (value: Schema.Json | undefined) {
  const parts = string(value).trim().split(":");

  if (parts.length > 3) {
    return yield* Effect.fail(
      new LocalError({ operation: "migration.feed", message: "Unsupported duration format." }),
    );
  }

  return parts.reduce((total, part) => total * 60 + Number(part), 0);
});

function unsupported(node: Schema.JsonObject, supported: ReadonlySet<string>, where: string) {
  return Object.keys(node)
    .filter((key) => !supported.has(key) && !key.startsWith("@_") && key !== "#text")
    .map((key) => `${where}: ${key} is not preserved. Review before cutover.`);
}

const channelTags = new Set([
  "title",
  "description",
  "link",
  "language",
  "copyright",
  "lastBuildDate",
  "pubDate",
  "generator",
  "ttl",
  "docs",
  "image",
  "item",
  "atom:link",
  "itunes:author",
  "itunes:owner",
  "itunes:category",
  "itunes:explicit",
  "itunes:type",
  "itunes:image",
  "itunes:new-feed-url",
  "podcast:guid",
  "podcast:locked",
]);

const episodeTags = new Set([
  "title",
  "description",
  "content:encoded",
  "guid",
  "pubDate",
  "enclosure",
  "link",
  "itunes:duration",
  "itunes:explicit",
  "itunes:episodeType",
  "itunes:season",
  "itunes:episode",
  "podcast:contentLink",
  "podcast:transcript",
]);

const sourceCopyright =
  /^(?:copyright\s*(?:©|\(c\))?|©|\(c\))\s*\d{4}(?:\s*[-–—]\s*\d{4})?,?\s+(\S.*)$/iu;

const uncleanHolder = /\b\d{4}\b|©|\(c\)|copyright|rights reserved|licen[cs]e/iu;

function importedCopyright(source: string) {
  const line = source.trim();

  if (!line) {
    return { notice: automaticCopyright, warning: null };
  }

  if (line.length > copyrightTextLimit) {
    return {
      notice: automaticCopyright,
      warning: `Show: copyright is longer than ${copyrightTextLimit} characters and was not imported.`,
    };
  }

  const holder = sourceCopyright.exec(line)?.[1]?.trim() ?? "";

  if (holder && holder.length <= copyrightHolderLimit && !uncleanHolder.test(holder)) {
    return { notice: { mode: "automatic", holder } satisfies CopyrightNotice, warning: null };
  }

  return {
    notice: { mode: "custom", text: line } satisfies CopyrightNotice,
    warning: `Show: copyright "${line}" is not in the form "© year holder", so it was kept as custom wording and its year will not update. Review before cutover.`,
  };
}

function copyrightKey(notice: CopyrightNotice) {
  return notice.mode === "automatic" ? `holder:${notice.holder}` : `text:${notice.text}`;
}

const categoryLabel = (entry: ShowCategory) =>
  entry.subcategory ? `${entry.category} > ${entry.subcategory}` : entry.category;

function categoryCandidates(category: ShowCategory["category"], node: Schema.Json) {
  const warnings: Array<string> = [];
  const entries: Array<ShowCategory> = [];

  for (const child of list(object(node)["itunes:category"])) {
    const text = string(object(child)["@_text"]).trim();

    const subcategory = subcategories.find(
      (name) => name === text && isSubcategoryOf(category, name),
    );

    if (subcategory) {
      entries.push({ category, subcategory });
    } else {
      warnings.push(
        `Show: "${text}" is not a current Apple Podcasts subcategory of "${category}" and was not imported. Review before cutover.`,
      );
    }
  }

  return { entries: entries.length ? entries : [{ category }], warnings };
}

function showCategories(value: Schema.Json | undefined) {
  const warnings: Array<string> = [];
  const candidates: Array<ShowCategory> = [];

  for (const node of list(value)) {
    const text = string(object(node)["@_text"]).trim();
    const category = categories.find((name) => name === text);

    if (category) {
      const found = categoryCandidates(category, node);
      candidates.push(...found.entries);
      warnings.push(...found.warnings);
    } else {
      warnings.push(
        `Show: category "${text}" is not a current Apple Podcasts category and was not imported. Choose a current category before cutover.`,
      );
    }
  }

  const kept = candidates
    .filter((entry, index) => candidates.findIndex((c) => c.category === entry.category) === index)
    .slice(0, maxShowCategories);

  const dropped = candidates.filter((entry) => !kept.includes(entry));

  if (dropped.length) {
    warnings.push(
      `Show: Apple Podcasts uses ${maxShowCategories} different categories with one subcategory each; imported ${kept.map(categoryLabel).join(", ")} and dropped ${dropped.map(categoryLabel).join(", ")}. Review before cutover.`,
    );
  }

  if (!kept.length) {
    warnings.push(
      "Show: no current Apple Podcasts category; imported Society & Culture. Choose a category before cutover.",
    );
  }

  return {
    categories: kept.length ? kept : [{ category: "Society & Culture" as const }],
    warnings,
  };
}

const showMetadata = Effect.fn(function* (
  channel: Schema.JsonObject,
  feedUrl: string,
  count: number,
) {
  const guid = string(channel["podcast:guid"]);
  const website = string(channel.link);
  const copyright = importedCopyright(string(channel.copyright));
  const imported = showCategories(channel["itunes:category"]);
  const warnings = [...imported.warnings];

  if (copyright.warning) {
    warnings.push(copyright.warning);
  }

  let show = yield* Schema.decodeUnknownEffect(ShowInput)({
    title: string(channel.title),
    description: string(channel.description),
    author: string(channel["itunes:author"]),
    email: string(object(channel["itunes:owner"])["itunes:email"]),
    language: string(channel.language).trim() || "en",
    categories: imported.categories,
    copyrightNotice: copyright.notice,
    explicit: flag(channel["itunes:explicit"]),
    type: string(channel["itunes:type"]) || "episodic",
    feedLimit: Math.max(200, count),
    publicPages: false,
    website: website.startsWith("https://") ? website : null,
    migrationSourceUrl: feedUrl,
  });

  if (guid) {
    show = { ...show, podcastGuid: guid };
  }

  return { show, warnings };
});

function contentLinks(item: Schema.JsonObject, where: string) {
  const links: Array<ContentLink> = [];
  const warnings: Array<string> = [];

  for (const node of list(item["podcast:contentLink"])) {
    const link = Schema.decodeUnknownOption(ContentLink)({
      href: string(object(node)["@_href"]).trim(),
      label: string(node).trim(),
    });

    if (Option.isNone(link) || links.some((kept) => kept.href === link.value.href)) {
      warnings.push(
        `${where}: a podcast:contentLink without a distinct https href is not preserved.`,
      );
    } else if (links.length === maxContentLinks) {
      warnings.push(
        `${where}: podcast:contentLink entries after the first ${maxContentLinks} are not preserved.`,
      );
    } else {
      links.push(link.value);
    }
  }

  return { links, warnings };
}

const TranscriptSource = Schema.Struct({
  url: FeedUrl,
  type: TranscriptType,
  language: Schema.NullOr(LanguageTag),
  captions: Schema.Boolean,
});

export type TranscriptSource = typeof TranscriptSource.Type;

function transcriptSources(item: Schema.JsonObject, where: string) {
  const sources: Array<TranscriptSource> = [];
  const warnings: Array<string> = [];

  for (const node of list(item["podcast:transcript"])) {
    const attributes = object(node);
    const language = string(attributes["@_language"]).trim();

    const source = Schema.decodeUnknownOption(TranscriptSource)({
      url: string(attributes["@_url"]).trim(),
      type: normalizeMediaType(string(attributes["@_type"])),
      language: language || null,
      captions: string(attributes["@_rel"]).trim() === "captions",
    });

    if (Option.isNone(source)) {
      warnings.push(
        `${where}: a podcast:transcript without a supported url, type (SRT, WebVTT, JSON, HTML or plain text) and language is not preserved.`,
      );
    } else if (sources.length === maxTranscripts) {
      warnings.push(
        `${where}: podcast:transcript entries after the first ${maxTranscripts} are not preserved.`,
      );
    } else {
      sources.push(source.value);
    }
  }

  return { sources, warnings };
}

const episodeMetadata = Effect.fn(function* (
  item: Schema.JsonObject,
  feedUrl: string,
  index: number,
) {
  const enclosure = object(item.enclosure);
  const enclosureUrl = string(enclosure["@_url"]);
  const guid = string(item.guid) || enclosureUrl;
  const date = Date.parse(string(item.pubDate));

  if (!Number.isFinite(date)) {
    return yield* Effect.fail(
      new LocalError({
        operation: "migration.feed",
        message: `Episode ${index + 1} has no valid publication date.`,
      }),
    );
  }

  const source = yield* Schema.decodeUnknownEffect(ImportedSource)({
    feedUrl,
    guid,
    guidIsPermaLink: string(object(item.guid)["@_isPermaLink"]) !== "false",
    publishedAt: new Date(date).toISOString(),
    enclosureUrl,
    bytes: Number(string(enclosure["@_length"])),
    type: string(enclosure["@_type"]),
  });

  const encoded = string(item["content:encoded"]);

  let episode = yield* Schema.decodeUnknownEffect(EpisodeInput)({
    title: string(item.title),
    description: string(item.description),
    duration: yield* duration(item["itunes:duration"]),
    explicit: flag(item["itunes:explicit"]),
    type: string(item["itunes:episodeType"]) || "full",
    season: optionalNumber(item["itunes:season"]),
    number: optionalNumber(item["itunes:episode"]),
  });

  const where = `Episode ${index + 1}`;
  const links = contentLinks(item, where);
  const transcripts = transcriptSources(item, where);

  if (links.links.length) {
    episode = { ...episode, contentLinks: links.links };
  }

  if (encoded) {
    episode = { ...episode, contentEncoded: encoded };
  }

  const warnings = [
    ...unsupported(item, episodeTags, where),
    ...links.warnings,
    ...transcripts.warnings,
  ];

  if (!string(item.guid)) {
    warnings.push(
      `Episode ${index + 1}: no GUID; retaining its original enclosure URL as identity. Confirm compatibility before cutover.`,
    );
  }

  return {
    index,
    id: yield* importedEpisodeId(guid),
    source,
    episode,
    transcripts: transcripts.sources,
    warnings,
  };
});

function feedLock(channel: Schema.JsonObject) {
  const tag = channel["podcast:locked"];
  const owner = string(object(tag)["@_owner"]).trim();
  const fallback = string(object(channel["itunes:owner"])["itunes:email"]).trim();

  return {
    locked: string(tag).trim().toLowerCase() === "yes",
    ownerEmail: owner || fallback || null,
  };
}

export const inspectFeed = Effect.fn(function* (xml: string, feedUrl: string) {
  yield* Schema.decodeUnknownEffect(FeedUrl)(feedUrl);

  if (Buffer.byteLength(xml) > feedMaxBytes) {
    return yield* Effect.fail(
      new LocalError({
        operation: "migration.feed",
        message: `Feed exceeds the ${formatFileSize(feedMaxBytes)} limit.`,
      }),
    );
  }

  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    return yield* Effect.fail(
      new LocalError({
        operation: "migration.feed",
        message: "Feed DTDs and custom entities are unsupported.",
      }),
    );
  }

  if (XMLValidator.validate(xml) !== true) {
    return yield* Effect.fail(
      new LocalError({ operation: "migration.feed", message: "Feed is not valid XML." }),
    );
  }

  const parser = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
    isArray: (name) => name === "item",
  });

  const document = yield* Effect.try({
    try: () => Schema.decodeUnknownSync(Schema.Json)(parser.parse(xml)),
    catch: (cause) =>
      new LocalError({ operation: "migration.feed", message: "Feed is not valid XML.", cause }),
  });

  const channel = object(object(object(document).rss).channel);
  const items = list(channel.item);

  if (!items.length || items.length > 1000) {
    return yield* Effect.fail(
      new LocalError({
        operation: "migration.feed",
        message:
          "Migration requires an RSS 2.0 feed with 1–1000 episodes. Use a complete export for a larger archive.",
      }),
    );
  }

  const episodes = yield* Effect.forEach(
    items,
    (item, index) => episodeMetadata(object(item), feedUrl, index),
    { concurrency: 8 },
  );

  if (new Set(episodes.map((episode) => episode.source.guid)).size !== episodes.length) {
    return yield* Effect.fail(
      new LocalError({
        operation: "migration.feed",
        message: "Source feed contains duplicate GUIDs. Resolve them before importing.",
      }),
    );
  }

  const warnings = unsupported(channel, channelTags, "Show");
  const metadata = yield* showMetadata(channel, feedUrl, episodes.length);

  return {
    show: metadata.show,
    coverUrl:
      string(object(channel["itunes:image"])["@_href"]) || string(object(channel.image).url),
    episodes,
    warnings: [
      ...warnings,
      ...metadata.warnings,
      ...episodes.flatMap((episode) => episode.warnings),
    ],
    newFeedUrl: string(channel["itunes:new-feed-url"]),
    lock: feedLock(channel),
  };
});

export type InspectedFeed = Effect.Success<ReturnType<typeof inspectFeed>>;

type InspectedEpisode = InspectedFeed["episodes"][number];

function transcriptAttributes(sources: ReadonlyArray<TranscriptSource>) {
  return JSON.stringify(
    sources.map(({ type, language, captions }) => ({ type, language, captions })),
  );
}

function compareEpisode(original: InspectedEpisode, migrated: InspectedEpisode) {
  const issues: Array<string> = [];
  const guid = original.source.guid;

  for (const field of ["publishedAt", "guidIsPermaLink", "bytes", "type"] as const) {
    if (original.source[field] !== migrated.source[field]) {
      issues.push(`${guid}: ${field} differs.`);
    }
  }

  for (const field of [
    "title",
    "description",
    "contentEncoded",
    "duration",
    "explicit",
    "type",
    "season",
    "number",
  ] as const) {
    if (original.episode[field] !== migrated.episode[field]) {
      issues.push(`${guid}: ${field} differs.`);
    }
  }

  if (
    JSON.stringify(original.episode.contentLinks) !== JSON.stringify(migrated.episode.contentLinks)
  ) {
    issues.push(`${guid}: contentLinks differs.`);
  }

  if (transcriptAttributes(original.transcripts) !== transcriptAttributes(migrated.transcripts)) {
    issues.push(
      `${guid}: transcripts differ (${original.transcripts.length} in the source, ${migrated.transcripts.length} in the replacement).`,
    );
  }

  return issues;
}

export function compareFeeds(source: InspectedFeed, target: InspectedFeed) {
  const issues: Array<string> = [...source.warnings];
  const targetEpisodes = new Map(target.episodes.map((episode) => [episode.source.guid, episode]));

  for (const original of source.episodes) {
    const migrated = targetEpisodes.get(original.source.guid);

    issues.push(
      ...(migrated
        ? compareEpisode(original, migrated)
        : [`Missing episode GUID: ${original.source.guid}`]),
    );
  }

  for (const field of [
    "title",
    "description",
    "author",
    "email",
    "language",
    "explicit",
    "type",
    "podcastGuid",
  ] as const) {
    if (source.show[field] !== target.show[field]) {
      issues.push(`Show ${field} differs.`);
    }
  }

  if (copyrightKey(source.show.copyrightNotice) !== copyrightKey(target.show.copyrightNotice)) {
    issues.push("Show copyright differs.");
  }

  if (
    source.show.categories.map(categoryLabel).join("\n") !==
    target.show.categories.map(categoryLabel).join("\n")
  ) {
    issues.push("Show categories differ.");
  }

  for (const episode of target.episodes) {
    if (!source.episodes.some((original) => original.source.guid === episode.source.guid)) {
      issues.push(`Unexpected episode GUID: ${episode.source.guid}`);
    }
  }

  return issues;
}
