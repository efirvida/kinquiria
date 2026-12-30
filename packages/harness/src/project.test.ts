import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { createLibrary, registerLibrary } from "@kinquiria/library";
import { RETRIEVAL_ADVICE } from "./delegation/grounding.js";
import {
  checkProject,
  deriveProject,
  describeProject,
  PROJECT_SCHEMA,
  readProject,
  renderProjectBrief,
  syncProject,
  validateProject,
  writeProject,
} from "./index.js";

let workspace: string;
let registry: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "project-"));
  registry = join(workspace, ".workbench", "libraries.json");
  mkdirSync(layoutPath(workspace, "notes"), { recursive: true });
  createLibrary({
    root: join(workspace, "libs", "thesis"),
    id: "thesis",
    name: "Thesis",
    ts: "2026-10-26T00:00:00Z",
  });
  registerLibrary({ registry, root: join(workspace, "libs", "thesis") });
});
afterEach(() => rmSync(workspace, { recursive: true, force: true }));

describe("project descriptor (ADR-0025)", () => {
  it("derives libraries and the folders that exist, with project-relative paths", () => {
    const d = deriveProject({ workspace, registry, title: "Fatigue" });
    assert.equal(d.schema, PROJECT_SCHEMA);
    assert.deepEqual(
      d.libraries?.map((l) => [l.id, l.root]),
      [["thesis", "libs/thesis"]],
    );
    assert.deepEqual(Object.keys(d.locations ?? {}), ["notes"]);
    assert.equal(d.knowledge_sources, undefined); // the app default applies, not frozen into the file
    assert.match(
      renderProjectBrief(d),
      /1\. memory_search.*\n2\. library_retrieve.*\n3\. workspace_search.*\n4\. discovery_search/,
    );
  });

  it("rejects an unknown major version and a malformed library, naming the problem", () => {
    assert.throws(
      () => validateProject({ schema: "kinquiria.project/2", project: { title: "x" } }),
      /not supported/,
    );
    assert.throws(() => validateProject({ schema: PROJECT_SCHEMA, project: {} }), /project.title/);
    assert.throws(
      () =>
        validateProject({
          schema: PROJECT_SCHEMA,
          project: { title: "x" },
          libraries: [{ id: "a", root: 42 }],
        }),
      /id and a valid optional root/,
    );
  });

  it("round-trips through the file and keeps keys it does not know", () => {
    mkdirSync(layoutPath(workspace, "applicationFolder"), { recursive: true });
    writeFileSync(
      layoutPath(workspace, "projectFile"),
      `schema: ${PROJECT_SCHEMA}\nproject:\n  title: Fatigue\nfuture_thing:\n  keep: me\nlocations:\n  notes:\n    path: ${layoutRelative("notes")}\n    description: Mine\n`,
    );
    const synced = syncProject({ workspace, registry });
    assert.deepEqual(synced.future_thing, { keep: "me" });
    assert.equal(synced.locations?.notes?.description, "Mine"); // the person's wording wins
    assert.equal(readProject(workspace)?.libraries?.[0]?.id, "thesis");
    assert.match(readFileSync(layoutPath(workspace, "projectFile"), "utf8"), /future_thing/);
  });

  it("sync drops the list the first release froze into the file, and keeps one a person wrote", () => {
    const legacy = [
      {
        tool: "library_retrieve",
        use: "Evidence from the project's libraries. Try first for any literature question.",
      },
      { tool: "workspace_search", use: "Notes, proposals, claims and references of this project." },
      {
        tool: "discover_search",
        use: "Online bibliographic search, only when the above have no evidence.",
      },
    ];
    writeProject(workspace, {
      schema: PROJECT_SCHEMA,
      project: { id: "p-1", title: "x" },
      knowledge_sources: legacy,
    });
    assert.equal(syncProject({ workspace, registry }).knowledge_sources, undefined);
    const mine = [{ tool: "library_retrieve", use: "Only my thesis library." }];
    writeProject(workspace, {
      schema: PROJECT_SCHEMA,
      project: { id: "p-1", title: "x" },
      knowledge_sources: mine,
    });
    assert.deepEqual(syncProject({ workspace, registry }).knowledge_sources, mine);
  });

  it("sync keeps authored selection and roles even when an ID left the registry", () => {
    const first = syncProject({ workspace, registry });
    writeProject(workspace, {
      ...first,
      libraries: [
        { id: "thesis", root: "libs/thesis", role: "own papers" },
        { id: "gone", root: "libs/gone" },
      ],
    });
    const next = syncProject({ workspace, registry });
    assert.deepEqual(
      next.libraries?.map((l) => [l.id, l.role]),
      [
        ["thesis", "own papers"],
        ["gone", undefined],
      ],
    );
  });

  it("reports entries that point to nothing instead of throwing", () => {
    const d = validateProject({
      schema: PROJECT_SCHEMA,
      project: { title: "x" },
      libraries: [{ id: "a", root: "libs/nope" }],
      locations: { notes: { path: layoutRelative("notes") } },
    });
    assert.deepEqual(checkProject(workspace, d), [{ where: "libraries.a", path: "libs/nope" }]);
  });

  it("renders a brief under the cap that names the libraries and the order of tools", () => {
    const d = deriveProject({ workspace, registry, title: "Fatigue" });
    const brief = renderProjectBrief(d);
    assert.match(brief, /thesis.*libs\/thesis/);
    assert.match(brief, /1\. memory_search.*\n2\. library_retrieve/);
    const big = {
      ...d,
      libraries: Array.from({ length: 200 }, (_, i) => ({
        id: `lib${i}`,
        root: `libs/lib${i}`,
        description: "x".repeat(40),
      })),
    };
    assert.ok(renderProjectBrief(big).length <= 2000);
  });

  it("says in which languages each library holds its sources, so the first search asks in them", () => {
    const d = deriveProject({ workspace, registry, title: "Fatigue" });
    const brief = renderProjectBrief(d, undefined, {
      thesis: [
        { language: "es", sources: 148 },
        { language: "en", sources: 66 },
      ],
    });
    assert.match(brief, /thesis.*\[sources that can be searched, by language: es 148, en 66\]/);
    assert.ok(!renderProjectBrief(d).includes("sources in:"), "nothing is said without an index");
  });

  it("keeps the passage-search guidance in the brief, within the cap", () => {
    const d = deriveProject({ workspace, registry, title: "Fatigue" });
    const brief = renderProjectBrief(d);
    assert.ok(brief.includes("library_retrieve"));
    assert.ok(brief.includes(RETRIEVAL_ADVICE), "the queries guidance is whole");
    assert.match(RETRIEVAL_ADVICE, /queries/);
    assert.ok(brief.length <= 2000);

    const realistic = {
      ...d,
      project: {
        ...d.project,
        field: "Computational fluid dynamics and fatigue of offshore structures",
        description: "x".repeat(300),
      },
      libraries: ["thesis", "papers", "standards", "reports"].map((id) => ({
        id,
        name: id,
        role: "own papers",
        root: `libs/${id}`,
        description: "d".repeat(80),
      })),
    };
    const crowded = renderProjectBrief(realistic);
    assert.ok(crowded.length <= 2000);
    assert.ok(crowded.includes(RETRIEVAL_ADVICE), "the guidance survives a crowded descriptor");
  });

  it("describes one section and refuses an unknown one", () => {
    const d = deriveProject({ workspace, registry });
    assert.ok(describeProject(d, "libraries"));
    assert.throws(() => describeProject(d, "nope"), /unknown section/);
  });
});
