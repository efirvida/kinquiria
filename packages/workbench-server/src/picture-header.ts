/**
 * What the first bytes of a PNG or a JPEG say of it: which of the two it is, its size in dots and how the camera turned it.
 *
 * It is read here, with no library of pictures: `sharp` ends the process of Electron on Linux when it is asked what a picture is,
 * or to turn one (ADR-0068, second amendment of 2026-12-31).
 */
import { crc32 } from "node:zlib";

export interface PictureHeader {
  readonly format: "png" | "jpeg";
  readonly width: number;
  readonly height: number;
  /** As EXIF numbers it: 1 as stored, 5 to 8 lying on a side. */
  readonly orientation: number;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ORIENTATION_TAG = 0x0112;

interface Orientation {
  readonly value: number;
  /** Where its two bytes are in the block, and how they are ordered. */
  readonly at: number;
  readonly little: boolean;
}

/** The orientation that a block of EXIF (a TIFF) says; nothing when it says none that can be. */
function orientationOf(tiff: Buffer): Orientation | undefined {
  if (tiff.length < 8) return undefined;
  const order = tiff.toString("latin1", 0, 2);
  if (order !== "II" && order !== "MM") return undefined;
  const little = order === "II";
  const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const u32 = (at: number) => (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
  if (u16(2) !== 42) return undefined;
  const first = u32(4);
  if (first + 2 > tiff.length) return undefined;
  const entries = u16(first);
  for (let entry = 0; entry < entries; entry++) {
    const at = first + 2 + entry * 12;
    if (at + 12 > tiff.length) return undefined;
    if (u16(at) !== ORIENTATION_TAG) continue;
    const value = u16(at + 8);
    return value >= 1 && value <= 8 ? { value, at: at + 8, little } : undefined;
  }
  return undefined;
}

/** The block of EXIF of a picture: where it starts and ends in its bytes. `chunk`: of a PNG, where the chunk that holds it starts. */
interface ExifBlock {
  readonly start: number;
  readonly end: number;
  readonly chunk?: number;
}

function pngExif(bytes: Buffer): ExifBlock | undefined {
  for (let at = 33; at + 8 <= bytes.length; ) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString("latin1", at + 4, at + 8);
    if (type === "eXIf") return { start: at + 8, end: at + 8 + length, chunk: at };
    if (type === "IEND") return undefined;
    at += 12 + length;
  }
  return undefined;
}

function pngHeader(bytes: Buffer): PictureHeader | undefined {
  // The signature, and the first chunk, which is `IHDR` with its thirteen bytes.
  if (bytes.length < 33 || bytes.readUInt32BE(8) !== 13) return undefined;
  if (bytes.toString("latin1", 12, 16) !== "IHDR") return undefined;
  const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  if (width === 0 || height === 0) return undefined;
  const exif = pngExif(bytes);
  const orientation = (exif && orientationOf(bytes.subarray(exif.start, exif.end))?.value) ?? 1;
  return { format: "png", width, height, orientation };
}

function jpegHeader(
  bytes: Buffer,
): (PictureHeader & { readonly exif: ExifBlock | undefined }) | undefined {
  let exif: ExifBlock | undefined;
  for (let at = 2; at + 4 <= bytes.length; ) {
    if (bytes[at] !== 0xff) return undefined;
    const marker = bytes[at + 1] as number;
    // A byte of filling before a marker, and the markers that have nothing after them.
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      at += 2;
      continue;
    }
    // The end, or the dots themselves, with no frame before them.
    if (marker === 0xd9 || marker === 0xda) return undefined;
    const length = bytes.readUInt16BE(at + 2);
    if (length < 2 || at + 2 + length > bytes.length) return undefined;
    const frame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (frame) {
      if (length < 7) return undefined;
      const [height, width] = [bytes.readUInt16BE(at + 5), bytes.readUInt16BE(at + 7)];
      if (width === 0 || height === 0) return undefined;
      const orientation = (exif && orientationOf(bytes.subarray(exif.start, exif.end))?.value) ?? 1;
      return { format: "jpeg", width, height, orientation, exif };
    }
    if (
      marker === 0xe1 &&
      exif === undefined &&
      bytes.toString("latin1", at + 4, at + 10) === "Exif\0\0"
    )
      exif = { start: at + 10, end: at + 2 + length };
    at += 2 + length;
  }
  return undefined;
}

const isPng = (bytes: Buffer) => bytes.subarray(0, 8).equals(PNG_SIGNATURE);
const isJpeg = (bytes: Buffer) => bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8;

/** What the bytes are, whatever their name says; nothing when they are neither a PNG nor a JPEG that can be read. */
export function pictureHeader(bytes: Buffer): PictureHeader | undefined {
  try {
    if (isPng(bytes)) return pngHeader(bytes);
    if (isJpeg(bytes)) {
      const read = jpegHeader(bytes);
      if (read === undefined) return undefined;
      const { exif: _, ...header } = read;
      return header;
    }
  } catch {
    // A length that points past the end.
  }
  return undefined;
}

/**
 * The same picture, saying that it is seen as it is stored. A program that shows a picture turns it as its EXIF says, and not all
 * of them do: what puts the picture in its place turns it itself, and takes the word of the camera out with this.
 */
export function asStored(bytes: Buffer): Buffer {
  try {
    const exif = isPng(bytes)
      ? pngExif(bytes)
      : isJpeg(bytes)
        ? jpegHeader(bytes)?.exif
        : undefined;
    if (exif === undefined) return bytes;
    const said = orientationOf(bytes.subarray(exif.start, exif.end));
    if (said === undefined || said.value === 1) return bytes;
    const out = Buffer.from(bytes);
    if (said.little) out.writeUInt16LE(1, exif.start + said.at);
    else out.writeUInt16BE(1, exif.start + said.at);
    // A chunk of a PNG ends with the sum of its name and what it holds.
    if (exif.chunk !== undefined)
      out.writeUInt32BE(crc32(out.subarray(exif.chunk + 4, exif.end)), exif.end);
    return out;
  } catch {
    return bytes;
  }
}
