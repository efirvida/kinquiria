/**
 * The FITS files here were written by astropy, and `truth.json` has what astropy reads in them: the numbers of a picture
 * (every `step` of them), the first rows of a table. KINQUIRIA_FITS names a folder with others to compare.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { createFitsService } from "./fits.js";

const FIXTURES =
  process.env["KINQUIRIA_FITS"] ??
  fileURLToPath(new URL("../../src/fixtures/fits/", import.meta.url));
const fits = createFitsService({ projectDir: FIXTURES });

type Cell = string | number | null | readonly Cell[];
interface Truth {
  readonly name: string;
  readonly columns?: readonly string[];
  readonly n?: number;
  readonly rows?: readonly (readonly Cell[])[];
  readonly shape?: readonly number[];
  readonly step: number;
  readonly some?: readonly (number | null)[];
  readonly min: number;
  readonly max: number;
}
const { sky, ...files } = JSON.parse(readFileSync(join(FIXTURES, "truth.json"), "utf8")) as Record<
  string,
  readonly Truth[]
> & { sky: readonly (readonly number[])[] };

const floats = (text: string, exact?: true): Float32Array | Float64Array => {
  const { buffer } = Uint8Array.from(Buffer.from(text, "base64"));
  return exact ? new Float64Array(buffer) : new Float32Array(buffer);
};
const near = (one: number, other: number): boolean =>
  Object.is(one, other) || Math.abs(one - other) <= 2e-6 * Math.max(1e-30, Math.abs(other));

/** Whether a cell says what astropy read: numbers may be written with other figures. */
function same(cell: string, truth: Cell): boolean {
  if (truth === null) return cell === "NaN" || cell === "";
  if (typeof truth === "string") return cell === truth;
  if (typeof truth === "number") return near(Number(cell), truth);
  if (cell.endsWith("j")) {
    const [, real = "", other = ""] = /^(.+?)([+-][^+-]+)j$/.exec(cell) ?? [];
    return same(real, truth[0] as Cell) && same(other, truth[1] as Cell);
  }
  const parts = cell.replace(/^\[|\]$/g, "").split(", ");
  return parts.length === truth.length && parts.every((part, n) => same(part, truth[n] as Cell));
}

for (const [path, truths] of Object.entries(files)) {
  test(`${path} is read as astropy reads it`, async () => {
    const { parts } = await fits.open({ path });
    assert.equal(parts.length, truths.length);
    for (const [part, truth] of truths.entries()) {
      const said = parts[part];
      const where = `${path} ${part} ${truth.name}`;
      assert.equal(said?.name.toUpperCase(), truth.name.toUpperCase(), where);
      if (truth.columns !== undefined) {
        const page = await fits.window({ path, part, rows: 5 });
        assert.deepEqual(
          page.columns.map((name) => name.split(",")[0]),
          truth.columns,
        );
        assert.equal(page.totalRows, truth.n);
        for (const [n, row] of (truth.rows ?? []).entries())
          for (const [c, cell] of row.entries())
            assert.ok(
              same(page.rows[n]?.[c] as string, cell),
              `${where}, ${truth.columns[c]}: ${page.rows[n]?.[c]} is not ${JSON.stringify(cell)}`,
            );
      } else if (truth.shape === undefined) assert.equal(said.kind, "none");
      else {
        assert.deepEqual(said.shape, truth.shape, where);
        if (truth.shape.length === 1) {
          const { rows } = await fits.window({ path, part, rows: 100 });
          truth.some?.forEach((value, n) => {
            assert.ok(same(rows[n * truth.step]?.[0] ?? "", value), where);
          });
          continue;
        }
        const [height = 1, width = 1] = truth.shape.slice(-2);
        const planes = new Map<number, Float32Array | Float64Array>();
        for (const [n, value] of (truth.some ?? []).entries()) {
          const at = n * truth.step;
          const plane = Math.floor(at / (width * height));
          let values = planes.get(plane);
          if (values === undefined) {
            const held = truth.shape.slice(0, -2);
            let left = plane;
            const places = [...held].reverse().map((size) => {
              const place = left % size;
              left = Math.floor(left / size);
              return place;
            });
            const seen = await fits.picture({ path, part, most: 2048, at: places.reverse() });
            values = floats(seen.values, seen.exact);
            planes.set(plane, values);
            if (held.length === 0) {
              assert.ok(near(seen.range?.min as number, truth.min), `${where}: least`);
              assert.ok(near(seen.range?.max as number, truth.max), `${where}: greatest`);
            }
          }
          const found = values[at % (width * height)] as number;
          assert.ok(
            value === null ? Number.isNaN(found) : near(found, value),
            `${where} at ${at}: ${found} is not ${value}`,
          );
        }
      }
    }
  });
}

