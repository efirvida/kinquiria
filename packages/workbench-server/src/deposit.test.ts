import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { chmod, cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { crc32, inflateRawSync } from "node:zlib";
import { depositTools } from "@kinquiria/harness";
import { installFakeLean } from "../test-fixtures/install-fake-lean.mjs";
import { checkCrate } from "./crate-check.js";
import { isOrcid } from "./deposit-methods.js";
import { isLicensed, readSupport } from "./deposit-references.js";
import { availabilityOf, contributionsOf } from "./deposit-words.js";
import { runNotebookPath } from "./kernel.js";
import { crateMetadata } from "./ro-crate.js";
import { checkProofs, errorOf, markPassage, withHarness } from "./test-support.js";
import { fitsInZip } from "./zip-file.js";

type Entity = { "@id": string; "@type": string | string[]; [key: string]: unknown };
type Harness = Parameters<Parameters<typeof withHarness>[0]>[0];

/** What a program that knows nothing of us reads in a .zip: its list at the end, then each file. */
function unzip(bytes: Buffer): Map<string, Buffer> {
  const end = bytes.lastIndexOf(Buffer.from("PK\x05\x06"));
  const files = new Map<string, Buffer>();
  let at = bytes.readUInt32LE(end + 16);
  for (let n = bytes.readUInt16LE(end + 10); n > 0; n--) {
    const [crc, packed, size] = [16, 20, 24].map((o) => bytes.readUInt32LE(at + o)) as [
      number,
      number,
      number,
    ];
    const name = bytes.toString("utf8", at + 46, at + 46 + bytes.readUInt16LE(at + 28));
    const local = bytes.readUInt32LE(at + 42);
    const from = local + 30 + bytes.readUInt16LE(local + 26);
    const content = inflateRawSync(bytes.subarray(from, from + packed));
    assert.equal(content.length, size);
    assert.equal(crc32(content), crc);
    files.set(name, content);
    at += 46 + bytes.readUInt16LE(at + 28);
  }
  return files;
}

const put = async ({ fixture }: Harness, files: Record<string, string>) => {
  const { projectDir } = fixture;
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(projectDir, path)), { recursive: true });
    await writeFile(join(projectDir, path), text);
  }
};
const PAPER = "thesis:S-0001";
const NOTEBOOK = JSON.stringify({
  cells: [
    { cell_type: "code", execution_count: null, metadata: {}, outputs: [], source: "print(6 * 7)" },
  ],
  metadata: {},
  nbformat: 4,
  nbformat_minor: 5,
});
const FOUND = "Fixture full text number 1 about wave propagation";
const TABLE = "term,estimate\nb,-0.088\n";
/** A project with an analysis, a result it made, and files of every kind. */
const seed = (harness: Harness) =>
  put(harness, {
    "data/coupons ñ.csv": "id,cycles\nA,523400\n",
    "data/people.csv": "name,mail\nAna,ana@example.org\n",
    "fit.py": "# /home/somebody/work\nprint(1)\n",
    "keys.py": 'api_key = "0123456789abcdef"\n',
    "paper/main.tex":
      "\\documentclass{article}\\begin{document}\nHello.\n\\bibliographystyle{plain}\n\\bibliography{x}\n\\end{document}\n",
    "notes.docx": "x",
    "photo.gif": "x",
    ".kinquiria/kept-outputs/files/table.csv": TABLE,
    ".kinquiria/kept-outputs/table.csv.artifact.json": JSON.stringify({
      schemaVersion: 1,
      name: "Coefficients",
      file: "table.csv",
      kind: "table",
      mime: "text/csv",
      bytes: TABLE.length,
      hash: `sha256:${createHash("sha256").update(TABLE).digest("hex")}`,
      createdAt: "2026-12-14T10:00:00.000Z",
      source: { script: "fit.py", run: 1, output: 0 },
    }),
  });
