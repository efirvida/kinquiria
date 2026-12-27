import assert from "node:assert/strict";
import { test } from "node:test";
import { boundsOf, fitView } from "../src/renderer/ui/graph-layout.ts";
import { keywordGroupList } from "../src/renderer/views/library/keyword-group-list.ts";
import {
  buildKeywordIndex,
  type ConceptView,
} from "../src/renderer/views/library/keyword-index.ts";
import type { SourceRow } from "../src/renderer/views/library/types.ts";
import {
  cooccurrence,
  diameter,
  exportSvg,
  hubKey,
  itemName,
  itemsOf,
  layout,
  neighbours,
  projectItemsOf,
  themeChanges,
  themeGroups,
  themeInputs,
  visibleGraph,
  withSuggested,
} from "../src/renderer/views/library/vocabulary-map.ts";
import { mapCanvas } from "../src/renderer/views/library/vocabulary-map-canvas.ts";

const row = (qualifiedRef: string, keywords: string[]) => ({ qualifiedRef, keywords }) as SourceRow;
const fem: ConceptView = {
  id: "c-fem",
  preferredLabel: "FEM",
  forms: ["finite element method", "fem", "finite-element method"],
  createdBy: "human",
  createdTs: "2026-01-01",
  history: [],
};
const sources = [
  row("l:1", ["finite element method", "cohesive zone model"]),
  row("l:2", ["FEM", "cohesive zone model"]),
  row("l:3", ["finite-element method", "FEM", "cohesive zone model"]),
  row("l:4", ["cohesive zone model", "adhesive joint"]),
  row("l:5", ["adhesive joint"]),
];
const index = buildKeywordIndex(sources);
const rows = keywordGroupList(index.groups, [fem]);
const keywords = rows.map((r) => ({ id: r.id, label: r.label, sources: r.sources }));

test("a preferred term is one node: its variants never separate nodes, and a source that carries two variants counts once", () => {
  assert.equal(rows.filter((r) => r.kind === "term").length, 1);
  const edges = cooccurrence(keywords);
  const term = rows.find((r) => r.kind === "term")!;
  const cohesive = rows.find((r) => r.label === "cohesive zone model")!;
  const link = edges.find((e) => [e.a, e.b].includes(term.id) && [e.a, e.b].includes(cohesive.id));
  assert.equal(
    link?.weight,
    3,
    "l:1, l:2 and l:3 each carry FEM and the cohesive zone model, l:3 with two variants",
  );
  const graph = visibleGraph(keywords, edges, () => undefined, {
    min: 1,
    hidden: new Set(),
    inScope: () => true,
  });
  assert.equal(graph.nodes.filter((n) => n.label === "FEM").length, 1);
  assert.equal(graph.nodes.find((n) => n.label === "FEM")?.value, 3);
  assert.equal(
    graph.nodes.some((n) => n.label.toLowerCase().includes("finite")),
    false,
    "no variant node",
  );
});

test("the minimum co-occurrence leaves out weak links and the keywords left with none", () => {
  const edges = cooccurrence(keywords);
  const graph = visibleGraph(keywords, edges, () => undefined, {
    min: 2,
    hidden: new Set(),
    inScope: () => true,
  });
  assert.deepEqual(graph.nodes.map((n) => n.label).sort(), ["FEM", "cohesive zone model"]);
  assert.equal(graph.edges.length, 1);
  assert.equal(
    visibleGraph(keywords, edges, () => undefined, {
      min: 4,
      hidden: new Set(),
      inScope: () => true,
    }).nodes.length,
    0,
  );
});

test("the scope and the hidden themes filter nodes, and a link needs both of its ends", () => {
  const edges = cooccurrence(keywords);
  const cohesive = rows.find((r) => r.label === "cohesive zone model")!;
  const onlyCohesive = visibleGraph(keywords, edges, () => undefined, {
    min: 1,
    hidden: new Set(),
    inScope: (id) => id !== cohesive.id,
  });
  assert.equal(
    onlyCohesive.nodes.some((n) => n.id === cohesive.id),
    false,
  );
  assert.equal(
    onlyCohesive.edges.every((e) => e.a !== cohesive.id && e.b !== cohesive.id),
    true,
  );
  const groupOf = (id: string) => (id === cohesive.id ? 1 : 0);
  const hidden = visibleGraph(keywords, edges, groupOf, {
    min: 1,
    hidden: new Set([1]),
    inScope: () => true,
  });
  assert.equal(
    hidden.nodes.some((n) => n.id === cohesive.id),
    false,
  );
});

