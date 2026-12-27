import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDF_FRAGMENT_SPEC } from "./locator.js";
import {
  formatNote,
  isReferenceId,
  parseNote,
  REFERENCE_TYPES,
  type Reference,
  referenceIdentity,
  validateReference,
} from "./reference.js";

const passage: Reference = {
  id: "R-0a1b2c3d",
  type: "source-passage",
  created: "2026-11-04T10:00:00.000Z",
  origin: {
    by: "person",
    actor: { id: "human:ana" },
    project: "blade-fatigue-0a1b2c3d",
    from: "pdf",
  },
  title: "Bathe on stability",
  anchor: {
    target: { source: "main:smith2020" },
    locator: {
      assetId: "sha256:9f2c",
      selectors: [
        { type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value: "page=12" },
        { type: "TextQuoteSelector", exact: "the  bathe\nmethod" },
      ],
    },
    rects: [[10, 20, 100, 12]],
  },
};

const figure: Reference = {
  id: "R-11111111",
  type: "figure",
  created: "2026-11-04T10:00:00.000Z",
  origin: {
    by: "person",
    actor: { id: "human:ana" },
    project: "blade-fatigue-0a1b2c3d",
    from: "notebook",
  },
  anchor: {
    artifact: ".kinquiria/kept-outputs/files/sn-curve.png",
    hash: `sha256:${"a".repeat(64)}`,
    notebook: "fatigue.ipynb",
    cell: "c2",
    run: 3,
    output: 1,
  },
};

const problemsOf = (value: unknown) => validateReference(value).map((p) => p.path);

describe("reference types", () => {
  it("are the proposed first set, in order", () => {
    assert.deepEqual(REFERENCE_TYPES, [
      "source-passage",
      "figure",
      "table",
      "cell",
      "answer",
      "file",
      "link",
      "note",
    ]);
  });
});

