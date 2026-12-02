import { Option, Schema } from "effect";
import { MediaType } from "../../../packages/contracts/src/index";

const mimeAliases = new Map<string, typeof MediaType.Type>([
  ["audio/mpeg", "audio/mpeg"],
  ["audio/mp3", "audio/mpeg"],
  ["audio/x-mpeg", "audio/mpeg"],
  ["audio/mp4", "audio/mp4"],
  ["audio/x-m4a", "audio/mp4"],
  ["audio/m4a", "audio/mp4"],
  ["image/jpeg", "image/jpeg"],
  ["image/jpg", "image/jpeg"],
  ["image/png", "image/png"],
]);

const extensionTypes = new Map<string, typeof MediaType.Type>([
  ["mp3", "audio/mpeg"],
  ["m4a", "audio/mp4"],
  ["mp4", "audio/mp4"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["png", "image/png"],
]);

export function resolveMediaType(file: Pick<File, "name" | "type">): typeof MediaType.Type {
  const normalized = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  const extension = file.name.split(".").pop()?.trim().toLowerCase() ?? "";
  const candidate = mimeAliases.get(normalized) ?? extensionTypes.get(extension);
  const decoded = Schema.decodeUnknownOption(MediaType)(candidate);

  if (Option.isNone(decoded)) {
    throw new Error("Unsupported file format. Use MP3, M4A, JPEG, or PNG.");
  }

  return decoded.value;
}
