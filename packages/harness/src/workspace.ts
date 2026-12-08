/**
 * The agent pulls workspace knowledge on demand — ADR-0014 (#183).
 *
 * A derived index over what the workspace holds today: notes (Markdown under `notes/`, with
 * optional front matter and `[[wikilinks]]`), proposals (#184), ledger claims and library
 * references. It is rebuilt from the files on every call, so it is never a second truth. Three
 * read-only queries sit on it: search returns one line per hit with no content, read returns one
 * item under a token cap with a pointer to the rest, and neighbors walks one step of links and
 * backlinks. A context card describes what the person is looking at with ids and counts only.
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { layoutRelative } from "@kinquiria/core";
import { loadCatalogState } from "@kinquiria/library";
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

const sha = (bytes: Buffer | string) =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const tokensToChars = (tokens: number) => tokens * 4;

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const full = join(dir, name);
      return statSync(full).isDirectory() ? files(full) : name.endsWith(".md") ? [full] : [];
    });
}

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

const slug = (path: string) => path.replace(/\.md$/, "").split(sep).join("/");
const wikilinks = (text: string) =>
  [...text.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)].map((m) => {
    const target = (m[1] ?? "").trim();
    return /^(ref:|note:|[A-Z][A-Z0-9]*-\d+$)/.test(target) ? target : `note:${target}`;
  });

/** Rebuild the index from the files. Deterministic: the same files give the same index. */
export function buildWorkspaceIndex(where: WorkspaceWhere): WorkspaceIndex {
  const root = workspacePath(where.workspace, ".");
  const items: WorkspaceItem[] = [];
  const notesDir = workspacePath(where.workspace, where.notesDir ?? layoutRelative("notes"));
  for (const file of files(notesDir)) {
    const bytes = readFileSync(file);
    const text = bytes.toString("utf8");
    const { fields, body } = frontMatter(text);
    const heading = /^#\s+(.+)$/m.exec(body)?.[1]?.trim();
    const rel = relative(notesDir, file);
    const quote = anchorQuote(fields);
    items.push({
      id: `note:${slug(rel)}`,
      kind: "note",
      title: fields.title || heading || slug(rel),
      locator: relative(root, file).split(sep).join("/"),
      revision: sha(bytes),
      // The quote is searchable as it was when the file repeated it in the body.
      text:
        quote === undefined
          ? body
          : `${quote
              .split(/\r?\n/)
              .map((l) => `> ${l}`)
              .join("\n")}\n\n${body}`,
      links: [...new Set(wikilinks(body))],
    });
  }
  if (where.proposalsRoot && existsSync(workspacePath(where.workspace, where.proposalsRoot))) {
    for (const view of listProposals({
      workspace: where.workspace,
      proposalsRoot: where.proposalsRoot,
    }).proposals) {
      const p = view.proposal;
      const change =
        p.change.type === "replace"
          ? `replace "${p.change.quote}" with "${p.change.replacement}"`
          : "create the file";
      const text = `${change}${p.rationale ? `. ${p.rationale}` : ""}`;
      const targetNote = items.find((i) => i.locator === p.target.path)?.id;
      items.push({
        id: p.id,
        kind: "proposal",
        title: `Proposal on ${p.target.path}: ${change}`.slice(0, 200),
        locator: p.target.path,
        revision: sha(JSON.stringify(p)),
        text,
        links: targetNote ? [targetNote] : [],
        meta: { target: p.target.path, status: view.status },
      });
    }
  }
  if (where.ledgerRoot) {
    const claims = join(workspacePath(where.workspace, where.ledgerRoot), "claims");
    if (existsSync(claims))
      for (const name of readdirSync(claims)
        .filter((f) => f.endsWith(".json"))
        .sort()) {
        const bytes = readFileSync(join(claims, name));
        const claim = JSON.parse(bytes.toString("utf8")) as {
          id?: string;
          kind?: string;
          text?: string;
        };
        if (claim.kind !== "claim" || typeof claim.id !== "string") continue;
        items.push({
          id: claim.id,
          kind: "claim",
          title: String(claim.text ?? claim.id).slice(0, 200),
          locator: relative(root, join(claims, name)).split(sep).join("/"),
          revision: sha(bytes),
          text: String(claim.text ?? ""),
          links: [],
        });
      }
  }
  if (where.libraryRoot) {
    const library = workspacePath(where.workspace, where.libraryRoot);
    const { state } = loadCatalogState(library);
    for (const source of state.sources) {
      const abstract =
        state.versions.find((v) => v.sourceId === source.id && v.abstract)?.abstract ?? "";
      items.push({
        id: `ref:${source.id}`,
        kind: "reference",
        title: source.title,
        locator: `${where.libraryRoot}/library/sources/${source.id}.json`,
        revision: sha(JSON.stringify(source)),
        text: `${source.title}\n${abstract}`,
        links: [],
      });
    }
  }
  return { items };
}

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export interface WorkspaceHit {
  readonly id: string;
  readonly kind: WorkspaceKind;
  readonly title: string;
  readonly locator: string;
  readonly revision: string;
}

/** One line per hit, best first; a cursor continues where the page ended. */
export function workspaceSearch(
  request: WorkspaceWhere & {
    readonly query: string;
    readonly kinds?: readonly WorkspaceKind[];
    /** A workspace-relative file, or an id: only that item and items linking to or from it. */
    readonly scope?: string;
    readonly limit?: number;
    readonly cursor?: string;
  },
): { hits: readonly WorkspaceHit[]; total: number; next?: string } {
  const index = buildWorkspaceIndex(request);
  const terms = [...new Set(words(request.query))];
  if (terms.length === 0) throw new Error("query must contain at least one word");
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
    .filter((item) => (!request.kinds || request.kinds.includes(item.kind)) && inScope(item))
    .map((item) => {
      const title = words(item.title);
      const body = words(item.text);
      const score = terms.reduce(
        (n, t) => n + (title.includes(t) ? 3 : 0) + body.filter((w) => w === t).length,
        0,
      );
      return { item, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || (a.item.id < b.item.id ? -1 : 1));
  const page = scored.slice(offset, offset + limit).map(({ item }) => ({
    id: item.id,
    kind: item.kind,
    title: item.title,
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
    readonly revision: string;
    readonly selection?: string;
  };
  readonly selectedIds?: readonly string[];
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
      `Open file: ${state.openFile.path} at ${state.openFile.revision}${state.openFile.selection ? `, selection ${state.openFile.selection}` : ""}.`,
    );
  const pending = index.items.filter(
    (i) =>
      i.kind === "proposal" &&
      i.meta?.status === "pending" &&
      (i.meta?.target === state.openFile?.path ||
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
