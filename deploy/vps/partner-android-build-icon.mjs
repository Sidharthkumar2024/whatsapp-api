import { deflateSync, inflateSync } from "node:zlib";

const PNG_SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");
const MAX_ICON_SIZE = 2048;
const GLYPHS = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 14], H: [17, 17, 17, 31, 17, 17, 17],
  I: [31, 4, 4, 4, 4, 4, 31], J: [7, 2, 2, 2, 18, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
};

function checksum(buffer) {
  let crc = 0xffff_ffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let step = 0; step < 8; step += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb8_8320 : 0);
  }
  return (crc ^ 0xffff_ffff) >>> 0;
}

function chunk(type, data) {
  const bytes = Buffer.alloc(data.length + 12);
  bytes.writeUInt32BE(data.length, 0);
  bytes.write(type, 4, 4, "ascii");
  data.copy(bytes, 8);
  bytes.writeUInt32BE(checksum(bytes.subarray(4, 8 + data.length)), 8 + data.length);
  return bytes;
}

function initialIcon(appName, brandColor, notification) {
  const text = appName.normalize("NFKD").split(/\s+/).flatMap((word) => {
    const initial = word.slice(0, 1).toUpperCase();
    return GLYPHS[initial] ? [initial] : [];
  }).slice(0, 2);
  const glyphs = (text.length ? text : ["P"]).map((letter) => GLYPHS[letter]);
  const size = notification ? 96 : 512;
  // A generous safe area keeps initials inside Android's adaptive icon mask.
  const scale = notification ? 5 : 17;
  const marginTop = Math.floor((size - 7 * scale) / 2);
  const marginLeft = Math.floor((size - (glyphs.length * 6 - 1) * scale) / 2);
  const rgb = Buffer.from(brandColor.slice(1), "hex");
  const ink = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] > 155 ? 20 : 255;
  const channels = notification ? 4 : 3;
  const stride = size * channels + 1;
  const pixels = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const row = Math.floor((y - marginTop) / scale);
      const col = Math.floor((x - marginLeft) / scale);
      const glyph = glyphs[Math.floor(col / 6)];
      const bit = row >= 0 && row < 7 && glyph && col % 6 < 5 && glyph[row] & (16 >> (col % 6));
      const pixel = y * stride + 1 + x * channels;
      for (let channel = 0; channel < 3; channel += 1) pixels[pixel + channel] = notification ? 255 : bit ? ink : rgb[channel];
      if (notification) pixels[pixel + 3] = bit ? 255 : 0;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = notification ? 6 : 2;
  return Buffer.concat([PNG_SIGNATURE, chunk("IHDR", header), chunk("IDAT", deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))]);
}

export function fallbackIcon(appName, brandColor) {
  return initialIcon(appName, brandColor, false);
}

export function notificationIcon(appName) {
  return initialIcon(appName, "#000000", true);
}

export function vettedIcon(bytes) {
  const invalid = () => new Error("Use a static square PNG, at most 2048 pixels per side.");
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) throw invalid();
  const parts = [PNG_SIGNATURE];
  const data = [];
  let expectedLength = 0;
  let stride = 0;
  let ended = false;
  let offset = PNG_SIGNATURE.length;
  let hasPalette = false;
  let paletteRequired = false;
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length || ended) throw invalid();
    const length = bytes.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > bytes.length) throw invalid();
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const body = bytes.subarray(offset + 8, end - 4);
    if (bytes.readUInt32BE(end - 4) !== checksum(bytes.subarray(offset + 4, end - 4))) throw invalid();
    if (type === "IHDR" && offset === PNG_SIGNATURE.length && length === 13) {
      const width = body.readUInt32BE(0);
      const height = body.readUInt32BE(4);
      const [depth, color, compression, filter, interlace] = body.subarray(8);
      const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color];
      if (
        width < 48 || width !== height || width > MAX_ICON_SIZE ||
        !channels || !(depth === 8 || ((color === 0 || color === 3) && [1, 2, 4].includes(depth))) ||
        compression !== 0 || filter !== 0 || interlace !== 0
      ) throw invalid();
      stride = 1 + Math.ceil(width * channels * depth / 8);
      expectedLength = width * stride;
      paletteRequired = color === 3;
      parts.push(bytes.subarray(offset, end));
    } else if (!expectedLength || type === "IHDR") {
      throw invalid();
    } else if (type === "PLTE") {
      if (hasPalette || data.length || length === 0 || length % 3 || length > 768) throw invalid();
      hasPalette = true;
      parts.push(bytes.subarray(offset, end));
    } else if (type === "tRNS") {
      if (data.length || length > 256) throw invalid();
      parts.push(bytes.subarray(offset, end));
    } else if (type === "IDAT") {
      data.push(body);
      parts.push(bytes.subarray(offset, end));
    } else if (type === "IEND" && length === 0) {
      ended = true;
      parts.push(bytes.subarray(offset, end));
    } else if (!/^[a-z][a-zA-Z]{3}$/.test(type) || type === "acTL" || type === "fdAT" || type === "fcTL") {
      throw invalid();
    }
    offset = end;
  }
  if (!ended || !data.length || (paletteRequired && !hasPalette)) throw invalid();
  try {
    const pixels = inflateSync(Buffer.concat(data), { maxOutputLength: expectedLength });
    if (pixels.length !== expectedLength) throw invalid();
    for (let row = 0; row < expectedLength; row += stride) {
      if (pixels[row] > 4) throw invalid();
    }
  } catch {
    throw invalid();
  }
  // Remove ancillary metadata that can carry personal information.
  return Buffer.concat(parts);
}
