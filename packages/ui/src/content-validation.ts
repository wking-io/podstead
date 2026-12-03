import { Option, Schema } from "effect";
import {
  Asset,
  ContentLink,
  copyrightHolderLimit,
  copyrightTextLimit,
  CopyrightNotice as CopyrightNoticeSchema,
  HttpsUrl,
  isBareCopyrightHolder,
  Marker,
  maxContentLinks,
  ShowCategories,
  Transcript,
} from "@podstead/contracts";
import type { CopyrightNotice, EpisodeInput, ShowInput, TranscriptType } from "@podstead/contracts";

export type ShowFieldErrors = {
  title?: string;
  description?: string;
  author?: string;
  email?: string;
  language?: string;
  copyright?: string;
};

export type EpisodeFieldErrors = {
  title?: string;
  description?: string;
  duration?: string;
  markers?: string;
  contentLinks?: string;
};

export type DiffEntry = {
  key: string;
  label: string;
  released: string;
  working: string;
};

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const languagePattern = /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/;

function copyrightError(notice: CopyrightNotice) {
  if (notice.mode === "custom") {
    if (!notice.text.trim()) {
      return "Enter the copyright wording, or turn off custom wording.";
    }

    return notice.text.trim().length > copyrightTextLimit
      ? `Copyright wording must be ${copyrightTextLimit} characters or fewer.`
      : undefined;
  }

  if (notice.holder.trim().length > copyrightHolderLimit) {
    return `Copyright holder must be ${copyrightHolderLimit} characters or fewer.`;
  }

  return isBareCopyrightHolder(notice.holder)
    ? undefined
    : "Enter only the name. Podstead adds © and the year.";
}

export function validateShowFields(show: ShowInput): ShowFieldErrors {
  const errors: ShowFieldErrors = {};

  if (!show.title.trim()) {
    errors.title = "Enter a show title.";
  } else if (show.title.trim().length > 200) {
    errors.title = "Show title must be 200 characters or fewer.";
  }

  if (show.description.length > 10_000) {
    errors.description = "Description must be 10,000 characters or fewer.";
  }

  if (show.author.length > 200) {
    errors.author = "Author must be 200 characters or fewer.";
  }

  const email = show.email.trim();

  if (email && (!emailPattern.test(email) || email.length > 320)) {
    errors.email = "Enter a valid owner email address, or leave it empty.";
  }

  if (!languagePattern.test(show.language.trim())) {
    errors.language = "Use a language tag such as en or en-US.";
  }

  const copyright = copyrightError(show.copyrightNotice);

  if (copyright) {
    errors.copyright = copyright;
  }

  return errors;
}

function validateMarkers(markers: EpisodeInput["markers"]) {
  if (markers.length > 1000) {
    return "Episodes can have at most 1,000 markers.";
  }

  for (const marker of markers) {
    if (!marker.title.trim() || marker.title.length > 200) {
      return "Every marker needs a title (200 characters or fewer).";
    }

    if (!Number.isFinite(marker.offset) || marker.offset < 0) {
      return "Marker timestamps must be 0 seconds or later.";
    }
  }

  return undefined;
}

const isHttpsUrl = Schema.is(HttpsUrl);

function validateContentLinks(links: EpisodeInput["contentLinks"]) {
  if (links.length > maxContentLinks) {
    return `Episodes can have at most ${maxContentLinks} video links.`;
  }

  if (links.some((link) => !isHttpsUrl(link.href.trim()))) {
    return "Each video link needs an https:// address.";
  }

  if (new Set(links.map((link) => link.href.trim())).size !== links.length) {
    return "Each video link needs a different address.";
  }

  if (links.some((link) => link.label.length > 200)) {
    return "Link text must be 200 characters or fewer.";
  }

  return undefined;
}

export function formatContentLinks(links: ReadonlyArray<ContentLink>): string {
  if (!links.length) {
    return "None";
  }

  const count = `${links.length} ${links.length === 1 ? "link" : "links"}`;

  const hosts = new Set(
    links.flatMap((link) =>
      isHttpsUrl(link.href) ? [new URL(link.href).hostname.replace(/^www\./, "")] : [],
    ),
  );

  return hosts.size ? `${count} · ${[...hosts].join(", ")}` : count;
}

export const transcriptFormats: Record<TranscriptType, string> = {
  "application/x-subrip": "SRT",
  "text/vtt": "WebVTT",
  "application/json": "JSON",
  "text/html": "HTML",
  "text/plain": "Plain text",
};

export function transcriptName(transcript: Transcript) {
  return `${transcriptFormats[transcript.file.type]} ${transcript.captions ? "captions" : "transcript"}`;
}

export function formatTranscripts(transcripts: ReadonlyArray<Transcript>): string {
  return transcripts.length ? transcripts.map(transcriptName).join(", ") : "None";
}

export function validateEpisodeFields(episode: EpisodeInput): EpisodeFieldErrors {
  const errors: EpisodeFieldErrors = {};

  if (!episode.title.trim()) {
    errors.title = "Enter an episode title.";
  } else if (episode.title.trim().length > 200) {
    errors.title = "Episode title must be 200 characters or fewer.";
  }

  if (episode.description.length > 20_000) {
    errors.description = "Show notes must be 20,000 characters or fewer.";
  }

  if (!Number.isFinite(episode.duration) || episode.duration < 0 || episode.duration > 604_800) {
    errors.duration = "Duration must be between 0 and 604800 seconds.";
  }

  const markerError = validateMarkers(episode.markers);

  if (markerError) {
    errors.markers = markerError;
  }

  const linkError = validateContentLinks(episode.contentLinks);

  if (linkError) {
    errors.contentLinks = linkError;
  }

  return errors;
}

