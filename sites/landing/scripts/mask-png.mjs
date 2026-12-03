import { crc32, deflateSync } from "node:zlib";

function chunk(type, data) {
  const block = Buffer.alloc(data.length + 12);
  block.writeUInt32BE(data.length);
  block.write(type, 4);
  data.copy(block, 8);
  block.writeUInt32BE(crc32(block.subarray(4, -4)), block.length - 4);

  return block;
}

function bitDepth(levels) {
  return [1, 2, 4, 8].find((depth) => levels <= 2 ** depth) ?? 8;
}

export function maskPng({ width, height, alpha }, levels = 256) {
  const pixels = Buffer.from(alpha, "base64");

  if (pixels.length !== width * height) {
    throw new Error("Artwork alpha dimensions do not match.");
  }

  const depth = bitDepth(levels);
  const step = 255 / (levels - 1);
  const rowBytes = Math.ceil((width * depth) / 8);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = depth;
  header[9] = 3;
  const rows = Buffer.alloc((rowBytes + 1) * height);

  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const index = Math.round(pixels[row * width + column] / step);
      const bit = column * depth;
      rows[row * (rowBytes + 1) + 1 + (bit >> 3)] |= index << (8 - depth - (bit & 7));
    }
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("PLTE", Buffer.alloc(levels * 3)),
    chunk("tRNS", Buffer.from(Array.from({ length: levels }, (_, index) => Math.round(index * step)))),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