test("neighbours are listed most shared first", () => {
  const edges = cooccurrence(keywords);
  const cohesive = rows.find((r) => r.label === "cohesive zone model")!;
  const list = neighbours(edges, cohesive.id);
  assert.deepEqual(
    list.map((n) => n.weight),
    [...list.map((n) => n.weight)].sort((a, b) => b - a),
  );
  assert.equal(list[0]?.weight, 3);
});

test("themes colour by the top-level theme of a keyword; a subtheme takes its parent's colour", () => {
  const themes = [
    { id: "t1", label: "Modelling", reserved: false, includes: ["FEM"] },
    {
      id: "t1a",
      label: "Cohesive",
      parentId: "t1",
      reserved: false,
      includes: ["Cohesive zone model"],
    },
    { id: "t2", label: "Joints", reserved: false, includes: ["adhesive joint"] },
    { id: "none", label: "Other", reserved: true, includes: ["other"] },
  ];
  const { names, groupOf } = themeGroups(
    themes,
    rows.map((r) => ({ id: r.id, label: r.label, forms: r.forms })),
  );
  assert.deepEqual(names, ["Modelling", "Joints"]);
  assert.equal(groupOf.get(rows.find((r) => r.label === "FEM")!.id), 0);
  assert.equal(groupOf.get(rows.find((r) => r.label === "cohesive zone model")!.id), 0);
  assert.equal(groupOf.get(rows.find((r) => r.label === "adhesive joint")!.id), 1);
});

test("project items follow the Keywords list: a term has its own state, a keyword the state of its libraries", () => {
  const selected = { selected: true, cited: [] };
  const withState = rows.map((r) =>
    r.concept === undefined ? r : { ...r, concept: { ...r.concept, inProject: selected } },
  );
  const items = projectItemsOf(withState, "thesis", undefined, null);
  assert.equal(items.get(rows.find((r) => r.kind === "term")!.id)?.state.selected, true);
  assert.equal(
    items.get(rows.find((r) => r.label === "adhesive joint")!.id)?.state.selected,
    false,
  );
});

test("the layout is deterministic and gives every node a finite place", () => {
  const edges = cooccurrence(keywords);
  const graph = visibleGraph(keywords, edges, () => undefined, {
    min: 1,
    hidden: new Set(),
    inScope: () => true,
  });
  const first = layout(graph);
  const second = layout(graph);
  assert.deepEqual([...first], [...second]);
  assert.equal(first.size, graph.nodes.length);
  for (const p of first.values()) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
  assert.equal(layout({ nodes: [], edges: [], hubs: [], links: [] }).size, 0);
});

test("fit puts the box in the view; sizes grow with the square root of the sources", () => {
  const view = fitView({ x1: 0, y1: 0, x2: 200, y2: 100 }, 400, 300, 0);
  assert.equal(view.zoom, 2);
  assert.equal(view.x, 0);
  assert.equal(view.y, 50);
  assert.deepEqual(boundsOf([]), { x1: -1, y1: -1, x2: 1, y2: 1 });
  assert.ok(diameter(58) > diameter(5));
});

test("the SVG export carries the caption with its denominators and escapes names", () => {
  const graph = {
    nodes: [{ id: "a", label: "A <b> & c", value: 4 }],
    edges: [],
    hubs: [],
    links: [],
  };
  const svg = exportSvg(
    graph,
    new Map([["a", { x: 0, y: 0 }]]),
    { title: "Vocabulary map", lines: ["1 keywords shown of 3"] },
    {
      ink: "#000",
      muted: "#666",
      surface: "#fff",
      edge: "#999",
      primary: "#0a7",
      series: ["#f00"],
      font: "sans-serif",
    },
  );
  assert.match(svg, /1 keywords shown of 3/);
  assert.match(svg, /A &lt;b&gt; &amp; c/);
});