describe("validateReference", () => {
  it("accepts a well-formed reference of every type", () => {
    const samples: Reference[] = [
      passage,
      figure,
      {
        ...figure,
        id: "R-22222222",
        type: "table",
        anchor: { ...figure.anchor, artifact: ".kinquiria/kept-outputs/files/t.csv" },
      },
      {
        id: "R-33333333",
        type: "cell",
        created: "2026-11-04T10:00:00.000Z",
        origin: {
          by: "agent",
          actor: { id: "agent:kinquiria", session: "s-1" },
          project: "blade-fatigue-0a1b2c3d",
          from: "notebook",
        },
        anchor: { notebook: "fatigue.ipynb", cell: "c2", run: 4 },
      },
      {
        id: "R-44444444",
        type: "answer",
        created: "2026-11-04T10:00:00.000Z",
        origin: {
          by: "person",
          actor: { id: "human:ana" },
          project: "blade-fatigue-0a1b2c3d",
          from: "agent",
        },
        anchor: {
          session: "s-1",
          turn: "t-7",
          quote: { type: "TextQuoteSelector", exact: "fatigue limit" },
        },
      },
      {
        id: "R-55555555",
        type: "file",
        created: "2026-11-04T10:00:00.000Z",
        origin: {
          by: "person",
          actor: { id: "human:ana" },
          project: "blade-fatigue-0a1b2c3d",
          from: "files",
        },
        anchor: {
          path: "data/coupons.csv",
          hash: `sha256:${"b".repeat(64)}`,
          selectors: [
            {
              type: "FragmentSelector",
              conformsTo: "http://tools.ietf.org/rfc/rfc7111",
              value: "row=5",
            },
          ],
        },
      },
      {
        id: "R-66666666",
        type: "link",
        created: "2026-11-04T10:00:00.000Z",
        origin: {
          by: "person",
          actor: { id: "human:ana" },
          project: "blade-fatigue-0a1b2c3d",
          from: "agent",
        },
        anchor: { url: "https://example.org/paper" },
      },
      {
        id: "R-77777777",
        type: "note",
        created: "2026-11-04T10:00:00.000Z",
        origin: {
          by: "person",
          actor: { id: "human:ana" },
          project: "blade-fatigue-0a1b2c3d",
          from: "map",
        },
        tags: ["fatigue", "kw:K-12"],
        anchor: {},
      },
    ];
    for (const sample of samples) assert.deepEqual(validateReference(sample), [], sample.type);
  });

  it("refuses what is not a reference", () => {
    assert.deepEqual(problemsOf(null), ["$"]);
    assert.deepEqual(problemsOf({ ...passage, id: "R-xyz" }), ["$.id"]);
    assert.deepEqual(problemsOf({ ...passage, type: "claim" }), ["$.type"]);
    assert.deepEqual(problemsOf({ ...passage, created: "yesterday" }), ["$.created"]);
    assert.deepEqual(problemsOf({ ...passage, origin: { ...passage.origin, by: "robot" } }), [
      "$.origin.by",
    ]);
    assert.deepEqual(
      problemsOf({ ...passage, origin: { ...passage.origin, actor: { name: "Ana" } } }),
      ["$.origin.actor"],
    );
    assert.deepEqual(problemsOf({ ...passage, origin: { ...passage.origin, project: "" } }), [
      "$.origin.project",
    ]);
    assert.deepEqual(problemsOf({ ...passage, title: 3 }), ["$.title"]);
    assert.deepEqual(problemsOf({ ...passage, updated: "later" }), ["$.updated"]);
    assert.deepEqual(problemsOf({ ...passage, view: { mark: "underline" } }), ["$.view"]);
    assert.deepEqual(problemsOf({ ...passage, tags: ["ok", ""] }), ["$.tags"]);
    assert.deepEqual(
      problemsOf({
        ...passage,
        view: { color: "green", mark: "highlight" },
        updated: "2026-11-05T00:00:00Z",
      }),
      [],
    );
  });

  it("checks the anchor by the reference's type", () => {
    // A passage needs a structural locator and says what it is a passage of.
    assert.deepEqual(problemsOf({ ...passage, anchor: { ...passage.anchor, target: {} } }), [
      "$.anchor.target",
    ]);
    const quoteOnly = {
      assetId: "sha256:9f2c",
      selectors: [{ type: "TextQuoteSelector", exact: "x" }],
    };
    assert.deepEqual(
      problemsOf({ ...passage, anchor: { ...passage.anchor, locator: quoteOnly } }),
      ["$.anchor.locator.selectors"],
    );
    assert.deepEqual(problemsOf({ ...passage, anchor: { ...passage.anchor, rects: [[1, 2]] } }), [
      "$.anchor.rects",
    ]);
    // An artifact is named by its project path and the hash of what was kept.
    assert.deepEqual(problemsOf({ ...figure, anchor: { ...figure.anchor, hash: "md5:1" } }), [
      "$.anchor.hash",
    ]);
    assert.deepEqual(
      problemsOf({ ...figure, anchor: { ...figure.anchor, artifact: "../outside.png" } }),
      ["$.anchor.artifact"],
    );
    assert.deepEqual(problemsOf({ ...figure, anchor: { ...figure.anchor, run: -1 } }), [
      "$.anchor.run",
    ]);
    // A link is an http(s) URL.
    assert.deepEqual(
      problemsOf({ ...figure, type: "link", anchor: { url: "javascript:alert(1)" } }),
      ["$.anchor.url"],
    );
  });
});

