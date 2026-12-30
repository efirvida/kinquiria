/**
 * The agent pulls workspace knowledge on demand — ADR-0014 (#183).
 *
 * A derived index over what the workspace holds today: notes (Markdown under `notes/`, with
 * optional front matter and `[[wikilinks]]`), proposals (#184), ledger claims and library
 * references. It is kept between calls and brought up to date from what changed on disk (a full rebuild is the recovery path), so it is never a second truth. Three
 * read-only queries sit on it: search returns one line per hit with no content, read returns one
 * item under a token cap with a pointer to the rest, and neighbors walks one step of links and
 * backlinks. A context card describes what the person is looking at with ids and counts only.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { layoutRelative, pdfPageOf, type Selector } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { slashed } from "@kinquiria/core/slashes";
import { loadCatalogState, readTagsField, tagKey, tagLabel } from "@kinquiria/library";
import { publicNotesOf } from "./note-files.js";
import { workspacePath } from "./pdf.js";
import { listProposals } from "./proposals.js";

export type WorkspaceKind = "note" | "proposal" | "claim" | "reference";
export const WORKSPACE_KINDS: readonly WorkspaceKind[] = ["note", "proposal", "claim", "reference"];

export interface WorkspaceItem {
  readonly id: string;
  readonly kind: WorkspaceKind;
  readonly title: string;
  /** Workspace-relative file, when the item is a file. */
  readonly locator: string;
  readonly revision: string;
  readonly text: string;
  /** Ids this item links to. */
  readonly links: readonly string[];
  /** The tags of a note, in words. */
  readonly tags?: readonly string[];
  /** What a note was made on, as its file says: a source of a library with its page, a file, a notebook, a link. */
  readonly about?: Readonly<Record<string, string | number>>;
  /** Extra facts the context card counts (for a proposal: its target and status). */
  readonly meta?: Readonly<Record<string, string>>;
}

export interface WorkspaceIndex {
  readonly items: readonly WorkspaceItem[];
}

export interface WorkspaceWhere {
  readonly workspace: string;
  /** Workspace-relative notes directory; the project's notes folder when omitted. */
  readonly notesDir?: string;
  readonly proposalsRoot?: string;
  readonly ledgerRoot?: string;
  readonly libraryRoot?: string;
}

export const WORKSPACE_LIMITS = Object.freeze({
  defaultHits: 10,
  maxHits: 50,
  defaultTokens: 2000,
  maxTokens: 8000,
  cardTokens: 300,
});

const tokensToChars = (tokens: number) => tokens * 4;

/**
 * A small, safe subset of YAML front matter: `key: value` and `key: [a, b]`. A value written as a JSON string
 * (`title: "C: a"`, as the note files of ADR-0063 and the notebook's quoted titles are) is read as the text it
 * holds; every other value is kept as written, so a legacy file reads as before.
 */
function frontMatter(text: string): { fields: Record<string, string>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!match) return { fields: {}, body: text };
  const fields: Record<string, string> = {};
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (kv?.[1]) fields[kv[1]] = unquote((kv[2] ?? "").trim());
  }
  return { fields, body: text.slice(match[0].length) };
}

function unquote(value: string): string {
  if (!value.startsWith('"')) return value;
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === "string" ? parsed : value;
  } catch {
    return value;
  }
}

/** The quote a note on a passage of a source holds in its anchor. Legacy files repeat it in the body; new ones do not. */
function anchorQuote(fields: Record<string, string>): string | undefined {
  if (fields.type !== "source-passage" || fields.anchor === undefined) return undefined;
  try {
    const anchor = JSON.parse(fields.anchor) as {
      locator?: { selectors?: { type?: string; exact?: unknown }[] };
    };
    const found = anchor.locator?.selectors?.find((s) => s.type === "TextQuoteSelector");
    return typeof found?.exact === "string" && found.exact !== "" ? found.exact : undefined;
  } catch {
    return undefined;
  }
}

