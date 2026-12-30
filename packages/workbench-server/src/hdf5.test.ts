import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { InvalidParams, MethodError } from "./errors.js";
import { createHdf5Service, HDF5_MAX_ATTRIBUTES, HDF5_MAX_ENTRIES } from "./hdf5.js";
import { validateResult } from "./protocol.js";

let outside: string;
let projectDir: string;
let service: ReturnType<typeof createHdf5Service>;

/** A small file with one of every kind of thing the viewer meets, written with the library that reads it. */
before(async () => {
  const h5 = await import("h5wasm/node");
  await h5.ready;
  outside = await mkdtemp(join(tmpdir(), "kq-hdf5-out-"));
  projectDir = await mkdtemp(join(tmpdir(), "kq-hdf5-"));
  await mkdir(join(projectDir, "data"));

  const secret = new h5.File(join(outside, "secret.h5"), "w");
  secret.create_dataset({ name: "x", data: new Float64Array([42]) });
  secret.close();

  const file = new h5.File(join(projectDir, "data", "strain-field.h5"), "w");
  const run = file.create_group("run");
  const strain = new Float64Array(1200 * 48);
  for (let row = 0; row < 1200; row++)
    for (let column = 0; column < 48; column++)
      strain[row * 48 + column] = Number((0.0012 + row * 0.00031 + column * 0.00007).toFixed(5));
  run.create_dataset({
    name: "strain",
    data: strain,
    shape: [1200, 48],
    chunks: [100, 48],
    compression: 4,
  });
  run.create_dataset({ name: "time", data: new Float32Array([0.1, 0.2, 0.3, 4.5]) });
  run.create_attribute("units", "strain");
  file.create_dataset({
    name: "cube",
    data: Int16Array.from({ length: 24 }, (_, at) => at),
    shape: [2, 3, 4],
  });
  file.create_dataset({
    name: "four",
    data: Int32Array.from({ length: 2 * 3 * 4 * 5 }, (_, at) => at),
    shape: [2, 3, 4, 5],
  });
  file.create_dataset({ name: "one", data: 3.5 });
  file.create_dataset({ name: "names", data: ["a", "béta", "c"] });
  file.create_dataset({ name: "fixed", data: ["ab", "cd"], dtype: "S4" });
  file.create_dataset({ name: "big", data: new BigInt64Array([1n, 9007199254740993n]) });
  file.create_dataset({ name: "none", data: new Float64Array(0), shape: [0, 3] });
  file.create_dataset({
    name: "records",
    data: new Map<string, unknown>([
      ["id", new Int32Array([1, 2, 3])],
      ["x", new Float64Array([0.1, 0.2, 0.3])],
    ]),
  });
  file.create_dataset({ name: "refs", data: run.create_reference() });
  const told = file.create_dataset({ name: "told", data: new Float32Array([1, 2]) });
  told.create_attribute("units", "mm/mm");
  told.create_attribute("gauge length", 25);
  told.create_attribute("one of a list", new Float32Array([0.1]));
  told.create_attribute("limits", new Float32Array([0.1, 0.2]));
  told.create_attribute("count", new BigInt64Array([9007199254740993n]));
  told.create_attribute("names", ["a", "béta"]);
  told.create_attribute("fixed", "ab", null, "S4");
  told.create_attribute("long", "x".repeat(5000));
  told.create_attribute("many", new Float64Array(4000));
  told.create_attribute("too many", new Float64Array(7900), [7900]);
  told.create_attribute("of", run.create_reference());
  const crowded = file.create_dataset({ name: "crowded", data: new Float32Array([1]) });
  for (let at = 0; at < HDF5_MAX_ATTRIBUTES + 3; at++) crowded.create_attribute(`a${at}`, at);
  file.create_attribute("made by", "a test");
  file.create_soft_link("/run/strain", "by-name");
  file.create_external_link(join(outside, "secret.h5"), "/x", "elsewhere");
  file.close();

  // 384 GB of numbers as the file says it, of which the first chunk alone is written.
  const vast = new h5.File(join(projectDir, "data", "vast.h5"), "w");
  vast
    .create_dataset({
      name: "field",
      data: Float64Array.from({ length: 4 * 48 }, (_, at) => at),
      shape: [4, 48],
      maxshape: [null, 48],
      chunks: [4, 48],
    })
    .resize([1_000_000_000, 48]);
  vast.close();

  const many = new h5.File(join(projectDir, "data", "many.h5"), "w");
  for (let at = 0; at <= HDF5_MAX_ENTRIES; at++) many.create_group(`g${at}`);
  many.close();

  // What the library here cannot write, written once with h5py 3.16 (the lines are in the test that reads it).
  await copyFile(
    fileURLToPath(new URL("../src/fixtures/hdf5-kinds.h5", import.meta.url)),
    join(projectDir, "data", "kinds.h5"),
  );
  await writeFile(join(projectDir, "data", "not.h5"), "time,strain\n0,1\n");
  await symlink(join(outside, "secret.h5"), join(projectDir, "data", "link.h5"));
  service = createHdf5Service({ projectDir });
});

