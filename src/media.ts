import { fail, type Asset } from "@r2cast/contracts";

// Inspect bounded headers only. Audio duration remains explicitly supplied;
// this check does not claim to decode or transcode the finished media.
export function inspectMediaHeader(bytes: Uint8Array, type: Asset["type"]) {
  const tag = new TextDecoder().decode(bytes.subarray(0, 12));
  if (type === "audio/mpeg") {
    if (tag.startsWith("ID3") || (bytes[0] === 255 && (bytes[1]! & 224) === 224)) return;
  } else if (type === "audio/mp4") {
    if (tag.slice(4, 8) === "ftyp") return;
  } else {
    let width = 0,
      height = 0;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (
      type === "image/png" &&
      bytes.length >= 24 &&
      bytes[0] === 137 &&
      tag.slice(1, 4) === "PNG"
    ) {
      width = view.getUint32(16);
      height = view.getUint32(20);
    } else if (type === "image/jpeg" && bytes[0] === 255 && bytes[1] === 216) {
      for (let at = 2; at + 8 < bytes.length;) {
        if (bytes[at] !== 255) break;
        const marker = bytes[at + 1]!;
        if (marker === 255) {
          at++;
          continue;
        }
        if (marker === 218 || marker === 217) break;
        const length = view.getUint16(at + 2);
        if (length < 2 || at + 2 + length > bytes.length) break;
        if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) {
          height = view.getUint16(at + 5);
          width = view.getUint16(at + 7);
          break;
        }
        at += length + 2;
      }
    }
    if (width === height && width >= 1400 && width <= 3000) return;
    throw fail(
      "Validation",
      "Artwork must be a square 1400–3000 px PNG or JPEG with readable dimensions in its first 64 KiB.",
    );
  }
  throw fail("Validation", "File signature does not match its declared media type.");
}
