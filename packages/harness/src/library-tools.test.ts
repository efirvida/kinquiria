import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { bibliometrics, extractKeywordCandidates, loadCatalogState } from "@kinquiria/library";
import { queryLibrary } from "./index.js";

const P = { importId: "I-1", origin: "import:I-1@1" };
const base = { recordVersion: "library-record.v1" } as const;
let workspace: string;

function put(dir: string, id: string, record: Record<string, unknown>): void {
  mkdirSync(join(workspace, "lib/library", dir), { recursive: true });
  writeFileSync(
    join(workspace, "lib/library", dir, `${id}.json`),
    `${JSON.stringify({ ...base, id, provenance: P, ...record }, null, 2)}\n`,
  );
}

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "library-tools-"));
  for (const n of [1, 2, 3]) {
    put("sources", `S-000${n}`, {
      title: `Paper ${n}`,
      workKind: "article",
      externalIds: [],
      keywordLabels: [],
      collectionIds: [],
    });
    put("versions", `V-000${n}`, {
      sourceId: `S-000${n}`,
      versionKind: "publication",
      title: `Paper ${n}`,
      relations: [],
      assetIds: [],
    });
  }
  put("edges", "E-0001", {
    citingVersionId: "V-0001",
    citedSourceId: "S-0002",
    relation: "cites",
    mentionIds: [],
  });
  put("edges", "E-0002", {
    citingVersionId: "V-0002",
    citedSourceId: "S-0003",
    relation: "cites",
    mentionIds: [],
  });
  for (const [id, label] of [
    ["K-0001", "Finite-Element Method"],
    ["K-0002", "finite element methods"],
    ["K-0003", "FEM"],
  ] as const) {
    put("keywords", id, { label });
  }
  put("authors", "P-0001", {
    displayName: "Ada Lovelace",
    orcids: [{ scheme: "orcid", value: "0000-0002-1825-0097", origin: "t" }],
    aliases: [],
  });
  put("authors", "P-0002", {
    displayName: "A. Lovelace",
    orcids: [{ scheme: "orcid", value: "0000-0002-1825-0097", origin: "t" }],
    aliases: [],
  });
});
afterEach(() => rmSync(workspace, { recursive: true, force: true }));

const ask = (query: Parameters<typeof queryLibrary>[0], extra: Record<string, unknown> = {}) =>
  queryLibrary(query, { workspace, libraryRoot: "lib", ...extra } as never);

function snapshot(dir = workspace, prefix = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = `${prefix}${entry.name}`;
    return entry.isDirectory()
      ? [`${rel}/`, ...snapshot(join(dir, entry.name), `${rel}/`)]
      : [`${rel} ${readFileSync(join(dir, entry.name)).length}`];
  });
}