const made = async ({ call }: Harness) => {
  await call("deposit.make", {});
  for (;;) {
    const read = await call("deposit.read", {});
    if (read.making === undefined) return read;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

test("what goes in is by what each file is, and what could do harm waits for the person", async () => {
  await withHarness(async (harness) => {
    const { call } = harness;
    // The project has a library in a folder of its own: nothing of it goes in.
    const paths = (await call("deposit.read", {})).parts.flatMap(({ id, files }) =>
      id === "references" ? [] : files.map(({ path }) => path),
    );
    assert.ok(paths.includes("data/coupons.csv"));
    assert.equal(
      paths.some((path) => path.startsWith("libs/")),
      false,
    );
    for (const path of paths) await rm(join(harness.fixture.projectDir, path));
    await seed(harness);
    const { parts, lacks } = await call("deposit.read", {});
    assert.deepEqual(
      parts
        .filter(({ id }) => id !== "references")
        .map(({ id, goes, files }) => [id, goes, files.map((one) => [one.path, one.goes])]),
      [
        [
          "data",
          true,
          [
            ["data/coupons ñ.csv", true],
            ["data/people.csv", false],
          ],
        ],
        [
          "code",
          true,
          [
            ["fit.py", true],
            ["keys.py", false],
          ],
        ],
        ["results", true, [[".kinquiria/kept-outputs/files/table.csv", true]]],
        [
          "manuscript",
          false,
          [
            ["notes.docx", true],
            ["paper/main.tex", true],
          ],
        ],
        ["other", false, [["photo.gif", true]]],
      ],
    );
    assert.deepEqual(
      lacks.filter(({ what }) => what === "says"),
      [{ what: "says", path: "fit.py", says: "folder" }],
    );
    // The person puts it in, and is told of it.
    await call("deposit.save", { file: { path: "data/people.csv", goes: true } });
    await call("deposit.save", { part: { id: "code", goes: false } });
    const after = await call("deposit.read", {});
    assert.deepEqual(
      after.lacks.filter(({ what }) => what === "says"),
      [{ what: "says", path: "data/people.csv", says: "mail" }],
    );
    assert.equal(
      after.lacks.some(({ what }) => what === "codeLicence"),
      false,
    );
  });
});

test("the package is read back whole, by its folder and by its .zip", async () => {
  await withHarness(async (harness) => {
    const { call, raw } = harness;
    const { projectDir } = harness.fixture;
    await seed(harness);
    await chmod(join(projectDir, "data/coupons ñ.csv"), 0o444);
    await call("deposit.save", {
      title: "Joints: a study",
      description: "Tests of joints.",
      dataLicence: "CC-BY-4.0",
      codeLicence: "MIT",
      people: [
        { name: " Ana Marín ", orcid: "0000-0002-1825-0097", roles: ["software", "data-curation"] },
        { name: "Li Wei", orcid: "", roles: [] },
      ],
    });
    assert.equal(
      errorOf(
        await raw("deposit.save", {
          people: [{ name: "X", orcid: "0000-0002-1825-0098", roles: [] }],
        }),
      ).code,
      "rejected",
    );
    const first = await made(harness);
    assert.equal(first.failed, undefined);
    assert.equal(first.made?.folder, ".kinquiria/deposit/joints-a-study");
    assert.equal(first.made?.changed, undefined);
    const folder = join(projectDir, first.made?.folder ?? "");
    const zip = unzip(readFileSync(join(projectDir, first.made?.zip ?? "")));
    assert.deepEqual([...zip.keys()].map((path) => path.replace("joints-a-study/", "")).sort(), [
      "README.md",
      "analysis/coupons.ipynb",
      "data/coupons ñ.csv",
      "data/coupons.csv",
      "fit.py",
      "references/references.bib",
      "results/table.csv",
      "ro-crate-metadata.json",
    ]);
    for (const [path, bytes] of zip)
      assert.deepEqual(readFileSync(join(dirname(folder), path)), bytes);

    // Somebody else opens it (ADR-0106): copied into a project, every file is as it was.
    const theirs = await mkdtemp(join(tmpdir(), "wb-theirs-"));
    try {
      await cp(folder, join(theirs, "package"), { recursive: true });
      const checked = await checkCrate(theirs, "package/ro-crate-metadata.json");
      assert.ok(checked.files.length > 3);
      assert.deepEqual(
        checked.files.filter(({ state }) => state !== "same"),
        [],
      );
    } finally {
      await rm(theirs, { recursive: true, force: true });
    }
    const { "@graph": graph } = JSON.parse(
      readFileSync(join(folder, "ro-crate-metadata.json"), "utf8"),
    ) as { "@graph": Entity[] };
    const by = new Map(graph.map((one) => [one["@id"], one]));
    assert.equal(by.size, graph.length, "each thing is said once");
    // Everything something points at is there.
    const pointed = (value: unknown): string[] =>
      Array.isArray(value)
        ? value.flatMap(pointed)
        : typeof value === "object" && value !== null && "@id" in value
          ? [value["@id"] as string]
          : [];
    for (const one of graph)
      for (const [key, value] of Object.entries(one))
        for (const id of pointed(value))
          assert.ok(by.has(id) || id === "https://w3id.org/ro/crate/1.1", `${key} → ${id}`);
    const run = graph.find((one) => one["@type"] === "CreateAction");
    assert.deepEqual(run?.instrument, { "@id": "fit.py" });
    assert.deepEqual(run?.result, { "@id": "results/table.csv" });
    assert.equal(run?.endTime, "2026-12-14T10:00:00+00:00");
    const file = by.get("data/coupons%20%C3%B1.csv");
    assert.equal(file?.sha256, createHash("sha256").update("id,cycles\nA,523400\n").digest("hex"));
    const readme = readFileSync(join(folder, "README.md"), "utf8");
    assert.match(
      readme,
      /Ana Marín \(https:\/\/orcid.org\/0000-0002-1825-0097\): Software, Data curation/,
    );
    assert.match(readme, /`results\/table.csv`, Coefficients: `fit.py`/);

    // Where it is does not change what was made; a file does. The one made again takes its place.
    await call("deposit.save", { place: "https://doi.org/10.5281/zenodo.1" });
    assert.equal((await call("deposit.read", {})).made?.changed, undefined);
    await put(harness, { "fit.py": "print(22)\n" });
    assert.equal((await call("deposit.read", {})).made?.changed, true);
    await call("columns.save", {
      path: "data/coupons ñ.csv",
      columns: [
        { name: "cycles", what: "Cycles to failure", unit: "" },
        { name: "gone", what: "Not in the table now", unit: "" },
      ],
    });
    await call("deposit.save", { title: "Other" });
    const second = await made(harness);
    const other = join(projectDir, second.made?.folder ?? "");
    assert.match(
      readFileSync(join(other, "README.md"), "utf8"),
      /`data\/coupons ñ.csv`\n\n- `id`: not described\n- `cycles`: Cycles to failure\n/,
    );
    const beside = JSON.parse(
      readFileSync(join(other, "data/coupons ñ.csv-metadata.json"), "utf8"),
    );
    assert.deepEqual(beside.tableSchema.columns, [
      { titles: "id" },
      { titles: "cycles", "dc:description": "Cycles to failure" },
    ]);
    assert.equal((await call("deposit.read", {})).made?.changed, undefined);
    await call("columns.save", {
      path: "data/coupons ñ.csv",
      columns: [{ name: "id", what: "The coupon", unit: "" }],
    });
    assert.equal((await call("deposit.read", {})).made?.changed, true);
    assert.equal(second.made?.folder, ".kinquiria/deposit/other");
    assert.equal(existsSync(folder), false);
    assert.equal(existsSync(`${folder}.zip`), false);
  });
});

test("it has the references that the work uses with the passages its claims rest on, and an article only when the person puts it in", () =>
  withHarness(async (harness) => {
    const { call } = harness;
    const { projectDir } = harness.fixture;
    await seed(harness);
    const referencesOf = async () =>
      (await call("deposit.read", {})).parts.find(({ id }) => id === "references");
    const before = await referencesOf();

    const { rows } = await call("library.sources", {});
    const other = rows.find(({ qualifiedRef }) => qualifiedRef !== PAPER);
    assert.ok(other);
    const { key } = await call("library.source.citation", { qualifiedRef: other.qualifiedRef });
    // A map that stays out does not say what is on it.
    const apart = rows.find(
      ({ qualifiedRef }) => qualifiedRef !== PAPER && qualifiedRef !== other.qualifiedRef,
    );
    assert.ok(apart);
    const { key: paper } = await call("library.source.citation", { qualifiedRef: PAPER });
    const passage = await markPassage(harness, FOUND);
    const { id } = await call("ledger.claim.save", {
      text: "Waves propagate.",
      evidence: [{ note: passage.id, relation: "supports" }],
    });
    const { id: draft } = await call("ledger.claim.save", { text: "Not said yet." });
    assert.ok(draft);
    assert.equal((await referencesOf())?.passages ?? 0, before?.passages ?? 0, "a draft stays");
    await call("ledger.claim.accept", { id });
    await put(harness, {
      "paper/main.tex": `\\documentclass{article}\\begin{document}\nSo \\cite{${key}}.\n\\end{document}\n`,
      "maps/private.canvas": JSON.stringify({
        nodes: [],
        text: `ref:${apart.qualifiedRef}`,
      }),
    });
    const part = await referencesOf();
    assert.equal(part?.goes, true);
    assert.equal(part?.passages, (before?.passages ?? 0) + 1);
    assert.ok((part?.references ?? 0) >= 2);
    await call("deposit.save", { part: { id: "other", goes: true } });
    assert.equal((await referencesOf())?.references, (part?.references ?? 0) + 1);
    // A reference that was joined with another goes as that one, though the map has the name it had.
    await call("library.merge", {
      qualifiedRef: PAPER,
      otherRef: apart.qualifiedRef,
      keep: [],
    });
    assert.equal((await referencesOf())?.references, part?.references);
    await call("deposit.save", { part: { id: "other", goes: false } });
    const article = part?.files.find(({ path }) => path === `references/articles/${paper}.pdf`);
    assert.deepEqual([article?.goes, article?.says], [false, ["theirs"]]);

    const filesOf = async () => {
      const { made: done, failed } = await made(harness);
      assert.equal(failed, undefined);
      const folder = join(projectDir, done?.folder ?? "");
      const read = (path: string) => readFileSync(join(folder, path), "utf8");
      return { folder, read };
    };
    const first = await filesOf();
    const bib = first.read("references/references.bib");
    assert.match(bib, new RegExp(`\\{${key},`));
    assert.match(bib, new RegExp(`\\{${paper},`));
    assert.doesNotMatch(bib, /abstract/);
    const claims = first.read("references/claims.md");
    assert.match(claims, /## Waves propagate\./);
    assert.ok(claims.includes(`> ${FOUND}`));
    assert.ok(claims.includes(`\`${paper}\`, page `));
    assert.doesNotMatch(claims, /Not said yet/);
    assert.match(first.read("README.md"), /`references\/references.bib`: the \d+ references/);
    assert.equal(existsSync(join(first.folder, "references/articles")), false);
    const { "@graph": graph } = JSON.parse(first.read("ro-crate-metadata.json")) as {
      "@graph": Entity[];
    };
    const cited = graph.find((one) => one["@id"] === "./")?.citation;
    assert.equal(Array.isArray(cited) && cited.length, part?.references);
    assert.equal(
      graph.filter((one) => one["@type"] === "ScholarlyArticle").length,
      part?.references,
    );
    assert.equal((await call("deposit.read", {})).made?.changed, undefined);

    // The person puts the article in, and is told whose it is.
    await call("deposit.save", { file: { path: article?.path ?? "", goes: true } });
    const { lacks, made: now } = await call("deposit.read", {});
    assert.equal(now?.changed, true);
    assert.ok(lacks.some((one) => one.path === article?.path && one.says === "theirs"));
    const second = await filesOf();
    assert.equal(second.read(article?.path ?? "").slice(0, 5), "%PDF-");
    assert.match(second.read("README.md"), /articles of others/);

    await call("deposit.save", { part: { id: "references", goes: false } });
    const third = await filesOf();
    assert.equal(existsSync(join(third.folder, "references")), false);
    assert.doesNotMatch(third.read("ro-crate-metadata.json"), /ScholarlyArticle/);

    // The references alone are a package too.
    for (const { id: each } of (await call("deposit.read", {})).parts)
      await call("deposit.save", { part: { id: each, goes: each === "references" } });
    await call("deposit.save", { file: { path: article?.path ?? "", goes: false } });
    assert.match((await filesOf()).read("references/references.bib"), new RegExp(`\\{${key},`));
  }));

test("of a claim of another project that shares the library, only what is about a reference of this work goes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "deposit-claims-"));
  try {
    await writeFile(join(dir, "a.canvas"), "ref:lab:S-0001 ");
    const claim = (text: string, ref: string, elsewhere: boolean) => ({
      text,
      elsewhere,
      evidence: [{ relation: "supports", ref }],
    });
    const { claims } = await readSupport(
      {
        projectDir: dir,
        scanner: { scan: async () => ({ files: { manuscript: [] } }) } as never,
        citable: () => ({ keys: {}, where: new Map() }) as never,
        references: () => (() => undefined) as never,
        claims: async () => [
          claim("Mine", "lab:S-0002", false),
          claim("Of another work", "lab:S-0003", true),
          claim("Of another work, about what this one names", "lab:S-0001", true),
        ],
        current: (ref) => ref,
      },
      ["a.canvas"],
    );
    assert.deepEqual(
      claims.map(({ text }) => text),
      ["Mine", "Of another work, about what this one names"],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a project that came from somebody else cannot name another folder as its package, to have it removed", async () => {
  await withHarness(async (harness) => {
    const { fixture, call } = harness;
    await seed(harness);
    await put(harness, { "mine/work.txt": "years" });
    for (const folder of [
      "",
      ".",
      "mine",
      ".kinquiria",
      ".kinquiria/deposit",
      ".kinquiria/deposit/../../mine",
    ]) {
      await put(harness, {
        ".kinquiria/deposit/deposit.json": JSON.stringify({
          format: 1,
          title: "Joints",
          parts: {},
          files: {},
          made: { at: "2026-12-14T10:00:00.000Z", folder, files: 1, bytes: 1, of: "" },
        }),
      });
      assert.equal((await call("deposit.read", {})).made, undefined, folder);
      assert.equal((await made(harness)).made?.folder, ".kinquiria/deposit/joints");
      assert.equal(
        readFileSync(join(fixture.projectDir, "mine/work.txt"), "utf8"),
        "years",
        folder,
      );
    }
  });
});

test("a kept result that names a file outside its folder is none, so nothing of the computer goes in", async () => {
  await withHarness(async (harness) => {
    await seed(harness);
    const record = ".kinquiria/kept-outputs/table.csv.artifact.json";
    const text = readFileSync(join(harness.fixture.projectDir, record), "utf8");
    await put(harness, {
      [record]: text.replace('"file":"table.csv"', '"file":"../../../fit.py"'),
    });
    const { parts } = await harness.call("deposit.read", {});
    assert.deepEqual(parts.find(({ id }) => id === "results")?.files ?? [], []);
  });
});

test("a statement says only what the person gave, and goes in the manuscript once", async () => {
  const said = {
    way: "open",
    place: "",
    reason: "",
    dataLicence: "CC-BY-4.0",
    codeLicence: "",
  } as const;
  assert.equal(availabilityOf(said, ["data", "code"], "en-GB"), "");
  assert.equal(
    availabilityOf({ ...said, place: "https://doi.org/10.1/x" }, ["data", "code"], "en-GB"),
    "The data and the code of this study are openly available at https://doi.org/10.1/x. The data are under the licence Creative Commons Attribution 4.0 International.",
  );
  assert.equal(
    availabilityOf({ ...said, way: "request", reason: "tienen nombres" }, ["data"], "es"),
    "Los datos de este estudio se pueden pedir a los autores. Tienen nombres.",
  );
  assert.equal(
    contributionsOf(
      [
        { name: "Ana", roles: ["software", "writing-original-draft"] },
        { name: "Li", roles: [] },
      ],
      "en",
    ),
    "Ana: Software, Writing – original draft.",
  );
  await withHarness(async (harness) => {
    const { call, raw } = harness;
    await seed(harness);
    const path = "paper/main.tex";
    const ask = { path, which: "availability" } as const;
    assert.equal(errorOf(await raw("deposit.statement.put", ask)).code, "rejected");
    await call("deposit.save", { place: "https://doi.org/10.1/x" });
    const { proposalId } = await call("deposit.statement.put", ask);
    const { proposals } = await call("manuscript.proposals", { path });
    const mine = proposals.find(({ id }) => id === proposalId);
    assert.match(JSON.stringify(mine), /section\*\{Data availability\}/);
    await put(harness, {
      [path]:
        "\\documentclass{article}\\begin{document}\n\\section*{Data availability}\nThere.\n\\bibliography{x}\n\\end{document}\n",
    });
    assert.equal(errorOf(await raw("deposit.statement.put", ask)).code, "rejected");
  });
});

test("an ORCID has its check digit, and a .zip its limits", () => {
  assert.equal(isOrcid("0000-0002-1825-0097"), true);
  assert.equal(isOrcid("0000-0002-1694-233X"), true);
  assert.equal(isOrcid("0000-0002-1825-0098"), false);
  assert.equal(isOrcid("https://orcid.org/0000-0002-1825-0097"), false);
  assert.equal(fitsInZip([{ path: "a", bytes: 10 }]), true);
  assert.equal(fitsInZip([{ path: "a", bytes: 5e9 }]), false);
});

test("a program that is not in the package is named, and what it read is not made up", () => {
  const { "@graph": graph } = crateMetadata({
    title: "T",
    description: "D",
    at: new Date("2026-12-27T10:00:00Z"),
    place: "",
    people: [],
    files: [{ path: "results/a.csv", bytes: 1, sha256: "0" }],
    runs: [
      {
        result: "results/a.csv",
        title: "A",
        program: "lost.ipynb",
        cell: 3,
        reads: [],
        at: "2026-12-26T10:00:00Z",
      },
    ],
  }) as { "@graph": Entity[] };
  const run = graph.find((one) => one["@type"] === "CreateAction");
  assert.equal(run?.object, undefined);
  assert.equal(run?.name, "A, by lost.ipynb, cell 3");
  assert.equal(
    graph.find((one) => one["@id"] === "#lost.ipynb")?.description,
    "It is not in this package.",
  );
});

test("the agent reads the package, and a long list is cut and counted", async () => {
  const files = Array.from({ length: 70 }, (_, n) => ({ path: `${n}.csv`, goes: true }));
  const [tool] = depositTools(async () => ({
    parts: [{ id: "data", goes: true, files }],
    lacks: [],
  }));
  const answer = JSON.stringify(await tool?.execute({} as never, {} as never));
  assert.match(answer, /\\?"more\\?":\s*10/);
});

test(
  "the package says what Lean accepts in the files that go in, and it is another when that changes",
  { skip: process.platform === "win32" ? "the stand-in Lean is a script" : false },
  () =>
    withHarness(async (harness) => {
      const { call, fixture } = harness;
      installFakeLean(join(dirname(fixture.registry), "tools", "lean"));
      await put(harness, {
        "decay.lean":
          "theorem base (n : Nat) : 0 ≤ n := by\n  exact div_pos\n\ntheorem open_one (n : Nat) : n < 9 := by\n  sorry\n",
      });
      const readme = async () => {
        const { made: package_ } = await made(harness);
        return readFileSync(join(fixture.projectDir, package_?.folder ?? "", "README.md"), "utf8");
      };
      assert.doesNotMatch(await readme(), /What is proved/, "nobody checked it");
      await checkProofs(harness, "decay.lean");
      assert.equal((await call("deposit.read", {})).made?.changed, true);
      const text = await readme();
      assert.match(text, /## What is proved\n\nLean 4\.37\.1, with the Mathlib/);
      assert.match(text, /- `base`, `decay\.lean`: `\(n : Nat\) : 0 ≤ n`/);
      assert.doesNotMatch(text, /open_one/);
    }),
);

test("the package says what to type to run it again, and brings what runs a notebook", async () => {
  await withHarness(async (harness) => {
    await put(harness, {
      "analysis/a fit.ipynb": NOTEBOOK,
      ".kinquiria/environment/pixi.toml":
        '[workspace]\nchannels = ["conda-forge"]\nname = "study"\n\n[dependencies]\npython = "3.12.*"\n',
      ".kinquiria/environment/pixi.lock":
        "version: 6\nenvironments:\n  default:\n    packages:\n      linux-64:\n      - conda: https://conda.anaconda.org/conda-forge/linux-64/python-3.12.1-0.conda\npackages:\n- conda: https://conda.anaconda.org/conda-forge/linux-64/python-3.12.1-0.conda\n",
    });
    const folder = join(harness.fixture.projectDir, (await made(harness)).made?.folder ?? "");
    const readme = readFileSync(join(folder, "README.md"), "utf8");
    const run = "pixi run --frozen --manifest-path environment/pixi.toml python";
    assert.ok(
      readme.includes(`\n${run} environment/run_notebook.py "analysis/a fit.ipynb"\n`),
      readme,
    );
    assert.match(readme, /```sh\npixi install --frozen --manifest-path environment\/pixi\.toml\n/);
    assert.deepEqual(
      readFileSync(join(folder, "environment", "run_notebook.py")),
      readFileSync(runNotebookPath()),
    );
  });
});

const python = process.env.KINQUIRIA_PYTHON ?? "python3";
const kernels = spawnSync(python, ["-c", "import ipykernel, jupyter_client"]).status === 0;
test("what runs a notebook leaves it as it was, and ends with an error when a cell does", {
  skip: kernels ? false : "this Python has no ipykernel",
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-again-"));
  try {
    const run = () =>
      spawnSync(python, [runNotebookPath(), "a.ipynb"], { cwd: dir, encoding: "utf8" });
    await writeFile(join(dir, "a.ipynb"), NOTEBOOK);
    assert.equal(run().status, 0);
    assert.equal(readFileSync(join(dir, "a.ipynb"), "utf8"), NOTEBOOK);
    assert.match(readFileSync(join(dir, "a.run.ipynb"), "utf8"), /"text": "42\\n"/);
    await writeFile(join(dir, "a.ipynb"), NOTEBOOK.replace("print(6 * 7)", "1 / 0"));
    const failed = run();
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /ZeroDivisionError/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("an article is licensed when it says so of itself, and not when it speaks of another work", () => {
  for (const said of [
    "This is an open-access article distributed under the terms of the Creative Commons Attribution\nLicense",
    "published under a Creative Commons Attribution License (CC BY 4.0)",
    "This work is licensed under a Creative Commons Attribution-NonCommercial 4.0 License",
  ])
    assert.equal(isLicensed(said), true, said);
  for (const said of [
    "Figure 2, adapted from Lee (2019), CC BY 4.0",
    "© 2022 by the authors. Licensee MDPI, Basel, Switzerland.",
    "The Creative Commons licences are compared in Table 1.",
  ])
    assert.equal(isLicensed(said), false, said);
});