/** What a note was made on: without it a reader takes the note for one that rests on nothing. */
function anchorAbout(fields: Record<string, string>): WorkspaceItem["about"] {
  if (fields.anchor === undefined) return undefined;
  try {
    const anchor = JSON.parse(fields.anchor) as Record<string, unknown> & {
      target?: { source?: unknown; file?: unknown };
      locator?: { selectors?: readonly Selector[] };
    };
    const page = pdfPageOf(anchor.locator?.selectors ?? []);
    const said = Object.entries({
      source: anchor.target?.source,
      file: anchor.target?.file ?? anchor.path ?? anchor.file,
      page,
      kept: anchor.artifact,
      notebook: anchor.notebook,
      script: anchor.script,
      cell: anchor.cell,
      link: anchor.url,
    }).filter(
      (one): one is [string, string | number] =>
        typeof one[1] === "string" || typeof one[1] === "number",
    );
    return said.length === 0 ? undefined : Object.fromEntries(said);
  } catch {
    return undefined;
  }
}

const slug = (path: string) => slashed(path.replace(/\.md$/, ""));
const wikilinks = (text: string) =>
  [...text.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)].map((m) => {
    const target = (m[1] ?? "").trim();
    return /^(ref:|note:|[A-Z][A-Z0-9]*-\d+$)/.test(target) ? target : `note:${target}`;
  });

interface Walked {
  readonly file: string;
  /** Size and modification time (the pattern of `loadCatalogState`): a change of either re-reads the file. */
  readonly signature: string;
}

const signatureOf = (file: string): string => {
  const stat = statSync(file, { bigint: true });
  return `${stat.size}:${stat.mtimeNs}`;
};

/** Every Markdown file under a directory, with its signature; no file is read. */
function walk(dir: string, ext: string): Walked[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const full = join(dir, name);
      const stat = statSync(full, { bigint: true });
      if (stat.isDirectory()) return ext === ".md" ? walk(full, ext) : [];
      return name.endsWith(ext) ? [{ file: full, signature: `${stat.size}:${stat.mtimeNs}` }] : [];
    });
}

/** What the index did, so a test or a person can tell a reuse from a rebuild. */
export const workspaceIndexCounters = { filesRead: 0, fullRebuilds: 0, refreshes: 0 };

interface KeptProposals {
  readonly signature: string;
  readonly views: ReturnType<typeof listProposals>["proposals"];
}

interface Kept {
  readonly notes: Map<string, { signature: string; item: WorkspaceItem }>;
  readonly claims: Map<string, { signature: string; item: WorkspaceItem | undefined }>;
  proposals: KeptProposals | undefined;
  library: { loaded: unknown; items: WorkspaceItem[] } | undefined;
  /** Returned as it is while nothing moved on disk. */
  index?: WorkspaceIndex;
}

const kept = new Map<string, Kept>();
const keyOf = (where: WorkspaceWhere) =>
  JSON.stringify([
    workspacePath(where.workspace, "."),
    where.notesDir ?? null,
    where.proposalsRoot ?? null,
    where.ledgerRoot ?? null,
    where.libraryRoot ?? null,
  ]);

function readFile(file: string): Buffer {
  workspaceIndexCounters.filesRead++;
  return readFileSync(file);
}

function noteItem(root: string, notesDir: string, file: string, address = file): WorkspaceItem {
  const bytes = readFile(file);
  const text = bytes.toString("utf8");
  const { fields, body } = frontMatter(text);
  const heading = /^#\s+(.+)$/m.exec(body)?.[1]?.trim();
  const rel = relative(notesDir, address);
  const quote = anchorQuote(fields);
  const about = anchorAbout(fields);
  return {
    id: `note:${slug(rel)}`,
    kind: "note",
    title: fields.title || heading || slug(rel),
    locator: slashed(relative(root, address)),
    revision: contentHash(bytes),
    // The quote is searchable as it was when the file repeated it in the body.
    text:
      quote === undefined
        ? body
        : `${quote
            .split(/\r?\n/)
            .map((l) => `> ${l}`)
            .join("\n")}\n\n${body}`,
    links: [...new Set(wikilinks(body))],
    tags: readTagsField(/^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "").map(tagLabel),
    ...(about === undefined ? {} : { about }),
  };
}