const themes = [
  {
    id: "t1",
    label: "Modelling",
    definition: "Models.",
    reserved: false,
    includes: ["c-fem", "adhesive joint"],
  },
  {
    id: "t1a",
    label: "Cohesive",
    definition: "CZM.",
    parentId: "t1",
    reserved: false,
    includes: ["cohesive zone model"],
  },
  {
    id: "t2",
    label: "Empty",
    definition: "Nothing on the map.",
    reserved: false,
    includes: ["not a keyword"],
  },
  { id: "none", label: "Other", definition: "", reserved: true, includes: ["adhesive joint"] },
];
const everything = {
  min: 3,
  hidden: new Set<number>(),
  inScope: () => true,
};

test("a theme hub hangs from the keywords of its own Includes, never from a child theme's, and a preferred term is one node", () => {
  const edges = cooccurrence(keywords);
  const inputs = themeInputs(
    themes,
    rows.map((r) => ({ id: r.id, label: r.label, forms: r.forms, concept: r.concept })),
  );
  const modelling = inputs.find((t) => t.themeId === "t1")!;
  const term = rows.find((r) => r.kind === "term")!;
  assert.deepEqual(
    modelling.includes,
    [term.id, rows.find((r) => r.label === "adhesive joint")!.id],
    "the concept id and a keyword resolve to rows",
  );
  const graph = visibleGraph(keywords, edges, () => undefined, everything, inputs);
  const hub = graph.hubs.find((h) => h.themeId === "t1")!;
  assert.deepEqual(new Set(hub.includes), new Set(modelling.includes), "own Includes only");
  assert.equal(
    hub.includes.includes(rows.find((r) => r.label === "cohesive zone model")!.id),
    false,
    "not inherited from the child",
  );
  assert.equal(
    graph.hubs.some((h) => h.themeId === "t2"),
    false,
    "a theme with nothing on the map has no hub",
  );
  assert.equal(
    graph.hubs.some((h) => h.themeId === "none"),
    false,
    "a reserved route is not a theme hub",
  );
  assert.equal(
    graph.nodes.filter((n) => n.id.startsWith("theme:")).length,
    0,
    "hubs are not keywords",
  );
  const includes = graph.links.filter((l) => l.kind === "includes");
  assert.equal(
    includes.length,
    graph.hubs.reduce((n, h) => n + h.includes.length, 0),
  );
  assert.deepEqual(
    graph.links.filter((l) => l.kind === "parent").map((l) => l.key),
    ["p:t1a||t1"],
  );
  assert.equal(
    graph.edges.every((e) => e.kind === "co"),
    true,
    "co-occurrence lines join keywords only",
  );
  assert.deepEqual(visibleGraph(keywords, edges, () => undefined, everything, []).hubs, []);
});

test("a hub is shown with its ancestors when one of its Includes is on the map, and the scope can take them all off", () => {
  const edges = cooccurrence(keywords);
  const inputs = themeInputs(
    themes,
    rows.map((r) => ({ id: r.id, label: r.label, forms: r.forms, concept: r.concept })),
  );
  const cohesive = rows.find((r) => r.label === "cohesive zone model")!;
  const only = visibleGraph(
    keywords,
    edges,
    () => undefined,
    { ...everything, inScope: (id) => id === cohesive.id },
    inputs,
  );
  assert.deepEqual(
    only.hubs.map((h) => h.themeId).sort(),
    ["t1", "t1a"],
    "the child's Includes keep the parent connected",
  );
  assert.deepEqual(
    only.hubs.find((h) => h.themeId === "t1")!.includes,
    [],
    "the parent includes none of what is in view",
  );
  const none = visibleGraph(
    keywords,
    edges,
    () => undefined,
    { ...everything, inScope: () => false },
    inputs,
  );
  assert.deepEqual(none.hubs, []);
  const themeOnly = visibleGraph(keywords, [], () => undefined, { ...everything, min: 99 }, inputs);
  assert.ok(
    themeOnly.nodes.length > 0,
    "with Theme links on a keyword some theme includes is on the map without a co-occurrence link",
  );
});

