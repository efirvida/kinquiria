import assert from "node:assert/strict";
import { test } from "node:test";
import { type CrateReading, isCrateFile, parseCrate } from "./crate-file.js";

const SHA = "a".repeat(64);
const crate = (root: object, ...rest: object[]) =>
  JSON.stringify({
    "@context": "https://w3id.org/ro/crate/1.1/context",
    "@graph": [
      { "@id": "ro-crate-metadata.json", "@type": "CreativeWork", about: { "@id": "./" } },
      { "@id": "./", "@type": "Dataset", ...root },
      ...rest,
    ],
  });
const read = (text: string): CrateReading => {
  const found = parseCrate(text);
  assert.ok(!("problem" in found), "problem" in found ? found.problem : "");
  return found;
};

test("only the file with the name of the standard is a package", () => {
  for (const path of [
    "ro-crate-metadata.json",
    "other/ro-crate-metadata.json",
    "ro-crate-metadata.jsonld",
  ])
    assert.equal(isCrateFile(path), true, path);
  for (const path of ["my-ro-crate-metadata.json", "ro-crate-metadata.json.txt", "package.json"])
    assert.equal(isCrateFile(path), false, path);
});

test("what it is, whose, and what came from what", () => {
  const found = read(
    crate(
      {
        name: "Fatigue of joints",
        description: "Lives of 48 coupons.",
        datePublished: "2026-12-14",
        license: { "@id": "https://creativecommons.org/licenses/by/4.0/" },
        author: [{ "@id": "#ana" }, { "@id": "https://orcid.org/0000-0002-1825-0097" }],
        hasPart: [{ "@id": "data/my%20coupons.csv" }, { "@id": "fit.py" }, { "@id": "sn.svg" }],
      },
      {
        "@id": "https://creativecommons.org/licenses/by/4.0/",
        "@type": "CreativeWork",
        name: "CC BY 4.0",
      },
      { "@id": "#ana", "@type": "Person", givenName: "Ana", familyName: "Ruiz" },
      {
        "@id": "data/my%20coupons.csv",
        "@type": "File",
        sha256: SHA.toUpperCase(),
        contentSize: "2900",
      },
      { "@id": "fit.py", "@type": ["File", "SoftwareSourceCode"], description: "The fit" },
      { "@id": "sn.svg", "@type": "File" },
      { "@id": "#numpy", "@type": "SoftwareApplication", name: "numpy", softwareVersion: "2.4.1" },
      {
        "@id": "#run",
        "@type": "CreateAction",
        instrument: { "@id": "fit.py" },
        object: { "@id": "data/my%20coupons.csv" },
        result: [{ "@id": "sn.svg" }],
        agent: { "@id": "#ana" },
        endTime: "2026-12-13T09:12:00+00:00",
      },
    ),
  );
  assert.equal(found.title, "Fatigue of joints");
  assert.deepEqual(found.people, ["Ana Ruiz", "https://orcid.org/0000-0002-1825-0097"]);
  assert.deepEqual(found.licence, {
    name: "CC BY 4.0",
    address: "https://creativecommons.org/licenses/by/4.0/",
  });
  assert.deepEqual(found.files[0], {
    name: "data/my coupons.csv",
    path: "data/my coupons.csv",
    bytes: 2900,
    sha256: SHA,
  });
  assert.deepEqual(found.steps, [
    {
      results: [{ name: "sn.svg", path: "sn.svg" }],
      programs: [{ name: "fit.py", path: "fit.py" }],
      from: [{ name: "data/my coupons.csv", path: "data/my coupons.csv" }],
      at: "2026-12-13T09:12:00+00:00",
    },
  ]);
  assert.deepEqual(found.programs, [{ name: "numpy", version: "2.4.1" }]);
});

test("a path that leaves the package is marked and never given", () => {
  const ids = [
    "../../secret",
    "/etc/passwd",
    "file:///etc/passwd",
    "a/%2e%2e/%2e%2e/b",
    "C:/x",
    "a\\..\\b",
  ];
  const { files } = read(crate({ hasPart: ids.map((id) => ({ "@id": id })) }));
  assert.equal(files.length, ids.length);
  for (const file of files) {
    assert.equal(file.outside, true, file.name);
    assert.equal(file.path, undefined, file.name);
  }
});

test("what is on the web is an address, and a folder is a folder", () => {
  const { files } = read(
    crate(
      { hasPart: [{ "@id": "https://example.org/big.nc" }, { "@id": "./images/" }] },
      { "@id": "./images/", "@type": "Dataset", name: "Micrographs" },
    ),
  );
  assert.deepEqual(files, [
    { name: "big.nc", address: "https://example.org/big.nc" },
    { name: "Micrographs", path: "images", folder: true },
  ]);
});

test("a poor or strange package is read as far as it goes", () => {
  const found = read(
    crate(
      { license: "Ask the authors", author: "Ana Ruiz", hasPart: "x" },
      { "@type": 3 },
      { "@id": 4 },
    ),
  );
  assert.deepEqual(found, {
    title: "",
    people: ["Ana Ruiz"],
    licence: { name: "Ask the authors" },
    files: [],
    steps: [],
    programs: [],
  });
});

test("a workflow that says its authors, a result kept under its fingerprint, and a README as description", () => {
  const found = read(
    crate(
      {
        mainEntity: { "@id": "main.nf" },
        description: `<h1>A  <b>workflow</b></h1>\n${"word ".repeat(300)}`,
      },
      { "@id": "main.nf", "@type": "File", author: { "@id": "#ana" } },
      { "@id": "#ana", name: "Ana Ruiz" },
      { "@id": "b92146", "@type": "File", alternateName: "sorted/out.txt" },
      { "@id": "#run", "@type": "CreateAction", result: { "@id": "b92146" } },
    ),
  );
  assert.deepEqual(found.people, ["Ana Ruiz"]);
  assert.match(found.description ?? "", /^A workflow word .*word…$/);
  assert.ok((found.description ?? "").length <= 601);
  assert.equal(found.files[1]?.name, "sorted/out.txt");
  assert.deepEqual(found.steps[0]?.results, [{ name: "sorted/out.txt", path: "b92146" }]);
});

test("what is not a package says why", () => {
  assert.deepEqual(parseCrate("{"), { problem: "json" });
  for (const text of ["[]", "null", '{"@graph":3}', '{"@graph":[{"@id":"x"}]}'])
    assert.deepEqual(parseCrate(text), { problem: "package" });
});
