/** The numbers of a picture of a FITS file: a box of one of its planes, made smaller when it has more than is seen. */
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { type Header, numberOf, type Part, textOf } from "./header.js";
import { unrice } from "./rice.js";
import { type FitsSource, FitsTrouble } from "./source.js";
import { type Column, columnsOf, heapOf, listPlace, sizeOf } from "./table.js";

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface Seen {
  readonly width: number;
  readonly height: number;
  /** How many of its numbers one of these stands for, along each side. */
  readonly step: number;
  readonly values: Float64Array;
  readonly range?: { min: number; max: number; low: number; high: number };
}

const PIECE = 4 * 1024 * 1024;
/** Of a larger box not every row is read: enough of them to see it. */
const MOST_READ = 100_000_000;
/** The numbers that say between which two most of them are. */
const SAMPLE = 400_000;
/** Of a hundred numbers, how many are left out at each end. */
const LEFT_OUT = 0.25;
/** The most numbers a tile may have. */
const MOST_IN_TILE = 100_000_000;

const unpack = promisify(gunzip);

/** The numbers of these bytes, which are written with the greatest first. */
function numbersIn(bytes: Buffer, bitpix: number): ArrayLike<number> {
  if (bitpix === 8) return bytes;
  const size = Math.abs(bitpix) / 8;
  // A copy: these bytes may be of the file held in memory, and they are turned round.
  const own = Buffer.from(new ArrayBuffer(bytes.length));
  bytes.copy(own);
  const count = bytes.length / size;
  if (size === 2) return new Int16Array(own.swap16().buffer, 0, count);
  if (size === 4) {
    const { buffer } = own.swap32();
    return bitpix < 0 ? new Float32Array(buffer, 0, count) : new Int32Array(buffer, 0, count);
  }
  const { buffer } = own.swap64();
  return bitpix < 0
    ? new Float64Array(buffer, 0, count)
    : Float64Array.from(new BigInt64Array(buffer, 0, count), Number);
}

type Row = (y: number, numbers: ArrayLike<number>, from: number) => void;

async function plainRows(
  source: FitsSource,
  part: Part,
  plane: number,
  box: Box,
  every: number,
  row: Row,
): Promise<void> {
  const size = Math.abs(part.bitpix) / 8;
  const [height, width] = part.shape.slice(-2) as [number, number];
  const line = width * size;
  const start = part.at + plane * height * line + box.x * size;
  const together = every > 1 ? 1 : Math.max(1, Math.floor(PIECE / line));
  for (let y = box.y; y < box.y + box.height; y += every > 1 ? every : together) {
    const rows = Math.min(together, box.y + box.height - y);
    const bytes = await source.read(start + y * line, (rows - 1) * line + box.width * size);
    const numbers = numbersIn(bytes, part.bitpix);
    for (let n = 0; n < rows; n++) row(y + n, numbers, n * width);
  }
}

/** The numbers that are taken from each value when a picture of decimal numbers is packed (FITS Standard 4.0, appendix I). */
const DITHER = (() => {
  const numbers = new Float32Array(10_000);
  let seed = 1;
  for (let n = 0; n < numbers.length; n++) {
    seed = (16807 * seed) % 2147483647;
    numbers[n] = seed / 2147483647;
  }
  return numbers;
})();
const ZERO = -2147483646;

interface Tiles {
  readonly way: string;
  readonly columns: ReadonlyMap<string, Column>;
  readonly block: number;
  readonly size: 1 | 2 | 4;
  readonly dither: string;
  readonly seed: number;
  readonly none: number | undefined;
}
function tilesOf(part: Part): Tiles {
  const { header } = part;
  const way = textOf(header, "ZCMPTYPE").trim();
  if (!["RICE_1", "RICE_ONE", "GZIP_1", "GZIP_2", "NOCOMPRESS"].includes(way))
    throw new FitsTrouble("kind", way);
  const extra = new Map<string, number>();
  for (let n = 1; header.values.has(`ZNAME${n}`); n++)
    extra.set(textOf(header, `ZNAME${n}`).trim(), numberOf(header, `ZVAL${n}`));
  const size = extra.get("BYTEPIX") ?? 4;
  if (size !== 1 && size !== 2 && size !== 4) throw new FitsTrouble("kind", way);
  const none = header.values.get("ZBLANK");
  return {
    way,
    columns: new Map(columnsOf(part).map((column) => [column.name.split(",", 1)[0] ?? "", column])),
    block: extra.get("BLOCKSIZE") ?? 32,
    size,
    dither: textOf(header, "ZQUANTIZ").trim(),
    seed: numberOf(header, "ZDITHER0", 1),
    none: typeof none === "number" ? none : undefined,
  };
}