function claimItem(root: string, file: string): WorkspaceItem | undefined {
  const bytes = readFile(file);
  const claim = JSON.parse(bytes.toString("utf8")) as { id?: string; kind?: string; text?: string };
  if (claim.kind !== "claim" || typeof claim.id !== "string") return undefined;
  return {
    id: claim.id,
    kind: "claim",
    title: String(claim.text ?? claim.id).slice(0, 200),
    locator: slashed(relative(root, file)),
    revision: contentHash(bytes),
    text: String(claim.text ?? ""),
    links: [],
  };
}

function proposalItems(
  views: KeptProposals["views"],
  notes: readonly WorkspaceItem[],
): WorkspaceItem[] {
  const noteByLocator = new Map(notes.map((n) => [n.locator, n.id]));
  return views.map((view) => {
    const p = view.proposal;
    const change =
      p.change.type === "replace"
        ? `replace "${p.change.quote}" with "${p.change.replacement}"`
        : "create the file";
    const text = `${change}${p.rationale ? `. ${p.rationale}` : ""}`;
    const targetNote = noteByLocator.get(p.target.path);
    return {
      id: p.id,
      kind: "proposal",
      title: `Proposal on ${p.target.path}: ${change}`.slice(0, 200),
      locator: p.target.path,
      revision: contentHash(JSON.stringify(p)),
      text,
      links: targetNote ? [targetNote] : [],
      // A proposal whose read revisions moved is stale (ADR-0014 decision 5): it says so here too.
      meta: {
        target: p.target.path,
        status: view.status,
        ...(view.inputsChanged ? { inputsChanged: "true" } : {}),
      },
    };
  });
}

/** Rebuild the index from the files, ignoring what was kept. The recovery path. */
export function rebuildWorkspaceIndex(where: WorkspaceWhere): WorkspaceIndex {
  kept.delete(keyOf(where));
  workspaceIndexCounters.fullRebuilds++;
  return refresh(where);
}

/**
 * The index of the files today. It is kept between calls and brought up to date from what changed
 * (name, size and modification time of each record file, as the library catalog does): an unchanged
 * workspace reads no file, a changed file is read again, a removed one is dropped. A proposal is
 * recomputed whenever a file it read changes, so it goes stale as before. If the kept state cannot be
 * trusted (a refresh throws) the index is rebuilt from the files.
 */
export function buildWorkspaceIndex(where: WorkspaceWhere): WorkspaceIndex {
  try {
    return refresh(where);
  } catch {
    return rebuildWorkspaceIndex(where);
  }
}