test("the keyboard group lists the hubs, the parent lines, the include lines and the co-occurrence lines with their names", () => {
  const edges = cooccurrence(keywords);
  const inputs = themeInputs(
    themes,
    rows.map((r) => ({ id: r.id, label: r.label, forms: r.forms, concept: r.concept })),
  );
  const graph = visibleGraph(keywords, edges, () => undefined, everything, inputs);
  const items = itemsOf(graph);
  const kinds = items.map((i) => i.kind);
  assert.deepEqual(
    kinds.filter((k, at) => k !== kinds[at - 1]),
    ["hub", "parent", "includes", "co"],
  );
  const label = (id: string) => [...rows, ...graph.hubs].find((x) => x.id === id)?.label ?? id;
  const hub = items.find((i) => i.kind === "hub")!;
  assert.match(itemName(hub, label), /^Theme: .+, \d+ keywords? in view$/);
  assert.equal(hub.key, hubKey(graph.hubs[0]!));
  assert.match(
    itemName(items.find((i) => i.kind === "parent")!, label),
    /^Connection: Cohesive is under the theme Modelling$/,
  );
  assert.match(
    itemName(items.find((i) => i.kind === "includes")!, label),
    /^Connection: .+ is a keyword of the theme .+$/,
  );
  assert.match(
    itemName(items.find((i) => i.kind === "co")!, label),
    /^Connection: .+ and .+, \d+ shared references?$/,
  );
});

test("the layout places the hubs among what they include, deterministically", () => {
  const edges = cooccurrence(keywords);
  const inputs = themeInputs(
    themes,
    rows.map((r) => ({ id: r.id, label: r.label, forms: r.forms, concept: r.concept })),
  );
  const graph = visibleGraph(keywords, edges, () => undefined, everything, inputs);
  const first = layout(graph);
  assert.deepEqual([...first], [...layout(graph)]);
  assert.equal(first.size, graph.nodes.length + graph.hubs.length);
  for (const hub of graph.hubs) assert.ok(first.has(hub.id));
});

test("a theme's history lists its change log; with a keyword, only the changes that added it", () => {
  const change = (
    themeId: string,
    what: string,
    before: string[] | undefined,
    after: string[],
    ts: string,
  ) =>
    ({
      kind: "taxonomy.theme.saved",
      themeId,
      what,
      ...(before
        ? {
            before: { id: themeId, label: themeId, definition: "", includes: before, excludes: [] },
          }
        : {}),
      after: { id: themeId, label: themeId, definition: "", includes: after, excludes: [] },
      by: "human:E. Firvida",
      ts,
    }) as never;
  const log = [
    change(
      "t1",
      "NREL Phase VI added to Includes",
      ["wind"],
      ["wind", "nrel"],
      "2026-10-26T10:00:00Z",
    ),
    change("t1", "Created", undefined, ["wind"], "2026-10-19T10:00:00Z"),
    change("t2", "Created", undefined, ["nrel"], "2026-10-01T10:00:00Z"),
  ];
  const days = (changes: readonly { ts: string }[]) =>
    changes.map((change) => change.ts.slice(0, 10));
  assert.deepEqual(days(themeChanges(log, "t1")), ["2026-10-26", "2026-10-19"]);
  assert.deepEqual(days(themeChanges(log, "t1", (entry) => entry === "nrel")), ["2026-10-26"]);
});

test("with the agent's keywords on, a keyword counts them, and a line that needs them says so", () => {
  const cohesive = rows.find((r) => r.label === "cohesive zone model")!;
  const joint = rows.find((r) => r.label === "adhesive joint")!;
  const { keywords: all, edges } = withSuggested(keywords, (id) =>
    id === joint.id ? ["l:1", "l:9"] : [],
  );
  assert.equal(all.find((k) => k.id === joint.id)?.sources.size, 4);
  const between = (a: string, b: string) =>
    edges.find((edge) => [edge.a, edge.b].includes(a) && [edge.a, edge.b].includes(b));
  assert.deepEqual(
    [between(cohesive.id, joint.id)?.weight, between(cohesive.id, joint.id)?.inferred],
    [2, true],
  );
  const term = rows.find((r) => r.kind === "term")!;
  assert.equal(between(cohesive.id, term.id)?.inferred, undefined, "all of it is printed");
});

