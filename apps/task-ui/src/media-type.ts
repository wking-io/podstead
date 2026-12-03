import { normalizeMediaType } from "../../../packages/contracts/src/index";
import type { MediaType } from "../../../packages/contracts/src/index";

export function resolveMediaType(file: Pick<File, "name" | "type">): MediaType {
  const mediaType = normalizeMediaType(file.type, file.name);

  if (!mediaType) {
    throw new Error(
      "Unsupported file format. Use MP3, M4A, JPEG, PNG, or an SRT, WebVTT, JSON, HTML or text transcript.",
    );
  }

  return mediaType;
}