function refresh(where: WorkspaceWhere): WorkspaceIndex {
  workspaceIndexCounters.refreshes++;
  const key = keyOf(where);
  const state: Kept = kept.get(key) ?? {
    notes: new Map(),
    claims: new Map(),
    proposals: undefined,
    library: undefined,
  };
  const root = workspacePath(where.workspace, ".");
  const notesDir = workspacePath(where.workspace, where.notesDir ?? layoutRelative("notes"));
  let changed = state.index === undefined;

  // A note the project shared is in its library, and is found here at the address it has in the project.
  const shared = new Map(
    where.libraryRoot === undefined
      ? []
      : publicNotesOf(
          root,
          [{ id: "", root: workspacePath(where.workspace, where.libraryRoot) }],
          "this project",
        ).map(({ file, name }) => [file, join(notesDir, name)] as const),
  );
  const noteFiles = [
    ...walk(notesDir, ".md"),
    ...[...shared.keys()].map((file) => ({ file, signature: signatureOf(file) })),
  ];
  const noteKeys = new Set(noteFiles.map((f) => f.file));
  for (const name of [...state.notes.keys()])
    if (!noteKeys.has(name)) {
      state.notes.delete(name);
      changed = true;
    }
  for (const { file, signature } of noteFiles) {
    if (state.notes.get(file)?.signature !== signature) {
      state.notes.set(file, { signature, item: noteItem(root, notesDir, file, shared.get(file)) });
      changed = true;
    }
  }
  const noteItems = noteFiles.map(({ file }) => state.notes.get(file)?.item as WorkspaceItem);

  let proposals: WorkspaceItem[] = [];
  if (where.proposalsRoot && existsSync(workspacePath(where.workspace, where.proposalsRoot))) {
    const base = workspacePath(where.workspace, where.proposalsRoot);
    const own = [
      ...walk(join(base, "proposals"), ".json"),
      ...walk(join(base, "decisions"), ".json"),
    ];
    const reads = (state.proposals?.views ?? []).flatMap((v) =>
      v.proposal.reads.map((r) => r.path),
    );
    const readSigs = [...new Set(reads)].sort().map((path) => {
      try {
        return `${path}:${signatureOf(workspacePath(where.workspace, path))}`;
      } catch {
        return `${path}:-`;
      }
    });
    const signature = [...own.map((f) => `${f.file}:${f.signature}`), ...readSigs].join("|");
    if (state.proposals?.signature !== signature) {
      changed = true;
      const views = listProposals({
        workspace: where.workspace,
        proposalsRoot: where.proposalsRoot,
      }).proposals;
      // A new proposal can read files this signature did not cover: take it again before keeping it.
      const newReads = [...new Set(views.flatMap((v) => v.proposal.reads.map((r) => r.path)))]
        .sort()
        .map((path) => {
          try {
            return `${path}:${signatureOf(workspacePath(where.workspace, path))}`;
          } catch {
            return `${path}:-`;
          }
        });
      const taken = [...own.map((f) => `${f.file}:${f.signature}`), ...newReads].join("|");
      state.proposals = { signature: taken, views };
    }
    proposals = proposalItems(state.proposals?.views ?? [], noteItems);
  } else {
    changed ||= state.proposals !== undefined;
    state.proposals = undefined;
  }

  const claimItems: WorkspaceItem[] = [];
  if (where.ledgerRoot) {
    const claims = join(workspacePath(where.workspace, where.ledgerRoot), "claims");
    const claimFiles = walk(claims, ".json");
    const claimKeys = new Set(claimFiles.map((f) => f.file));
    for (const name of [...state.claims.keys()])
      if (!claimKeys.has(name)) {
        state.claims.delete(name);
        changed = true;
      }
    for (const { file, signature } of claimFiles) {
      let entry = state.claims.get(file);
      if (entry?.signature !== signature) {
        entry = { signature, item: claimItem(root, file) };
        state.claims.set(file, entry);
        changed = true;
      }
      if (entry.item) claimItems.push(entry.item);
    }
  } else {
    changed ||= state.claims.size > 0;
    state.claims.clear();
  }

  let referenceItems: WorkspaceItem[] = [];
  if (where.libraryRoot) {
    const library = workspacePath(where.workspace, where.libraryRoot);
    // The catalog keeps its own state and hands back the same object while the library is unchanged.
    const loaded = loadCatalogState(library);
    if (state.library?.loaded !== loaded) {
      const abstracts = new Map<string, string>();
      for (const v of loaded.state.versions)
        if (v.abstract && !abstracts.has(v.sourceId)) abstracts.set(v.sourceId, v.abstract);
      state.library = {
        loaded,
        items: loaded.state.sources.map((source) => ({
          id: `ref:${source.id}`,
          kind: "reference",
          title: source.title,
          locator: `${where.libraryRoot}/library/sources/${source.id}.json`,
          revision: contentHash(JSON.stringify(source)),
          text: `${source.title}\n${abstracts.get(source.id) ?? ""}`,
          links: [],
        })),
      };
      changed = true;
    }
    referenceItems = state.library?.items ?? [];
  } else {
    changed ||= state.library !== undefined;
    state.library = undefined;
  }

  if (changed)
    state.index = { items: [...noteItems, ...proposals, ...claimItems, ...referenceItems] };
  kept.set(key, state);
  return state.index as WorkspaceIndex;
}

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export interface WorkspaceHit {
  readonly id: string;
  readonly kind: WorkspaceKind;
  readonly title: string;
  /** Of a note that has some: without them, one found by its words looks untagged. */
  readonly tags?: readonly string[];
  readonly locator: string;
  readonly revision: string;
}

