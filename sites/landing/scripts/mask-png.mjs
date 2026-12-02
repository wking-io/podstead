import { crc32, deflateSync } from "node:zlib";

function chunk(type, data) {
  const block = Buffer.alloc(data.length + 12);
  block.writeUInt32BE(data.length);
  block.write(type, 4);
  data.copy(block, 8);
  block.writeUInt32BE(crc32(block.subarray(4, -4)), block.length - 4);

  return block;
}

export function maskPng({ width, height, alpha }) {
  const pixels = Buffer.from(alpha, "base64");

  if (pixels.length !== width * height) {
    throw new Error("Artwork alpha dimensions do not match.");
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 3;
  const rows = Buffer.alloc((width + 1) * height);

  for (let row = 0; row < height; row++) {
    pixels.copy(rows, row * (width + 1) + 1, row * width, (row + 1) * width);
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("PLTE", Buffer.alloc(256 * 3)),
    chunk("tRNS", Buffer.from(Array.from({ length: 256 }, (_, index) => index))),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