describe("queryLibrary", () => {
  it("reference_tree walks stored citations from a source", async () => {
    const tree = (await ask("reference_tree", {
      id: "S-0001",
      direction: "references",
      maxDepth: 3,
    })) as { nodes: { sourceId: string; depth: number }[] };
    assert.deepEqual(
      tree.nodes.map((n) => [n.sourceId, n.depth]),
      [
        ["S-0002", 1],
        ["S-0003", 2],
      ],
    );
    const back = (await ask("reference_tree", {
      id: "S-0003",
      direction: "citations",
      maxDepth: 3,
    })) as { nodes: { sourceId: string }[] };
    assert.deepEqual(
      back.nodes.map((n) => n.sourceId),
      ["S-0002", "S-0001"],
    );
  });

  it("keyword_groups groups spellings that share a normal form and leaves FEM alone", async () => {
    const groups = (await ask("keyword_groups")) as {
      groups: { normalForm: string; labelIds: string[] }[];
    };
    assert.deepEqual(
      groups.groups.map((g) => [g.normalForm, g.labelIds]),
      [
        ["fem", ["K-0003"]],
        ["finite element method", ["K-0001", "K-0002"]],
      ],
    );
  });

  it("counts the manual keywords of the library: bibliometrics, keyword groups and candidates, without writing", async () => {
    mkdirSync(join(workspace, "lib/vocabulary"), { recursive: true });
    const line = (id: string, origin: string, label: string, form: string, refs: string[]) =>
      JSON.stringify({ id, origin, by: "human:t", ts: "2026-11-02T00:00:00Z", label, form, refs });
    writeFileSync(
      join(workspace, "lib/vocabulary/assertions.jsonl"),
      `${[
        line("KA-0001", "manual", "Scarf Repair", "scarf repair", ["lib:S-0001", "lib:S-0002"]),
        line("KA-0002", "manual", "Scarf repair", "scarf repair", ["lib:S-0002", "lib:S-0003"]),
        line("KA-0003", "inferred", "Inferred only", "inferred only", ["lib:S-0001"]),
      ].join("\n")}\n`,
    );
    const before = snapshot();
    const tables = (await ask("bibliometrics")) as {
      byKeyword: { rows: { key: string; count: number }[]; counted: number };
    };
    assert.deepEqual(tables.byKeyword.rows, [
      { key: "scarf repair", label: "Scarf Repair", count: 3 },
    ]);
    assert.equal(tables.byKeyword.counted, 3);
    const groups = (await ask("keyword_groups")) as { groups: { normalForm: string }[] };
    assert.ok(groups.groups.some((group) => group.normalForm === "scarf repair"));
    assert.ok(!groups.groups.some((group) => group.normalForm === "inferred only"));
    assert.deepEqual(snapshot(), before);
  });

  it("author_proposals proposes the shared-ORCID pair and merges nothing", async () => {
    const before = snapshot();
    const result = (await ask("author_proposals")) as {
      proposals: { authorIds: string[]; basis: string }[];
    };
    assert.deepEqual(
      result.proposals.map((p) => [p.authorIds, p.basis]),
      [[["P-0001", "P-0002"], "orcid"]],
    );
    assert.deepEqual(snapshot(), before);
  });

  it("changes nothing on disk, for any query", async () => {
    const before = snapshot();
    await ask("reference_tree", { id: "S-0001" });
    await ask("keyword_groups");
    await ask("author_proposals");
    await ask("keyword_candidates");
    await ask("bibliometrics");
    assert.deepEqual(snapshot(), before);
  });

  it("keyword_candidates uses each source title, its stored abstract and resolved keyword labels (#157)", async () => {
    put("sources", "S-0001", {
      title: "Mesh refinement",
      workKind: "article",
      externalIds: [],
      keywordLabels: ["K-0001"],
      collectionIds: [],
    });
    put("versions", "V-0001", {
      sourceId: "S-0001",
      versionKind: "publication",
      title: "Mesh refinement",
      abstract: "Adaptive refinement driven by a posteriori error estimates.",
      relations: [],
      assetIds: [],
    });
    const before = snapshot();
    const documents = [
      {
        id: "S-0001",
        title: "Mesh refinement",
        abstract: "Adaptive refinement driven by a posteriori error estimates.",
        keywords: ["Finite-Element Method"],
      },
      { id: "S-0002", title: "Paper 2", keywords: [] },
      { id: "S-0003", title: "Paper 3", keywords: [] },
    ];
    for (const maxCandidates of [undefined, 1, 100]) {
      assert.deepEqual(await ask("keyword_candidates", { maxCandidates }), {
        candidates: extractKeywordCandidates(
          documents,
          maxCandidates === undefined ? {} : { maxCandidates },
        ),
        problems: [],
      });
    }
    assert.deepEqual(snapshot(), before);
  });

  it("bibliometrics returns the library tables and their denominators unchanged", async () => {
    const before = snapshot();
    const { state, problems } = loadCatalogState(join(workspace, "lib"));
    for (const top of [undefined, 1, 50]) {
      assert.deepEqual(await ask("bibliometrics", { top }), {
        ...bibliometrics(state, top === undefined ? {} : { top }),
        problems,
      });
    }
    assert.deepEqual(snapshot(), before);
  });

  for (const [query, option, maximum] of [
    ["keyword_candidates", "maxCandidates", 100],
    ["bibliometrics", "top", 50],
  ] as const) {
    for (const value of [0, maximum + 1, 1.5, Number.NaN]) {
      it(`${query} rejects invalid ${option} ${value} without writes`, async () => {
        const before = snapshot();
        await assert.rejects(
          ask(query, { [option]: value }),
          new RegExp(`${option} must be an integer from 1 to ${maximum}`),
        );
        assert.deepEqual(snapshot(), before);
      });
    }
  }

  it("builds and exports all network kinds without writes", async () => {
    const before = snapshot();
    for (const kind of [
      "coauthorship",
      "keyword-cooccurrence",
      "citation",
      "cocitation",
      "bibliographic-coupling",
    ]) {
      const result = (await ask("network", {
        kind,
        counting: "fractional",
        collectionId: "absent",
      })) as { coverage: { denominator: number }; problems: string[] };
      assert.equal(result.coverage.denominator, 0);
      assert.deepEqual(result.problems, []);
      for (const format of ["json", "text"]) {
        const exported = (await ask("network_export", { kind, format })) as {
          export: unknown;
          problems: string[];
        };
        assert.ok(exported.export);
        assert.deepEqual(exported.problems, []);
      }
    }
    await assert.rejects(ask("network", { minOccurrences: -1 }), /finite non-negative/);
    await assert.rejects(ask("network", { kind: "invented" }), /network kind/);
    await assert.rejects(ask("network_export", { format: "csv" }), /export format/);
    assert.deepEqual(snapshot(), before);
  });

  it("requires a source id for the tree", async () => {
    await assert.rejects(ask("reference_tree"), /id is required/);
  });

  it("refuses a directory that is not a library without creating one", async () => {
    mkdirSync(join(workspace, "empty"));
    await assert.rejects(
      queryLibrary("keyword_groups", { workspace, libraryRoot: "empty" }),
      /existing library is required/,
    );
    assert.equal(existsSync(join(workspace, "empty/library")), false);
  });

  it("refuses a root outside the workspace or behind a symlink", async () => {
    await assert.rejects(
      queryLibrary("keyword_groups", { workspace, libraryRoot: ".." }),
      /inside caller workspace/,
    );
    symlinkSync(join(workspace, "lib"), join(workspace, "link"));
    await assert.rejects(
      queryLibrary("keyword_groups", { workspace, libraryRoot: "link" }),
      /symlink/,
    );
  });
});