/** The numbers of one tile, as they were before they were packed. */
async function tileOf(
  source: FitsSource,
  part: Part,
  tiles: Tiles,
  index: number,
  count: number,
): Promise<ArrayLike<number>> {
  const { header } = part;
  const line = numberOf(header, "NAXIS1");
  const row = await source.read(part.at + index * line, line);
  const packed = async (name: string): Promise<Buffer | undefined> => {
    const column = tiles.columns.get(name);
    if (column === undefined || (column.kind !== "P" && column.kind !== "Q")) return undefined;
    const place = listPlace(row.subarray(column.at), column.kind);
    const bytes = place.count * sizeOf(column.of);
    return bytes > 0 ? source.read(heapOf(part) + place.at, bytes) : undefined;
  };
  const told = (name: string): number | undefined => {
    const column = tiles.columns.get(name);
    if (column === undefined) return undefined;
    return column.kind === "E" ? row.readFloatBE(column.at) : row.readDoubleBE(column.at);
  };
  const written = (bytes: Buffer): number => {
    const size = bytes.length / count;
    if (![1, 2, 4, 8].includes(size)) throw new FitsTrouble("short");
    return size;
  };
  const inflated = (bytes: Buffer): Promise<Buffer> =>
    unpack(bytes, { maxOutputLength: count * 8 }).catch(() => {
      throw new FitsTrouble("short");
    });
  // What could not be made whole numbers is kept as it was.
  const kept = await packed("GZIP_COMPRESSED_DATA");
  if (kept !== undefined) return numbersIn(await inflated(kept), part.bitpix);
  const plain = await packed("UNCOMPRESSED_DATA");
  if (plain !== undefined) return numbersIn(plain, part.bitpix);
  const bytes = await packed("COMPRESSED_DATA");
  if (bytes === undefined) throw new FitsTrouble("short");

  const scale = told("ZSCALE") ?? header.values.get("ZSCALE");
  const zero = told("ZZERO") ?? header.values.get("ZZERO");
  const made = part.bitpix < 0 && typeof scale === "number" && scale !== 0;
  let numbers: ArrayLike<number>;
  if (tiles.way.startsWith("RICE")) numbers = unrice(bytes, count, tiles.block, tiles.size);
  else {
    let whole = tiles.way === "NOCOMPRESS" ? bytes : await inflated(bytes);
    const size = written(whole);
    if (tiles.way === "GZIP_2") {
      // The first byte of every number, then the second of every one…
      const together = Buffer.alloc(whole.length);
      for (let n = 0; n < count; n++)
        for (let byte = 0; byte < size; byte++)
          together[n * size + byte] = whole[byte * count + n] as number;
      whole = together;
    }
    numbers = numbersIn(whole, part.bitpix < 0 && !made ? part.bitpix : size * 8);
  }
  if (!made) return numbers;

  const values = new Float64Array(count);
  const moved = typeof zero === "number" ? zero : 0;
  const dithered = tiles.dither.startsWith("SUBTRACTIVE_DITHER");
  let first = (index + tiles.seed - 1) % DITHER.length;
  let next = Math.floor((DITHER[first] as number) * 500);
  const none = told("ZBLANK") ?? tiles.none ?? -2147483647;
  for (let n = 0; n < count; n++) {
    const number = numbers[n] as number;
    values[n] =
      number === none
        ? Number.NaN
        : number === ZERO && tiles.dither === "SUBTRACTIVE_DITHER_2"
          ? 0
          : (dithered ? number - (DITHER[next] as number) + 0.5 : number) * scale + moved;
    if (dithered && ++next === DITHER.length) {
      first = (first + 1) % DITHER.length;
      next = Math.floor((DITHER[first] as number) * 500);
    }
  }
  return values;
}

