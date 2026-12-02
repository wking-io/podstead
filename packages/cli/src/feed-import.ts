import { XMLParser, XMLValidator } from "fast-xml-parser";
import { Schema } from "effect";
import {
  EpisodeInput,
  ShowInput,
  ImportedSource,
  FeedUrl,
  importedEpisodeId,
} from "@podstead/contracts";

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

function duration(value: Schema.Json | undefined) {
  const parts = string(value).trim().split(":");

  if (parts.length > 3) {
    throw new Error("Unsupported duration format.");
  }

  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}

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
]);

function showMetadata(channel: Schema.JsonObject, feedUrl: string, count: number) {
  const category = object(list(channel["itunes:category"])[0]);
  const guid = string(channel["podcast:guid"]);
  const website = string(channel.link);

  let show = Schema.decodeUnknownSync(ShowInput)({
    title: string(channel.title),
    description: string(channel.description),
    author: string(channel["itunes:author"]),
    email: string(object(channel["itunes:owner"])["itunes:email"]),
    language: string(channel.language).trim() || "en",
    category: string(category["@_text"]) || "Society & Culture",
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

  return show;
}

async function episodeMetadata(item: Schema.JsonObject, feedUrl: string, index: number) {
  const enclosure = object(item.enclosure);
  const enclosureUrl = string(enclosure["@_url"]);
  const guid = string(item.guid) || enclosureUrl;
  const date = Date.parse(string(item.pubDate));

  if (!Number.isFinite(date)) {
    throw new Error(`Episode ${index + 1} has no valid publication date.`);
  }

  const source = Schema.decodeUnknownSync(ImportedSource)({
    feedUrl,
    guid,
    guidIsPermaLink: string(object(item.guid)["@_isPermaLink"]) !== "false",
    publishedAt: new Date(date).toISOString(),
    enclosureUrl,
    bytes: Number(string(enclosure["@_length"])),
    type: string(enclosure["@_type"]),
  });

  const encoded = string(item["content:encoded"]);

  let episode = Schema.decodeUnknownSync(EpisodeInput)({
    title: string(item.title),
    description: string(item.description),
    duration: duration(item["itunes:duration"]),
    explicit: flag(item["itunes:explicit"]),
    type: string(item["itunes:episodeType"]) || "full",
    season: optionalNumber(item["itunes:season"]),
    number: optionalNumber(item["itunes:episode"]),
  });

  if (encoded) {
    episode = { ...episode, contentEncoded: encoded };
  }

  const warnings = unsupported(item, episodeTags, `Episode ${index + 1}`);

  if (!string(item.guid)) {
    warnings.push(
      `Episode ${index + 1}: no GUID; retaining its original enclosure URL as identity. Confirm compatibility before cutover.`,
    );
  }

  return { index, id: await importedEpisodeId(guid), source, episode, warnings };
}

export async function inspectFeed(xml: string, feedUrl: string) {
  Schema.decodeUnknownSync(FeedUrl)(feedUrl);

  if (Buffer.byteLength(xml) > 8 * 1024 ** 2) {
    throw new Error("Feed exceeds the 8 MiB limit.");
  }

  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new Error("Feed DTDs and custom entities are unsupported.");
  }

  if (XMLValidator.validate(xml) !== true) {
    throw new Error("Feed is not valid XML.");
  }

  const parser = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
    isArray: (name) => name === "item",
  });

  const document = Schema.decodeUnknownSync(Schema.Json)(parser.parse(xml));
  const channel = object(object(object(document).rss).channel);
  const items = list(channel.item);

  if (!items.length || items.length > 1000) {
    throw new Error(
      "Migration requires an RSS 2.0 feed with 1–1000 episodes. Use a complete export for a larger archive.",
    );
  }

  const episodes = await Promise.all(
    items.map((item, index) => episodeMetadata(object(item), feedUrl, index)),
  );

  if (new Set(episodes.map((episode) => episode.source.guid)).size !== episodes.length) {
    throw new Error("Source feed contains duplicate GUIDs. Resolve them before importing.");
  }

  const warnings = unsupported(channel, channelTags, "Show");
  const categories = list(channel["itunes:category"]);

  if (categories.length > 1 || object(categories[0])["itunes:category"]) {
    warnings.push("Additional categories/subcategories are not preserved.");
  }

  if (channel.copyright) {
    warnings.push("Show copyright is not preserved.");
  }

  return {
    show: showMetadata(channel, feedUrl, episodes.length),
    coverUrl:
      string(object(channel["itunes:image"])["@_href"]) || string(object(channel.image).url),
    episodes,
    warnings: [...warnings, ...episodes.flatMap((episode) => episode.warnings)],
    newFeedUrl: string(channel["itunes:new-feed-url"]),
  };
}

export type InspectedFeed = Awaited<ReturnType<typeof inspectFeed>>;

export function compareFeeds(source: InspectedFeed, target: InspectedFeed) {
  const issues: Array<string> = [...source.warnings];
  const targetEpisodes = new Map(target.episodes.map((episode) => [episode.source.guid, episode]));

  for (const original of source.episodes) {
    const migrated = targetEpisodes.get(original.source.guid);

    if (!migrated) {
      issues.push(`Missing episode GUID: ${original.source.guid}`);
      continue;
    }

    for (const field of ["publishedAt", "guidIsPermaLink", "bytes", "type"] as const) {
      if (original.source[field] !== migrated.source[field]) {
        issues.push(`${original.source.guid}: ${field} differs.`);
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
        issues.push(`${original.source.guid}: ${field} differs.`);
      }
    }
  }

  for (const field of [
    "title",
    "description",
    "author",
    "email",
    "language",
    "category",
    "explicit",
    "type",
    "podcastGuid",
  ] as const) {
    if (source.show[field] !== target.show[field]) {
      issues.push(`Show ${field} differs.`);
    }
  }

  for (const episode of target.episodes) {
    if (!source.episodes.some((original) => original.source.guid === episode.source.guid)) {
      issues.push(`Unexpected episode GUID: ${episode.source.guid}`);
    }
  }

  return issues;
}