after(async () => {
  await rm(projectDir, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

const path = "data/strain-field.h5";
const refused = (code: string, message?: RegExp) => (error: unknown) => {
  assert.ok(error instanceof MethodError, String(error));
  assert.equal(error.code, code);
  if (message !== undefined) assert.match(error.message, message);
  return true;
};

test("the tree names every group and table, a group before what it holds, with shape, type and attributes", async () => {
  const result = await service.tree({ path });
  assert.deepEqual(validateResult("hdf5.tree", result), []);
  assert.equal(result.truncated, false);
  const byPath = new Map(result.entries.map((entry) => [entry.path, entry]));
  assert.deepEqual(byPath.get("run"), { path: "run", kind: "group", attributes: 1 });
  assert.deepEqual(byPath.get("run/strain"), {
    path: "run/strain",
    kind: "dataset",
    shape: [1200, 48],
    type: "float64",
    attributes: 0,
  });
  assert.equal(byPath.get("run/time")?.type, "float32");
  assert.deepEqual(byPath.get("cube")?.shape, [2, 3, 4]);
  assert.equal(byPath.get("cube")?.type, "int16");
  assert.deepEqual(byPath.get("one")?.shape, []);
  assert.equal(byPath.get("names")?.type, "text");
  assert.equal(byPath.get("big")?.type, "int64");
  assert.equal(byPath.get("records")?.type, "compound");
  assert.equal(byPath.get("refs")?.type, "reference");
  const paths = result.entries.map((entry) => entry.path);
  assert.ok(paths.indexOf("run") < paths.indexOf("run/strain"));
});

test("a link by name and a link to another file are named and not followed", async () => {
  const { entries } = await service.tree({ path });
  assert.deepEqual(
    entries.filter((entry) => entry.kind === "link"),
    [
      { path: "by-name", kind: "link" },
      { path: "elsewhere", kind: "link" },
    ],
  );
  for (const dataset of ["by-name", "elsewhere", "elsewhere/x"])
    await assert.rejects(
      service.window({ path, dataset }),
      refused("rejected", /is a link to another place/),
      dataset,
    );
});

test("a file of more groups than are named says so", async () => {
  const result = await service.tree({ path: "data/many.h5" });
  assert.equal(result.entries.length, HDF5_MAX_ENTRIES);
  assert.equal(result.truncated, true);
});

test("the window of a table is its first 100 rows and 20 columns, or what is asked", async () => {
  const whole = await service.window({ path, dataset: "run/strain" });
  assert.deepEqual(validateResult("hdf5.window", whole), []);
  assert.deepEqual(whole.shape, [1200, 48]);
  assert.equal(whole.values, "number");
  assert.equal(whole.type, "float64");
  assert.equal(whole.rows.length, 100);
  assert.deepEqual(
    whole.columns,
    Array.from({ length: 20 }, (_, at) => String(at + 1)),
  );
  assert.deepEqual(whole.at, []);
  assert.deepEqual([whole.fromRow, whole.fromColumn], [0, 0]);
  assert.deepEqual([whole.totalRows, whole.totalColumns], [1200, 48]);

  const small = await service.window({ path, dataset: "/run/strain", rows: 8, columns: 4 });
  assert.deepEqual(small.columns, ["1", "2", "3", "4"]);
  assert.deepEqual(small.rows[0], ["0.0012", "0.00127", "0.00134", "0.00141"]);
  assert.deepEqual(small.rows[7], ["0.00337", "0.00344", "0.00351", "0.00358"]);
  assert.equal(small.rows.length, 8);
});

const strainAt = (row: number, column: number) =>
  String(Number((0.0012 + row * 0.00031 + column * 0.00007).toFixed(5)));

test("a page begins where it is asked, and the last one holds what is left", async () => {
  const asked = { path, dataset: "run/strain", rows: 100, columns: 12 };
  // Rows 151 to 250 are of two chunks of the file.
  const middle = await service.window({ ...asked, fromRow: 150, fromColumn: 12 });
  assert.deepEqual([middle.fromRow, middle.fromColumn], [150, 12]);
  assert.deepEqual([middle.columns[0], middle.columns[11]], ["13", "24"]);
  assert.equal(middle.rows[0]?.[0], strainAt(150, 12));
  assert.equal(middle.rows[99]?.[11], strainAt(249, 23));

  const last = await service.window({ ...asked, fromRow: 1150, fromColumn: 40 });
  assert.equal(last.rows.length, 50);
  assert.deepEqual(last.columns, ["41", "42", "43", "44", "45", "46", "47", "48"]);
  assert.equal(last.rows[49]?.[7], strainAt(1199, 47));
});

test("a page asked past the end is the last one, and says where it begins", async () => {
  const past = await service.window({
    path,
    dataset: "run/strain",
    rows: 100,
    columns: 12,
    fromRow: 1200,
    fromColumn: 1e21,
  });
  assert.deepEqual(validateResult("hdf5.window", past), []);
  assert.deepEqual([past.fromRow, past.fromColumn], [1100, 36]);
  assert.equal(past.rows.length, 100);
  assert.equal(past.rows[99]?.[11], strainAt(1199, 47));
  const short = await service.window({ path, dataset: "run/time", fromRow: 9 });
  assert.equal(short.fromRow, 0);
  assert.equal(short.rows.length, 4);
});

test("only the page is read: one far inside a table larger than any memory is answered", async () => {
  const vast = { path: "data/vast.h5", dataset: "field", rows: 2, columns: 3 };
  assert.deepEqual((await service.window({ ...vast, fromRow: 1 })).rows, [
    ["48", "49", "50"],
    ["96", "97", "98"],
  ]);
  const far = await service.window({ ...vast, fromRow: 999_999_999 });
  assert.equal(far.totalRows, 1_000_000_000);
  // Never written: the file says what those places hold.
  assert.deepEqual(far.rows, [["0", "0", "0"]]);
});

test("a list is one column, one value is one row, and a float32 is not given the tail of a float64", async () => {
  const time = await service.window({ path, dataset: "run/time" });
  assert.deepEqual(time.shape, [4]);
  assert.deepEqual(time.columns, ["1"]);
  assert.deepEqual([time.totalRows, time.totalColumns], [4, 1]);
  assert.deepEqual(time.rows, [["0.1"], ["0.2"], ["0.3"], ["4.5"]]);
  assert.deepEqual((await service.window({ path, dataset: "run/time", fromRow: 2 })).rows, [
    ["0.3"],
    ["4.5"],
  ]);
  const one = await service.window({ path, dataset: "one" });
  assert.deepEqual(one.shape, []);
  assert.deepEqual([one.totalRows, one.totalColumns], [1, 1]);
  assert.deepEqual(one.rows, [["3.5"]]);
});

test("the last two axes are the table, and the others are held at the place that is asked", async () => {
  const cube = await service.window({ path, dataset: "cube" });
  assert.deepEqual(cube.shape, [2, 3, 4]);
  assert.deepEqual(cube.at, [0]);
  assert.deepEqual([cube.totalRows, cube.totalColumns], [3, 4]);
  assert.deepEqual(cube.rows, [
    ["0", "1", "2", "3"],
    ["4", "5", "6", "7"],
    ["8", "9", "10", "11"],
  ]);
  const second = await service.window({
    path,
    dataset: "cube",
    at: [1],
    fromRow: 1,
    fromColumn: 2,
  });
  assert.deepEqual(second.rows, [
    ["18", "19"],
    ["22", "23"],
  ]);
  // Past the end of the axis: its last place.
  assert.deepEqual((await service.window({ path, dataset: "cube", at: [7] })).at, [1]);

  const four = await service.window({ path, dataset: "four", at: [1, 2], rows: 1 });
  assert.deepEqual(four.at, [1, 2]);
  assert.deepEqual([four.totalRows, four.totalColumns], [4, 5]);
  assert.deepEqual(four.rows, [["100", "101", "102", "103", "104"]]);
});

test("texts, whole numbers past 2^53, records and a table with no rows", async () => {
  const names = await service.window({ path, dataset: "names" });
  assert.equal(names.values, "text");
  assert.deepEqual(names.rows, [["a"], ["béta"], ["c"]]);
  assert.deepEqual((await service.window({ path, dataset: "fixed" })).rows, [["ab"], ["cd"]]);
  assert.deepEqual((await service.window({ path, dataset: "big" })).rows, [
    ["1"],
    ["9007199254740993"],
  ]);
  const records = await service.window({ path, dataset: "records", rows: 2 });
  assert.equal(records.values, "compound");
  assert.deepEqual(records.columns, ["id", "x"]);
  assert.deepEqual(records.rows, [
    ["1", "0.1"],
    ["2", "0.2"],
  ]);
  const field = await service.window({ path, dataset: "records", fromRow: 2, fromColumn: 1 });
  assert.deepEqual([field.totalRows, field.totalColumns], [3, 2]);
  assert.deepEqual(field.columns, ["x"]);
  assert.deepEqual(field.rows, [["0.3"]]);
  assert.deepEqual((await service.window({ path, dataset: "names", fromRow: 1 })).rows, [
    ["béta"],
    ["c"],
  ]);
  const none = await service.window({ path, dataset: "none" });
  assert.deepEqual([none.totalRows, none.fromRow], [0, 0]);
  assert.deepEqual(none.shape, [0, 3]);
  assert.deepEqual(none.rows, []);
  assert.deepEqual(validateResult("hdf5.window", none), []);
});

test("the attributes of a table are told as text, in the file's own order", async () => {
  const result = await service.attributes({ path, of: "told" });
  assert.deepEqual(validateResult("hdf5.attributes", result), []);
  assert.equal(result.more, 0);
  const of = new Map(result.attributes.map((attribute) => [attribute.name, attribute]));
  assert.equal(of.get("units")?.value, "mm/mm");
  assert.equal(of.get("gauge length")?.value, "25");
  assert.equal(of.get("one of a list")?.value, "0.1");
  assert.equal(of.get("limits")?.value, "[0.1, 0.2]");
  assert.equal(of.get("count")?.value, "9007199254740993");
  assert.equal(of.get("names")?.value, "[a, béta]");
  assert.equal(of.get("fixed")?.value, "ab");
  assert.equal(of.get("long")?.value, `${"x".repeat(200)}…`);
  assert.match(of.get("many")?.value ?? "", /^\[0, 0, .*…$/);
  assert.deepEqual((await service.attributes({ path, of: "run/time" })).attributes, []);
});

test("an attribute that is not shown is named with the reason, and no more than a hundred are told", async () => {
  const { attributes } = await service.attributes({ path, of: "told" });
  assert.deepEqual(
    attributes.find(({ name }) => name === "of"),
    { name: "of", notShown: "kind", type: "reference" },
  );
  assert.deepEqual(
    attributes.find(({ name }) => name === "too many"),
    { name: "too many", notShown: "large" },
  );
  const crowded = await service.attributes({ path, of: "crowded" });
  assert.equal(crowded.attributes.length, HDF5_MAX_ATTRIBUTES);
  assert.equal(crowded.more, 3);
});

test("the attributes of a group and those of the file itself are told too", async () => {
  const names = async (of?: string) =>
    (await service.attributes({ path, ...(of === undefined ? {} : { of }) })).attributes.map(
      ({ name }) => name,
    );
  assert.equal((await names("run")).length, 1);
  assert.equal((await service.tree({ path })).attributes, (await names()).length);
  assert.deepEqual(await names(), ["made by"]);
});

test("the attributes of a link or of nothing are refused", async () => {
  await assert.rejects(
    service.attributes({ path, of: "elsewhere" }),
    refused("rejected", /is a link to another place/),
  );
  await assert.rejects(service.attributes({ path, of: "absent" }), refused("not_found"));
});

test("a kind of values that is not numbers, text or records is refused with the reason", async () => {
  await assert.rejects(
    service.window({ path, dataset: "refs" }),
    refused(
      "rejected",
      /^refs holds values of a kind that cannot be shown as a table \(reference\)\.$/,
    ),
  );
});

test("what is not a table, is not there, or asks for too much is refused", async () => {
  await assert.rejects(
    service.window({ path, dataset: "run" }),
    refused("rejected", /not a table/),
  );
  await assert.rejects(service.window({ path, dataset: "run/nothing" }), refused("not_found"));
  await assert.rejects(service.window({ path, dataset: "run/../cube" }), refused("not_found"));
  await assert.rejects(
    service.window({ path, dataset: "cube", rows: 1000, columns: 1000 }),
    InvalidParams,
  );
  await assert.rejects(service.window({ path, dataset: "cube", rows: 0 }), InvalidParams);
  for (const place of [
    { fromRow: -1 },
    { fromColumn: -1 },
    { at: [-1] },
    { at: [] },
    { at: [0, 0] },
  ])
    await assert.rejects(
      service.window({ path, dataset: "cube", ...place }),
      InvalidParams,
      JSON.stringify(place),
    );
});

test("only an HDF5 file of the project is opened", async () => {
  await assert.rejects(
    service.tree({ path: "data/not.h5" }),
    refused("rejected", /not written as HDF5/),
  );
  await assert.rejects(service.tree({ path: "data/absent.h5" }), refused("not_found"));
  await assert.rejects(service.tree({ path: "data" }), refused("rejected"));
  await assert.rejects(service.tree({ path: join(outside, "secret.h5") }));
  await assert.rejects(service.tree({ path: "../secret.h5" }));
  await assert.rejects(service.tree({ path: "data/link.h5" }));
});

/**
 * `fixtures/hdf5-kinds.h5` was written with:
 *   f["flags"] = np.array([True, False, True])
 *   f["records"] = np.array([(b"ab", 1.5, (1, 2, 3)), (b"cd", 0.1, (4, 5, 6))],
 *                           dtype=[("name", "S8"), ("v", "<f4"), ("vec", "<i4", (3,))])
 *   f["half"] = np.array([0.1, 1.5], dtype="f2")
 *   f.create_dataset("packed", data=np.arange(20.0).reshape(10, 2), compression="lzf")
 *   f.create_dataset("kept-outside", shape=(4,), dtype="u1", external=[("/etc/hostname", 0, 4)])
 *   f.create_virtual_dataset("of-other-files", layout)   # one source, "other.h5"
 *   f["nothing"] = h5py.Empty("f")
 */
test("a file written by h5py: names for truth values, records with texts and lists, half floats", async () => {
  const kinds = "data/kinds.h5";
  assert.deepEqual((await service.window({ path: kinds, dataset: "flags" })).rows, [
    ["TRUE"],
    ["FALSE"],
    ["TRUE"],
  ]);
  const records = await service.window({ path: kinds, dataset: "records" });
  assert.deepEqual(records.columns, ["name", "v", "vec"]);
  assert.deepEqual(records.rows, [
    ["ab", "1.5", "[1, 2, 3]"],
    ["cd", "0.1", "[4, 5, 6]"],
  ]);
  // Node 22 has no half floats: there the values are refused, never shown as other numbers.
  const half = service.window({ path: kinds, dataset: "half" });
  if ("Float16Array" in globalThis) assert.deepEqual((await half).rows, [["0.1"], ["1.5"]]);
  else await assert.rejects(half, { code: "rejected" });
});

test("values kept in another file, or packed in a way the library does not know, are not shown as if they were read", async () => {
  const kinds = "data/kinds.h5";
  // The file names /etc/hostname as the place of these values: the library has no such file.
  await assert.rejects(
    service.window({ path: kinds, dataset: "kept-outside" }),
    refused("rejected", /could not be read/),
  );
  await assert.rejects(
    service.window({ path: kinds, dataset: "of-other-files" }),
    refused("rejected", /takes its values from other files/),
  );
  await assert.rejects(
    service.window({ path: kinds, dataset: "packed" }),
    refused("rejected", /could not be read/),
  );
  await assert.rejects(
    service.window({ path: kinds, dataset: "nothing" }),
    refused("rejected", /holds no values/),
  );
});