test("the header says what the picture is, and not how its numbers are written", async () => {
  const { parts } = await fits.open({ path: "field.fits" });
  const cards = new Map(parts[0]?.cards.map(({ name, value }) => [name, value]));
  assert.equal(cards.get("OBJECT"), "M 31 field");
  assert.equal(cards.get("TELESCOP"), "It's a test");
  assert.equal(cards.get("EXPTIME"), "30.5");
  assert.equal(cards.get("LONG"), "a long text ".repeat(12).trimEnd());
  assert.equal(cards.get("ESO DET NAME"), "chip 3");
  assert.ok(!cards.has("BITPIX") && !cards.has("NAXIS1"));
  // Where it is in the sky is said once.
  assert.ok(!cards.has("CRVAL1") && !cards.has("CTYPE1"));
  assert.equal(parts[0]?.sky?.frame, "equatorial");
  assert.equal(sky.length, 4);
});

test("a box of a picture is the same numbers, and a large one is made smaller by their mean", async () => {
  for (const path of ["field.fits", "rice.fits.fz"]) {
    const { parts } = await fits.open({ path });
    const part = path === "field.fits" ? 0 : parts.findIndex(({ name }) => name === "TILES");
    const whole = await fits.picture({ path, part, most: 2048 });
    const all = floats(whole.values);
    const box = { x: 7, y: 11, width: 30, height: 20 };
    const some = await fits.picture({ path, part, most: 2048, box });
    assert.equal(some.range, undefined);
    floats(some.values).forEach((value, n) => {
      const at = (box.y + Math.floor(n / 30)) * whole.width + box.x + (n % 30);
      assert.equal(value, all[at]);
    });
    const less = await fits.picture({ path, part, most: 10, box });
    assert.deepEqual([less.width, less.height, less.step], [10, 7, 3]);
    let sum = 0;
    for (let y = 0; y < 3; y++)
      for (let x = 0; x < 3; x++) sum += all[(box.y + y) * whole.width + box.x + x] as number;
    assert.ok(near(floats(less.values)[0] as number, sum / 9));
  }
});

test("what cannot be read is refused in words, and nothing of it is guessed", async () => {
  const root = mkdtempSync(join(tmpdir(), "kq-fits-"));
  try {
    const service = createFitsService({ projectDir: root });
    const whole = readFileSync(join(FIXTURES, "field.fits"));
    const put = (name: string, bytes: Buffer) => writeFileSync(join(root, name), bytes);
    put("cut.fits", whole.subarray(0, 2880 * 3 + 100));
    put("other.fits", Buffer.alloc(5760, 65));
    put(
      "wrong.fits",
      Buffer.from(
        whole
          .toString("latin1")
          .replace("BITPIX  =                  -32", "BITPIX  =                  -31"),
        "latin1",
      ),
    );
    put(
      "vast.fits",
      Buffer.from(
        whole.toString("latin1").replace(/NAXIS1 {2}= {19}\d\d/, "NAXIS1  =     9999999999999999"),
        "latin1",
      ),
    );
    await assert.rejects(service.picture({ path: "cut.fits", part: 0, most: 64 }), /ends before/);
    for (const path of ["other.fits", "wrong.fits", "vast.fits"])
      await assert.rejects(service.open({ path }), /not what its name says/, path);
    await assert.rejects(service.open({ path: "../x.fits" }));
    await assert.rejects(service.open({ path: "none.fits" }), /not found/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a whole number of a picture is read to its last figure, and a file that is packed is read as the plain one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kq-fits-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const mine = createFitsService({ projectDir: dir });
  const card = (text: string) => text.padEnd(80);
  const header = [
    "SIMPLE  =                    T",
    "BITPIX  =                   32",
    "NAXIS   =                    2",
    "NAXIS1  =                    2",
    "NAXIS2  =                    2",
    "CTYPE1  = 'RA---SIN'",
    "CTYPE2  = 'DEC--SIN'",
    "END",
  ];
  const numbers = Buffer.alloc(2880);
  [12345678, -7, 16777217, 0].forEach((value, n) => {
    numbers.writeInt32BE(value, n * 4);
  });
  const whole = Buffer.concat([
    Buffer.from(header.map(card).join("").padEnd(2880), "latin1"),
    numbers,
  ]);
  writeFileSync(join(dir, "whole.fits"), whole);
  writeFileSync(join(dir, "whole.fits.gz"), gzipSync(whole));
  for (const path of ["whole.fits", "whole.fits.gz", "whole.fits.gz"]) {
    const { values, exact } = await mine.picture({ path, part: 0, most: 100 });
    assert.deepEqual([...floats(values, exact)], [12345678, -7, 16777217, 0], path);
  }
  // Its place in the sky is written in a way that is not read, and that is said.
  const [part] = (await mine.open({ path: "whole.fits" })).parts;
  assert.deepEqual([part?.sky, part?.skyNotRead], [undefined, true]);
  // One that is written again is read again.
  whole.writeInt32BE(5, 2880);
  writeFileSync(join(dir, "whole.fits.gz"), gzipSync(whole));
  const again = await mine.picture({ path: "whole.fits.gz", part: 0, most: 100 });
  assert.equal(floats(again.values, again.exact)[0], 5);
});