test("the map as one to edit: a card for each keyword and theme, plain text, none on another, and the same lines", () => {
  const graph = {
    nodes: [
      { id: "a", label: "fatigue", value: 3, group: 7 },
      { id: "b", label: "joint", value: 2 },
      { id: "c", label: "nowhere", value: 1 },
    ],
    edges: [
      { key: "a|b", kind: "co", a: "a", b: "b", weight: 4 },
      { key: "a|c", kind: "co", a: "a", b: "c", weight: 4 },
    ],
    hubs: [{ id: "theme:T1", themeId: "T1", label: "Damage", definition: "", includes: ["a"] }],
    links: [{ key: "a>T1", kind: "includes", a: "a", b: "theme:T1", weight: 0 }],
  } as const;
  const { nodes = [], edges = [] } = mapCanvas(
    graph,
    new Map([
      ["a", { x: 0, y: 0 }],
      ["b", { x: 60.4, y: 10 }],
      ["theme:T1", { x: 0, y: 50 }],
    ]),
  );
  assert.deepEqual(
    nodes.map(({ id, text, color }) => [id, text, color]),
    [
      ["theme:T1", "# Damage", undefined],
      ["a", "fatigue", "2"],
      ["b", "joint", undefined],
    ],
  );
  for (const [i, one] of nodes.entries()) {
    assert.ok([one.x, one.y].every(Number.isSafeInteger));
    for (const other of nodes.slice(i + 1))
      assert.ok(
        one.x + one.width <= other.x ||
          other.x + other.width <= one.x ||
          one.y + one.height <= other.y ||
          other.y + other.height <= one.y,
        `${one.id} and ${other.id}`,
      );
  }
  assert.deepEqual(
    edges.map(({ id, label, toEnd }) => [id, label, toEnd]),
    [
      ["a|b", "4", "none"],
      ["a>T1", undefined, "none"],
    ],
  );
});

test("a map larger than the limit keeps the keywords with the most references and the strongest links, and counts the rest", () => {
  // Keyword i is in i references; every pair of the first ten shares as many as the smaller one has.
  const many = Array.from({ length: 10 }, (_, i) => ({
    id: `k${i}`,
    label: `k${i}`,
    sources: new Set(Array.from({ length: i + 1 }, (_, n) => `l:${n}`)),
  }));
  const all = { min: 1, hidden: new Set<number>(), inScope: () => true };
  const none = () => undefined;
  const edges = cooccurrence(many);
  assert.equal(edges.length, 45);
  const whole = visibleGraph(many, edges, none, all);
  assert.equal(whole.left, undefined);
  assert.equal(whole.edges.length, 45);

  const fewLinks = visibleGraph(many, edges, none, all, [], { keywords: 10, links: 3 });
  assert.deepEqual(
    fewLinks.edges.map((edge) => edge.weight).sort((a, b) => b - a),
    [9, 8, 8],
    "the strongest",
  );
  assert.deepEqual(
    fewLinks.nodes.map((node) => node.id),
    ["k7", "k8", "k9"],
    "a keyword without a line goes too",
  );
  assert.deepEqual(fewLinks.left, { keywords: 7, links: 42 });
  assert.equal(fewLinks.allowed.length, 45, "the details still count every link");

  const fewKeywords = visibleGraph(many, edges, none, all, [], { keywords: 4, links: 100 });
  assert.deepEqual(
    fewKeywords.nodes.map((node) => node.id),
    ["k6", "k7", "k8", "k9"],
  );
  assert.deepEqual(fewKeywords.left, { keywords: 6, links: 39 });

  // A keyword of a theme hangs from it, so it stays without a link of its own.
  const theme = { themeId: "t1", label: "T", definition: "", includes: ["k0"] };
  const themed = visibleGraph(many, edges, none, all, [theme], { keywords: 10, links: 1 });
  assert.deepEqual(
    themed.nodes.map((node) => node.id),
    ["k0", "k8", "k9"],
  );
  assert.deepEqual(
    themed.links.map((link) => link.kind),
    ["includes"],
  );
});
