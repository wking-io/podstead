import { Schema } from "effect";
import type { ParseOptions } from "effect/SchemaAST";
import { Show, copyrightNoticeFromText } from "@podstead/contracts";

type StoredShowDocument = Schema.JsonObject;

export function categoryToCategories({
  category,
  ...show
}: StoredShowDocument): StoredShowDocument {
  if (category === undefined || "categories" in show) {
    return show;
  }

  return { ...show, categories: [{ category }] };
}

export function copyrightToCopyrightNotice({
  copyright,
  ...show
}: StoredShowDocument): StoredShowDocument {
  if (copyright === undefined || "copyrightNotice" in show) {
    return show;
  }

  if (!Schema.is(Schema.String)(copyright)) {
    return { ...show, copyright };
  }

  return { ...show, copyrightNotice: copyrightNoticeFromText(copyright) };
}

const showUpgrades = [categoryToCategories, copyrightToCopyrightNotice] as const;

function upgradeStoredShow(document: StoredShowDocument): StoredShowDocument {
  return showUpgrades.reduce((show, upgrade) => upgrade(show), document);
}

export function decodeStoredShow(document: Schema.Json, options?: ParseOptions): Show {
  const upgraded = Schema.is(Schema.JsonObject)(document) ? upgradeStoredShow(document) : document;

  return Schema.decodeUnknownSync(Show)(upgraded, options);
}