const hiddenDiffKeys = new Set([
  "id",
  "guid",
  "revision",
  "createdAt",
  "durationProvenance",
  "importedSource",
  "slug",
]);

const diffLabels = new Map<string, string>([
  ["title", "Title"],
  ["description", "Show notes"],
  ["audio", "Audio"],
  ["duration", "Duration"],
  ["explicit", "Explicit content"],
  ["type", "Type"],
  ["season", "Season"],
  ["number", "Episode number"],
  ["markers", "Chapters"],
  ["contentLinks", "Video links"],
  ["transcripts", "Transcripts"],
  ["author", "Author"],
  ["email", "Owner email"],
  ["language", "Language"],
  ["categories", "Categories"],
  ["copyrightNotice", "Copyright"],
  ["publicPages", "Public listening page"],
  ["cover", "Artwork"],
  ["website", "Website"],
]);

const decodeAsset = Schema.decodeUnknownOption(Asset);

const decodeMarkers = Schema.decodeUnknownOption(Schema.Array(Marker));

const decodeContentLinks = Schema.decodeUnknownOption(Schema.Array(ContentLink));

const decodeTranscripts = Schema.decodeUnknownOption(Schema.Array(Transcript));

const decodeCategories = Schema.decodeUnknownOption(ShowCategories);

const decodeCopyright = Schema.decodeUnknownOption(CopyrightNoticeSchema);

const mediaTypeNames: Record<Asset["type"], string> = {
  "audio/mpeg": "MP3",
  "audio/mp4": "M4A",
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  ...transcriptFormats,
};

const decimalSizeUnits = [
  [1e9, "GB"],
  [1e6, "MB"],
  [1e3, "kB"],
] as const;

const sizeNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

export function formatFileSize(bytes: number): string {
  const unit = decimalSizeUnits.find(([size]) => bytes >= size);

  if (!unit) {
    return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
  }

  return `${sizeNumber.format(bytes / unit[0])} ${unit[1]}`;
}

export function formatFileDetails(asset: Asset): string {
  return `${mediaTypeNames[asset.type]} · ${formatFileSize(asset.bytes)}`;
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  return `${minutes}:${String(secs).padStart(2, "0")}`;
}

function formatMarkersValue(markers: ReadonlyArray<Marker>): string {
  if (!markers.length) {
    return "None";
  }

  const preview = markers.slice(0, 3).map((item) => `${formatDuration(item.offset)} ${item.title}`);
  const suffix = markers.length > 3 ? ` (+${markers.length - 3} more)` : "";

  return `${markers.length} ${markers.length === 1 ? "chapter" : "chapters"}: ${preview.join(", ")}${suffix}`;
}

function formatCopyright(notice: CopyrightNotice) {
  if (notice.mode === "custom") {
    return notice.text;
  }

  return notice.holder ? `${notice.holder}, automatic year` : "None";
}

const keyedDiffFormatters = new Map([
  ["markers", (value: Schema.Json) => Option.map(decodeMarkers(value), formatMarkersValue)],
  [
    "categories",
    (value: Schema.Json) =>
      Option.map(decodeCategories(value), (entries) =>
        entries
          .map((entry) =>
            entry.subcategory ? `${entry.category} › ${entry.subcategory}` : entry.category,
          )
          .join(", "),
      ),
  ],
  ["copyrightNotice", (value: Schema.Json) => Option.map(decodeCopyright(value), formatCopyright)],
  [
    "contentLinks",
    (value: Schema.Json) =>
      Option.map(decodeContentLinks(value), (links) =>
        links.length
          ? links.map((link) => (link.label ? `${link.label}: ${link.href}` : link.href)).join(", ")
          : "None",
      ),
  ],
  ["transcripts", (value: Schema.Json) => Option.map(decodeTranscripts(value), formatTranscripts)],
]);

function formatStructuredDiff(key: string, value: Schema.Json): string {
  const keyed = keyedDiffFormatters.get(key)?.(value) ?? Option.none();

  if (Option.isSome(keyed)) {
    return keyed.value;
  }

  const parsedAsset = decodeAsset(value);

  if (Option.isSome(parsedAsset)) {
    return formatFileDetails(parsedAsset.value);
  }

  if (Array.isArray(value)) {
    return `${value.length} items`;
  }

  return JSON.stringify(value);
}

function formatDiffValue(key: string, value: Schema.Json | undefined): string {
  if (value === null || value === undefined || value === "") {
    return "None";
  }

  if (Schema.is(Schema.Boolean)(value)) {
    return value ? "Yes" : "No";
  }

  if (Schema.is(Schema.Number)(value)) {
    return key === "duration" ? formatDuration(value) : String(value);
  }

  if (Schema.is(Schema.String)(value)) {
    return value;
  }

  return formatStructuredDiff(key, value);
}

export function formatRevisionDiff(
  working: Schema.JsonObject,
  released: Schema.JsonObject | null,
): Array<DiffEntry> {
  const keys = Object.keys(working).filter(
    (key) =>
      !hiddenDiffKeys.has(key) && JSON.stringify(working[key]) !== JSON.stringify(released?.[key]),
  );

  return keys.map((key) => ({
    key,
    label: diffLabels.get(key) ?? key,
    released: formatDiffValue(key, released?.[key] ?? null),
    working: formatDiffValue(key, working[key]),
  }));
}
