import { z } from "zod";
import { validTextCharacters } from "@r2cast/contracts";

export const slugSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .min(2)
  .max(64);

const text = (max: number) =>
  z.string().trim().max(max).refine(validTextCharacters, "Invalid control character");

export const assetSchema = z.object({
  key: z.string().max(200),
  bytes: z
    .number()
    .int()
    .positive()
    .max(2 * 1024 ** 3),
  type: z.enum(["audio/mpeg", "audio/mp4", "image/jpeg", "image/png"]),
});

export const categories = [
  "Arts",
  "Business",
  "Comedy",
  "Education",
  "Fiction",
  "Government",
  "History",
  "Health & Fitness",
  "Kids & Family",
  "Leisure",
  "Music",
  "News",
  "Religion & Spirituality",
  "Science",
  "Society & Culture",
  "Sports",
  "Technology",
  "True Crime",
  "TV & Film",
] as const;

export const showSchema = z.object({
  title: text(200).min(1),
  description: text(10_000).default(""),
  author: text(200).default(""),
  email: z.union([z.email(), z.literal("")]).default(""),
  language: z
    .string()
    .regex(/^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/)
    .default("en"),
  category: z.enum(categories).default("Society & Culture"),
  explicit: z.boolean().default(false),
  type: z.enum(["episodic", "serial"]).default("episodic"),
  cover: assetSchema.nullable().default(null),
  feedLimit: z.number().int().min(1).max(1000).default(200),
});

export const episodeSchema = z
  .object({
    title: text(200).min(1),
    description: text(20_000).default(""),
    audio: assetSchema.nullable().default(null),
    duration: z.number().int().min(0).max(604_800).default(0),
    explicit: z.boolean().default(false),
    type: z.enum(["full", "trailer", "bonus"]).default("full"),
    season: z.number().int().positive().nullable().default(null),
    number: z.number().int().positive().nullable().default(null),
    status: z.enum(["draft", "published", "scheduled"]).default("draft"),
    publishAt: z.iso.datetime().nullable().default(null),
  })
  .superRefine((e, ctx) => {
    if (e.status !== "draft" && (!e.audio || !e.publishAt)) {
      ctx.addIssue({
        code: "custom",
        message: "Publishing requires an audio file and a publication date.",
      });
    }

    if (e.audio && !e.audio.type.startsWith("audio/")) {
      ctx.addIssue({ code: "custom", message: "Choose an MP3 or M4A audio file." });
    }
  });

export type Asset = z.infer<typeof assetSchema>;

// No status, publication date or arbitrary asset reference is accepted from agents.
export const agentMetadataSchema = z
  .object({
    title: episodeSchema.shape.title,
    description: episodeSchema.shape.description,
    duration: episodeSchema.shape.duration,
    explicit: episodeSchema.shape.explicit,
    type: episodeSchema.shape.type,
    season: episodeSchema.shape.season,
    number: episodeSchema.shape.number,
  })
  .strict();

export type Show = z.infer<typeof showSchema> & { slug: string; revision: number };

export type Episode = z.infer<typeof episodeSchema> & {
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
