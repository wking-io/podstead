import { Schema } from "effect";
import { validTextCharacters, defaulted, integer, categories } from "@podstead/contracts";

export { categories } from "@podstead/contracts";

export const slugSchema = Schema.String.check(
  Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  Schema.isBetweenLength(2, 64),
);

const text = (max: number) =>
  Schema.Trim.check(
    Schema.isMaxLength(max),
    Schema.makeFilter((value) => validTextCharacters(value) || "Invalid control character"),
  );

export const assetSchema = Schema.Struct({
  key: Schema.String.check(Schema.isMaxLength(200)),
  bytes: integer(1, 2 * 1024 ** 3),
  type: Schema.Literals(["audio/mpeg", "audio/mp4", "image/jpeg", "image/png"]),
});

const email = Schema.String.check(
  Schema.isPattern(
    /^(?:|(?!\.)(?!.*\.\.)[A-Za-z0-9_'+\-.]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,})$/,
  ),
);

const timestamp = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?Z$/),
  Schema.makeFilter(
    (value) =>
      (Number.isFinite(Date.parse(value)) &&
        new Date(value).toISOString().slice(0, 16) === value.slice(0, 16)) ||
      "Invalid timestamp",
  ),
);

export const showSchema = Schema.Struct({
  title: text(200).check(Schema.isMinLength(1)),
  description: defaulted(text(10_000), ""),
  author: defaulted(text(200), ""),
  email: defaulted(email, ""),
  language: defaulted(
    Schema.String.check(Schema.isPattern(/^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/)),
    "en",
  ),
  category: defaulted(Schema.Literals(categories), "Society & Culture"),
  explicit: defaulted(Schema.Boolean, false),
  type: defaulted(Schema.Literals(["episodic", "serial"]), "episodic"),
  cover: defaulted(Schema.NullOr(assetSchema), null),
  feedLimit: defaulted(integer(1, 1000), 200),
});

export const episodeSchema = Schema.Struct({
  title: text(200).check(Schema.isMinLength(1)),
  description: defaulted(text(20_000), ""),
  audio: defaulted(Schema.NullOr(assetSchema), null),
  duration: defaulted(integer(0, 604_800), 0),
  explicit: defaulted(Schema.Boolean, false),
  type: defaulted(Schema.Literals(["full", "trailer", "bonus"]), "full"),
  season: defaulted(Schema.NullOr(integer(1)), null),
  number: defaulted(Schema.NullOr(integer(1)), null),
  status: defaulted(Schema.Literals(["draft", "published", "scheduled"]), "draft"),
  publishAt: defaulted(Schema.NullOr(timestamp), null),
}).check(
  Schema.makeFilter(
    (episode) =>
      episode.status === "draft" ||
      (!!episode.audio && !!episode.publishAt) ||
      "Publishing requires an audio file and a publication date.",
  ),
  Schema.makeFilter(
    (episode) =>
      !episode.audio ||
      episode.audio.type.startsWith("audio/") ||
      "Choose an MP3 or M4A audio file.",
  ),
);

export type Asset = typeof assetSchema.Type;

export const agentMetadataSchema = Schema.Struct({
  title: episodeSchema.fields.title,
  description: episodeSchema.fields.description,
  duration: episodeSchema.fields.duration,
  explicit: episodeSchema.fields.explicit,
  type: episodeSchema.fields.type,
  season: episodeSchema.fields.season,
  number: episodeSchema.fields.number,
});

export type Show = typeof showSchema.Type & { slug: string; revision: number };

export type Episode = typeof episodeSchema.Type & {
  id: string;
  guid: string;
  revision: number;
  createdAt: string;
  source?: "studio" | "agent";
  approvedAt?: string | null;
};

export type Publication = {
  revision: number;
  publishedRevision: number;
  lastPublishedAt: string | null;
  error: string | null;
};

export function publicKey(key: string) {
  return key.replace(/^uploads\//, "media/");
}

export function assetUrl(base: string, asset: Asset) {
  return `${base.replace(/\/$/, "")}/${publicKey(asset.key)}`;
}

export function publicUrl(base: string, slug: string, file: string) {
  return `${base.replace(/\/$/, "")}/shows/${slug}/${file}`;
}

export function readiness(show: Show): Array<string> {
  return [
    !show.description && "Add a show description",
    !show.author && "Add an author",
    !show.email && "Add an owner email",
    !show.cover && "Upload square podcast artwork",
  ].filter((message): message is string => message !== false);
}