const tagsOf = ({ tags = [] }: WorkspaceItem) => (tags.length === 0 ? {} : { tags });

/** One line per hit, best first; a cursor continues where the page ended. */
export function workspaceSearch(
  request: WorkspaceWhere & {
    /** With `tags` it can be left out: every note that has them. */
    readonly query?: string;
    readonly kinds?: readonly WorkspaceKind[];
    /** Only notes that have all of them (ADR-0030 decision 9). */
    readonly tags?: readonly string[];
    /** A workspace-relative file, or an id: only that item and items linking to or from it. */
    readonly scope?: string;
    readonly limit?: number;
    readonly cursor?: string;
  },
): { hits: readonly WorkspaceHit[]; total: number; next?: string } {
  const index = buildWorkspaceIndex(request);
  const terms = [...new Set(words(request.query ?? ""))];
  const tags = (request.tags ?? []).map(tagKey).filter((tag) => tag !== "");
  if (terms.length === 0 && tags.length === 0)
    throw new Error("query must contain at least one word, or tags at least one tag");
  const limit = Math.min(
    Math.max(1, Math.floor(request.limit ?? WORKSPACE_LIMITS.defaultHits)),
    WORKSPACE_LIMITS.maxHits,
  );
  const offset = request.cursor
    ? Number(Buffer.from(request.cursor, "base64url").toString("utf8"))
    : 0;
  if (!Number.isInteger(offset) || offset < 0) throw new Error("invalid cursor");
  const inScope = (item: WorkspaceItem) => {
    if (!request.scope) return true;
    if (item.locator === request.scope || item.id === request.scope) return true;
    return (
      item.links.includes(request.scope) ||
      index.items.some((other) => other.id === request.scope && other.links.includes(item.id))
    );
  };
  const scored = index.items
    .filter((item) => {
      const own = item.tags?.map(tagKey) ?? [];
      return (
        (!request.kinds || request.kinds.includes(item.kind)) &&
        tags.every((tag) => own.includes(tag)) &&
        inScope(item)
      );
    })
    .map((item) => {
      const title = words(item.title);
      const body = words(item.text);
      const score = terms.reduce(
        (n, t) => n + (title.includes(t) ? 3 : 0) + body.filter((w) => w === t).length,
        0,
      );
      return { item, score };
    })
    .filter((s) => terms.length === 0 || s.score > 0)
    .sort((a, b) => b.score - a.score || (a.item.id < b.item.id ? -1 : 1));
  const page = scored.slice(offset, offset + limit).map(({ item }) => ({
    id: item.id,
    kind: item.kind,
    title: item.title,
    ...tagsOf(item),
    locator: item.locator,
    revision: item.revision,
  }));
  const end = offset + page.length;
  return {
    hits: page,
    total: scored.length,
    ...(end < scored.length ? { next: Buffer.from(String(end)).toString("base64url") } : {}),
  };
}

/** One item under a token cap. A longer item comes back truncated with a pointer to the next part. */
export function workspaceRead(
  request: WorkspaceWhere & {
    readonly id: string;
    readonly part?: string;
    readonly maxTokens?: number;
  },
): {
  id: string;
  kind: WorkspaceKind;
  title: string;
  tags?: readonly string[];
  about?: WorkspaceItem["about"];
  content: string;
  next?: string;
  read: { id: string; revision: string };
} {
  const item = buildWorkspaceIndex(request).items.find((i) => i.id === request.id);
  if (!item) throw new Error(`no workspace item ${request.id}`);
  const cap = tokensToChars(
    Math.min(
      Math.max(50, Math.floor(request.maxTokens ?? WORKSPACE_LIMITS.defaultTokens)),
      WORKSPACE_LIMITS.maxTokens,
    ),
  );
  const start = request.part ? Number(/^chars:(\d+)$/.exec(request.part)?.[1] ?? Number.NaN) : 0;
  if (!Number.isInteger(start) || start < 0)
    throw new Error('part must be a pointer like "chars:2000" returned by an earlier read');
  const content = item.text.slice(start, start + cap);
  const end = start + content.length;
  return {
    id: item.id,
    kind: item.kind,
    title: item.title,
    ...tagsOf(item),
    ...(item.about === undefined ? {} : { about: item.about }),
    content,
    ...(end < item.text.length ? { next: `chars:${end}` } : {}),
    read: { id: item.id, revision: item.revision },
  };
}

