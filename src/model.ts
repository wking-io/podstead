import type { Asset, Show } from "@podstead/contracts";

export type { Asset, Show } from "@podstead/contracts";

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