describe("formatNote and parseNote", () => {
  it("round-trip, with the reference in front matter and the words below", () => {
    const note = {
      reference: { ...passage, tags: ["S-N curve"] },
      body: "Bathe says this is stable.\n\nSee page 13.",
    };
    const text = formatNote(note);
    assert.ok(
      text.startsWith('---\nid: R-0a1b2c3d\ntype: source-passage\ntitle: "Bathe on stability"\n'),
    );
    assert.ok(text.endsWith("See page 13.\n"));
    assert.deepEqual(parseNote(text), { note });
  });

  it("is the same text whatever the key order, and an empty body writes nothing below", () => {
    const reordered = Object.fromEntries(Object.entries(figure).reverse()) as unknown as Reference;
    assert.equal(
      formatNote({ reference: reordered, body: "" }),
      formatNote({ reference: figure, body: "  " }),
    );
    assert.ok(formatNote({ reference: figure, body: "" }).endsWith("---\n"));
  });

  it("says why a file is not a note", () => {
    assert.deepEqual(parseNote("just words"), {
      problems: [{ path: "$", message: "has no front matter" }],
    });
    assert.deepEqual(parseNote("---\nanchor: {\n---\n"), {
      problems: [{ path: "$.anchor", message: "is not JSON" }],
    });
    const bad = parseNote(
      formatNote({ reference: figure, body: "" }).replace("type: figure", "type: claim"),
    );
    assert.ok("problems" in bad && bad.problems.some((p) => p.path === "$.type"));
  });
});

describe("referenceIdentity", () => {
  it("is the same for the same anchor made in two projects, at two times, by two hands", () => {
    const again: Reference = {
      ...passage,
      id: "R-ffffffff",
      created: "2027-01-01T00:00:00.000Z",
      origin: {
        by: "agent",
        actor: { id: "agent:kinquiria", session: "s-1" },
        project: "blade-fatigue-0a1b2c3d",
        from: "agent",
      },
      title: "another title",
      anchor: {
        ...passage.anchor,
        rects: [[0, 0, 1, 1]],
        locator: {
          assetId: "sha256:9f2c",
          selectors: [
            { type: "TextQuoteSelector", exact: "the bathe method" },
            { type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value: "page=12" },
          ],
        },
      },
    };
    assert.equal(referenceIdentity(again), referenceIdentity(passage));
  });

  it("differs when what is pointed at differs", () => {
    const otherPage = {
      ...passage,
      anchor: {
        ...passage.anchor,
        locator: {
          ...passage.anchor.locator,
          selectors: [
            { type: "FragmentSelector" as const, conformsTo: PDF_FRAGMENT_SPEC, value: "page=13" },
          ],
        },
      },
    };
    assert.notEqual(referenceIdentity(otherPage), referenceIdentity(passage));
    // A figure is what was kept: its hash, not where the file sits or which run made it.
    const moved = {
      ...figure,
      anchor: { ...figure.anchor, artifact: ".kinquiria/kept-outputs/files/renamed.png", run: 9 },
    };
    assert.equal(referenceIdentity(moved), referenceIdentity(figure));
    assert.notEqual(referenceIdentity({ ...figure, type: "table" }), referenceIdentity(figure));
  });

  it("folds what a URL can spell two ways", () => {
    const link = (url: string): Reference => ({ ...figure, type: "link", anchor: { url } });
    assert.equal(
      referenceIdentity(link("HTTPS://Example.org/paper#x")),
      referenceIdentity(link("https://example.org/paper")),
    );
  });
});

describe("a free note", () => {
  it("points at nothing, and is never the same reference as another", () => {
    const free: Reference = {
      id: "R-88888888",
      type: "note",
      created: "2026-11-04T10:00:00.000Z",
      origin: {
        by: "person",
        actor: { id: "human:ana" },
        project: "blade-fatigue-0a1b2c3d",
        from: "map",
      },
      anchor: {},
    };
    assert.deepEqual(
      validateReference({ ...free, anchor: { url: "https://x.org" } }).map((p) => p.path),
      ["$.anchor"],
    );
    assert.notEqual(referenceIdentity(free), referenceIdentity({ ...free, id: "R-99999999" }));
  });
});

describe("isReferenceId", () => {
  it("is R- and eight hex digits", () => {
    assert.ok(isReferenceId("R-0a1b2c3d"));
    assert.ok(!isReferenceId("A-0a1b2c3d"));
    assert.ok(!isReferenceId("R-0A1B2C3D"));
  });
});
