import { Option, Schema } from "effect";
import { fail, formatFileSize } from "@podstead/contracts";
import type { MediaType, TranscriptType } from "@podstead/contracts";

export const artworkHeaderBytes = 64_000;

export function inspectMediaHeader(bytes: Uint8Array, type: Exclude<MediaType, TranscriptType>) {
  const tag = new TextDecoder().decode(bytes.subarray(0, 12));

  if (type === "audio/mpeg") {
    if (tag.startsWith("ID3") || (bytes[0] === 255 && (bytes[1] & 224) === 224)) {
      return;
    }
  } else if (type === "audio/mp4") {
    if (tag.slice(4, 8) === "ftyp") {
      return;
    }
  } else {
    const { width, height } = imageDimensions(bytes, type);

    if (width === height && width >= 1400 && width <= 3000) {
      return;
    }

    throw fail(
      "Validation",
      `Artwork must be a square 1400–3000 px PNG or JPEG with readable dimensions in its first ${formatFileSize(artworkHeaderBytes)}.`,
    );
  }

  throw fail("Validation", "File signature does not match its declared media type.");
}

function imageDimensions(bytes: Uint8Array, type: "image/png" | "image/jpeg") {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = new TextDecoder().decode(bytes.subarray(1, 4));

  if (type === "image/png" && bytes.length >= 24 && bytes[0] === 137 && tag === "PNG") {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }

  if (type === "image/jpeg" && bytes[0] === 255 && bytes[1] === 216) {
    return jpegDimensions(bytes, view);
  }

  return { width: 0, height: 0 };
}

function jpegDimensions(bytes: Uint8Array, view: DataView) {
  for (let at = 2; at + 8 < bytes.length;) {
    if (bytes[at] !== 255) {
      break;
    }

    const marker = bytes[at + 1];

    if (marker === 255) {
      at++;
      continue;
    }

    if (marker === 218 || marker === 217) {
      break;
    }

    const length = view.getUint16(at + 2);

    if (length < 2 || at + 2 + length > bytes.length) {
      break;
    }

    if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) {
      return { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
    }

    at += length + 2;
  }

  return { width: 0, height: 0 };
}

const srtTime = String.raw`\d{1,3}:\d\d:\d\d[,.]\d{1,3}`;

const vttTime = String.raw`(?:\d{1,3}:)?\d\d:\d\d\.\d{3}`;

const srtTiming = new RegExp(`^(${srtTime}) --> (${srtTime})(?:\\s.*)?$`);

const vttTiming = new RegExp(`^(${vttTime}) --> (${vttTime})(?:\\s.*)?$`);

function seconds(value: string) {
  return value
    .replace(",", ".")
    .split(":")
    .reduce((total, part) => total * 60 + Number(part), 0);
}

function cueBlocks(text: string) {
  return text
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .replaceAll(/^[ \t]+$/gm, "")
    .split(/\n{2,}/)
    .map((block) => block.split("\n").filter((line) => line.trim()))
    .filter((lines) => lines.length);
}

function validTiming(line: string | undefined, pattern: RegExp) {
  const match = line === undefined ? null : pattern.exec(line.trim());

  return !!match && seconds(match[1]) <= seconds(match[2]);
}

function srtCues(text: string) {
  const blocks = cueBlocks(text);

  return (
    blocks.length > 0 &&
    blocks.every((lines) => {
      const timing = /^\d+$/.test(lines[0].trim()) ? lines[1] : lines[0];

      return validTiming(timing, srtTiming);
    })
  );
}

function vttCues(text: string) {
  const [header, ...blocks] = cueBlocks(text);

  if (!header || !/^WEBVTT(?:[ \t].*)?$/.test(header[0])) {
    return false;
  }

  const cues = blocks.filter((lines) => !/^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0]));

  return (
    cues.length > 0 &&
    cues.every((lines) =>
      validTiming(
        lines.find((line) => line.includes("-->")),
        vttTiming,
      ),
    )
  );
}

const JsonTranscript = Schema.Struct({
  segments: Schema.Array(
    Schema.Struct({
      startTime: Schema.Number.check(Schema.isFinite(), Schema.isGreaterThanOrEqualTo(0)),
      endTime: Schema.Number.check(Schema.isFinite(), Schema.isGreaterThanOrEqualTo(0)),
      body: Schema.String,
    }),
  ).check(Schema.isMinLength(1)),
});

function jsonSegments(text: string) {
  return Option.isSome(Schema.decodeUnknownOption(Schema.fromJsonString(JsonTranscript))(text));
}

const transcriptChecks: Record<TranscriptType, (text: string) => boolean> = {
  "application/x-subrip": srtCues,
  "text/vtt": vttCues,
  "application/json": jsonSegments,
  "text/html": (text) => text.trim().length > 0,
  "text/plain": (text) => text.trim().length > 0,
};

const transcriptProblems: Record<TranscriptType, string> = {
  "application/x-subrip":
    "This SRT file has no readable cues. Each cue needs a start --> end time line such as 00:00:01,000 --> 00:00:04,000.",
  "text/vtt":
    "This WebVTT file is not readable. It must start with WEBVTT and contain cues with start --> end times.",
  "application/json":
    "This JSON transcript is not readable. It needs a segments list with startTime, endTime and body.",
  "text/html": "This transcript is empty.",
  "text/plain": "This transcript is empty.",
};

export function inspectTranscript(bytes: Uint8Array, type: TranscriptType) {
  let text: string;

  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    throw fail("Validation", "Transcripts must be UTF-8 text.");
  }

  if (!transcriptChecks[type](text)) {
    throw fail("Validation", transcriptProblems[type]);
  }
}