/** One step of links and backlinks, as search-style lines. Links to ids not in the index are kept. */
export function workspaceNeighbors(
  request: WorkspaceWhere & { readonly id: string; readonly kinds?: readonly WorkspaceKind[] },
): {
  links: readonly { id: string; kind?: WorkspaceKind; title?: string }[];
  backlinks: readonly WorkspaceHit[];
} {
  const index = buildWorkspaceIndex(request);
  const item = index.items.find((i) => i.id === request.id);
  const keep = (kind?: WorkspaceKind) =>
    !request.kinds || (kind !== undefined && request.kinds.includes(kind));
  const links = (item?.links ?? [])
    .map((id) => {
      const target = index.items.find((i) => i.id === id);
      return target ? { id, kind: target.kind, title: target.title } : { id };
    })
    .filter((l) => !request.kinds || keep(l.kind));
  const backlinks = index.items
    .filter((i) => i.links.includes(request.id) && keep(i.kind))
    .map((i) => ({
      id: i.id,
      kind: i.kind,
      title: i.title,
      locator: i.locator,
      revision: i.revision,
    }));
  if (!item && backlinks.length === 0) throw new Error(`no workspace item ${request.id}`);
  return { links, backlinks };
}

export interface UiState {
  readonly activeView: string;
  readonly openFile?: {
    readonly path: string;
    /** Nothing of a file of another computer: asking for it takes time. */
    readonly revision?: string;
    readonly selection?: string;
    /** The folder of another computer that it is in, as folders_read names it. */
    readonly there?: { readonly folder: string; readonly computer: string };
  };
  readonly selectedIds?: readonly string[];
  /** Where in what is open or chosen, in words: a page, a cell, some cards. */
  readonly part?: string;
}

/**
 * What the person is looking at, with ids and counts only and never content, under a hard cap
 * of about 300 tokens. Above the cap, the selection furthest from the first item is dropped and
 * the card says how many.
 */
export function buildContextCard(
  state: UiState,
  index: WorkspaceIndex,
): { text: string; dropped: number } {
  const cap = tokensToChars(WORKSPACE_LIMITS.cardTokens);
  const lines = [`Active view: ${state.activeView}.`];
  if (state.openFile)
    lines.push(
      `Open file: ${state.openFile.path}${state.openFile.there ? ` in the folder ${state.openFile.there.folder} of the computer ${state.openFile.there.computer}, not in the project` : ` at ${state.openFile.revision}`}${state.openFile.selection ? `, selection ${state.openFile.selection}` : ""}.`,
    );
  if (state.part !== undefined) lines.push(`In it, on screen or chosen: ${state.part}.`);
  const pending = index.items.filter(
    (i) =>
      i.kind === "proposal" &&
      i.meta?.status === "pending" &&
      ((state.openFile?.there === undefined && i.meta?.target === state.openFile?.path) ||
        (state.selectedIds ?? []).some((id) => i.links.includes(id))),
  ).length;
  const counts =
    pending > 0 ? [`${pending} proposal${pending === 1 ? "" : "s"} awaiting a decision.`] : [];
  const selected = [...(state.selectedIds ?? [])];
  let dropped = 0;
  const render = () => {
    const shown =
      selected.length > 0
        ? [
            `Selected: ${selected.join(", ")}${dropped > 0 ? ` (and ${dropped} more not shown)` : ""}.`,
          ]
        : dropped > 0
          ? [`Selected: ${dropped} more not shown.`]
          : [];
    return [...lines, ...shown, ...counts].join("\n");
  };
  let text = render();
  while (text.length > cap && selected.length > 0) {
    selected.pop();
    dropped++;
    text = render();
  }
  return { text: text.slice(0, cap), dropped };
}