async function packedRows(
  source: FitsSource,
  part: Part,
  places: readonly number[],
  box: Box,
  every: number,
  row: Row,
): Promise<void> {
  const tiles = tilesOf(part);
  // From here on the axes go as the file has them: along the row first.
  const sizes = [...part.shape].reverse();
  const tile = sizes.map((size, n) =>
    Math.max(1, Math.min(size, numberOf(part.header, `ZTILE${n + 1}`, n === 0 ? size : 1))),
  );
  const across = sizes.map((size, n) => Math.ceil(size / (tile[n] as number)));
  const [wide = 1, high = 1] = tile;
  const others = [...places].reverse();
  let before = 0;
  let inside = 0;
  let step = (across[0] ?? 1) * (across[1] ?? 1);
  let deep = 1;
  others.forEach((place, n) => {
    const size = tile[n + 2] ?? 1;
    before += Math.floor(place / size) * step;
    step *= across[n + 2] ?? 1;
    inside += (place % size) * deep;
    deep *= Math.min(size, (sizes[n + 2] as number) - Math.floor(place / size) * size);
  });
  const [width = 0, height = 0] = sizes;
  if (wide * high * deep > MOST_IN_TILE) throw new FitsTrouble("large");
  const [left, right] = [Math.floor(box.x / wide), Math.floor((box.x + box.width - 1) / wide)];
  for (let down = Math.floor(box.y / high); down * high < box.y + box.height; down++) {
    const top = down * high;
    const rows = Math.min(high, height - top);
    const wanted = (y: number) => y >= box.y && y < box.y + box.height && (y - box.y) % every === 0;
    if (!Array.from({ length: rows }, (_, n) => top + n).some(wanted)) continue;
    const band = new Float64Array(box.width * rows);
    for (let at = left; at <= right; at++) {
      const begin = at * wide;
      const columns = Math.min(wide, width - begin);
      const numbers = await tileOf(
        source,
        part,
        tiles,
        before + down * (across[0] as number) + at,
        columns * rows * deep,
      );
      const [from, to] = [Math.max(begin, box.x), Math.min(begin + columns, box.x + box.width)];
      for (let n = 0; n < rows; n++)
        for (let x = from; x < to; x++)
          band[n * box.width + x - box.x] = numbers[
            (inside * rows + n) * columns + x - begin
          ] as number;
    }
    for (let n = 0; n < rows; n++) if (wanted(top + n)) row(top + n, band, n * box.width);
  }
}

/** What the header says that turns the numbers of the file into the ones that were measured. */
function measured(header: Header, bitpix: number) {
  const none = header.values.get("BLANK");
  return {
    scale: numberOf(header, "BSCALE", 1),
    zero: numberOf(header, "BZERO"),
    none: bitpix > 0 && typeof none === "number" ? none : undefined,
  };
}

/** The box, with at most `most` numbers along each side: each is the middle one of those it stands for. */
export async function seenOf(
  source: FitsSource,
  part: Part,
  places: readonly number[],
  box: Box,
  most: number,
  ranged: boolean,
): Promise<Seen> {
  const step = Math.max(1, Math.ceil(Math.max(box.width, box.height) / most));
  const width = Math.ceil(box.width / step);
  const height = Math.ceil(box.height / step);
  const every = Math.min(step, Math.max(1, Math.ceil((box.width * box.height) / MOST_READ)));
  const { scale, zero, none } = measured(part.header, part.bitpix);
  const sums = new Float64Array(width * height);
  const counts = new Uint32Array(width * height);
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  const skip = Math.max(1, Math.floor((box.width * (box.height / every)) / SAMPLE));
  const sample: number[] = [];
  let turn = 0;
  const row: Row = (y, numbers, from) => {
    const line = Math.floor((y - box.y) / step) * width;
    for (let x = 0; x < box.width; x++) {
      const number = numbers[from + x] as number;
      const value = number === none ? Number.NaN : number * scale + zero;
      if (!Number.isFinite(value)) continue;
      const at = line + (step === 1 ? x : Math.floor(x / step));
      sums[at] = (sums[at] as number) + value;
      counts[at] = (counts[at] as number) + 1;
      if (!ranged) continue;
      if (value < min) min = value;
      if (value > max) max = value;
      if (++turn === skip) {
        sample.push(value);
        turn = 0;
      }
    }
  };
  if (part.packed) await packedRows(source, part, places, box, every, row);
  else {
    let plane = 0;
    places.forEach((place, axis) => {
      plane = plane * (part.shape[axis] as number) + place;
    });
    await plainRows(source, part, plane, box, every, row);
  }
  const values = sums.map((sum, n) => (counts[n] === 0 ? Number.NaN : sum / (counts[n] as number)));
  if (!ranged || min > max) return { width, height, step, values };
  const sorted = Float64Array.from(sample).sort();
  const near = (share: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * share) / 100))];
  const [low = min, high = max] = [near(LEFT_OUT), near(100 - LEFT_OUT)];
  // A sky with nothing in it but a few stars: most of its numbers are one.
  const range = low < high ? { min, max, low, high } : { min, max, low: min, high: max };
  return { width, height, step, values, range };
}
