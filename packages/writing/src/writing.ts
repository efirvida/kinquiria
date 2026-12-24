/**
 * Traceable writing — ARCHITECTURE.md §16 (M6).
 *
 * A manuscript is a projection of the ledger. Placeholders are resolved from
 * the last ADMITTED revision of an entity, never from drifted bytes. Anything
 * that cannot be resolved stays visible in the output and is reported; a value
 * is never guessed. Contesting evidence is disclosed, not filtered.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FileLedger, sha256Hex } from "@kinquiria/ledger";
import { loadCatalogState } from "@kinquiria/library";

export interface Binding {
  readonly placeholder: string;
  readonly entity: { readonly kind: string; readonly id: string };
  readonly field: string;
  readonly canonicalHash: string;
  readonly value: string | number | boolean | null;
}

export interface RenderProblem {
  readonly placeholder: string;
  readonly code:
    | "malformed"
    | "entity_unknown"
    | "entity_drifted"
    | "field_missing"
    | "not_scalar"
    | "claim_unknown"
    | "source_unknown"
    | "attribution_refuted"
    | "artifact_unknown"
    | "artifact_missing"
    | "artifact_drifted"
    | "reference_unrenderable";
  readonly detail: string;
}

export interface ClaimDisclosure {
  readonly id: string;
  readonly supports: number;
  readonly refutes: number;
  readonly mentions: number;
  /** At least one refuting link exists. Never hidden by support. */
  readonly contested: boolean;
  /** Exact quotes of mentioning links with no declared qualifier: context, neither support nor refutation. */
  readonly context: readonly string[];
  /** Mentioning links someone declared as limits (`qualifier.value === "limits"`). Only a mention can be one. */
  readonly limitations: number;
  readonly limitationQuotes: readonly string[];
  /** Who declared the limitations, so the classification is attributable. */
  readonly limitationDeclaredBy: readonly string[];
  /** Checks on the claim's current revision, plus semantic-support checks on its links' current revisions. */
  readonly checks: readonly { readonly dimension: string; readonly outcome: string }[];
  /** False when no check applies to the current revision: absence of a check is not support. */
  readonly checked: boolean;
}

export interface RenderResult {
  readonly output: string;
  readonly ok: boolean;
  readonly bindings: readonly Binding[];
  readonly claims: readonly ClaimDisclosure[];
  /** Source ids cited, to feed generateBib. */
  readonly citations: readonly string[];
  readonly problems: readonly RenderProblem[];
}

export interface ProposedUpdate {
  readonly placeholder: string;
  readonly entity: { readonly kind: string; readonly id: string };
  readonly before: Binding["value"];
  readonly after: Binding["value"];
}

const PLACEHOLDER = /\{\{(value|claim|cite):([^{}]*)\}\}/g;

function readJson(root: string, path: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(readFileSync(join(root, path), "utf8")) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function pick(content: unknown, field: string): { found: boolean; value?: unknown } {
  let cur = content;
  for (const key of field.split(".")) {
    if (typeof cur !== "object" || cur === null || Array.isArray(cur) || !(key in cur)) {
      return { found: false };
    }
    cur = (cur as Record<string, unknown>)[key];
  }
  return { found: true, value: cur };
}

type IndexedEntity = ReturnType<FileLedger["indexedEntities"]>[number];

/** The admitted entities of a ledger and which of their files have drifted, read once. */
export interface LedgerSnapshot {
  readonly root: string;
  readonly entities: readonly IndexedEntity[];
  readonly byId: ReadonlyMap<string, IndexedEntity>;
  /** Paths whose live bytes are not the admitted revision. */
  readonly drifted: ReadonlySet<string>;
}

export async function snapshotLedger(ledger: FileLedger): Promise<LedgerSnapshot> {
  await ledger.reindex();
  const drift = await ledger.check();
  const entities = ledger.indexedEntities();
  return {
    root: ledger.root,
    entities,
    byId: new Map(entities.map((e) => [e.id, e])),
    drifted: new Set(drift.drift.map((d) => d.path)),
  };
}

/**
 * The snapshot of the ledger under `root`, or `undefined` when there is none there. A `FileLedger` creates its folders
 * when it is constructed, so nothing is constructed for a folder that is not a ledger already. The ledger is opened read-only:
 * the index it needs is built in memory and nothing under `ledger/` is written, so reading values never touches a ledger
 * another process is committing to.
 */
export async function admittedValues(root: string): Promise<LedgerSnapshot | undefined> {
  if (!existsSync(join(root, "ledger", "journal"))) return undefined;
  // Read-only: the ledger belongs to whoever commits to it (the agent, `research build`), and a read must not write in it.
  return snapshotLedger(new FileLedger(root, { readOnly: true }));
}

export type ValueResolution =
  | {
      readonly ok: true;
      readonly entity: { readonly kind: string; readonly id: string };
      readonly canonicalHash: string;
      readonly value: string | number | boolean | null;
    }
  | {
      readonly ok: false;
      readonly code: "entity_unknown" | "entity_drifted" | "field_missing" | "not_scalar";
      readonly detail: string;
    };

/**
 * One scalar of an admitted entity, by the rules of `{{value:<id>#<field>}}` and of every other use of a value: the
 * entity must be admitted, its live bytes must be its admitted revision, the field (a dotted path) must exist and be a
 * scalar. A value is never guessed, and never read from drifted bytes.
 */
export function resolveValue(snapshot: LedgerSnapshot, id: string, field: string): ValueResolution {
  const e = snapshot.byId.get(id);
  if (!e) return { ok: false, code: "entity_unknown", detail: `no admitted entity ${id}` };
  const raw = readJson(snapshot.root, e.path);
  const live = raw ? sha256Hex(readFileSync(join(snapshot.root, e.path), "utf8")) : undefined;
  if (snapshot.drifted.has(e.path) || live !== e.byteHash)
    return {
      ok: false,
      code: "entity_drifted",
      detail: `${e.path} differs from its admitted revision`,
    };
  const got = pick(raw, field);
  if (!got.found)
    return { ok: false, code: "field_missing", detail: `${id} has no field ${field}` };
  const v = got.value;
  if (!(v === null || ["string", "number", "boolean"].includes(typeof v)))
    return { ok: false, code: "not_scalar", detail: `${id}#${field} is not a scalar` };
  return {
    ok: true,
    entity: { kind: e.kind, id: e.id },
    canonicalHash: e.canonicalHash,
    value: v as Binding["value"],
  };
}

export async function renderManuscript(
  ledger: FileLedger,
  template: string,
  options: { readonly libraryRoot?: string } = {},
): Promise<RenderResult> {
  const librarySources = options.libraryRoot
    ? new Set(loadCatalogState(options.libraryRoot).state.sources.map((x) => x.id))
    : new Set<string>();
  const citations = new Set<string>();
  const snapshot = await snapshotLedger(ledger);
  const { drifted, entities, byId } = snapshot;

  const bindings: Binding[] = [];
  const problems: RenderProblem[] = [];
  const claims = new Map<string, ClaimDisclosure>();
  const claimText = new Map<string, string>();

  // Disclosures are computed once per claim from the admitted links.
  const linkEntities = entities.filter((e) => e.kind === "evidence-link");
  const links = linkEntities.map((e) => readJson(ledger.root, e.path) ?? {});

  const disclose = async (id: string): Promise<ClaimDisclosure | undefined> => {
    const e = byId.get(id);
    if (e?.kind !== "claim" || drifted.has(e.path)) return undefined;
    const mine = links.filter((l) => l.claimId === id);
    const count = (rel: string) => mine.filter((l) => l.relation === rel).length;
    const applicable = [...(await ledger.checks({ kind: "claim", id }, e.byteHash))];
    // Semantic support is judged on each link; a locator check on a link says nothing about the claim.
    for (const [i, l] of links.entries()) {
      const le = linkEntities[i];
      if (l.claimId !== id || !le) continue;
      const onLink = await ledger.checks({ kind: "evidence-link", id: le.id }, le.byteHash);
      applicable.push(...onLink.filter((c) => c.dimension === "semantic-support"));
    }
    const refutes = count("refutes");
    const mentions = mine.filter((l) => l.relation === "mentions");
    const isLimit = (l: Record<string, unknown>) => {
      const q = l.qualifier as { value?: unknown; by?: unknown } | undefined;
      return q?.value === "limits" && typeof q.by === "string" && q.by.trim() !== "";
    };
    const quotesOf = (list: Record<string, unknown>[]) =>
      list.flatMap((l) => {
        const sel = (l.locator as { selectors?: { type?: string; exact?: string }[] } | undefined)
          ?.selectors;
        return (sel ?? [])
          .filter((x) => x.type === "TextQuoteSelector" && x.exact)
          .map((x) => x.exact as string);
      });
    const d: ClaimDisclosure = {
      id,
      supports: count("supports"),
      refutes,
      mentions: count("mentions"),
      contested: refutes > 0,
      context: quotesOf(mentions.filter((l) => !isLimit(l))),
      limitations: mentions.filter(isLimit).length,
      limitationQuotes: quotesOf(mentions.filter(isLimit)),
      limitationDeclaredBy: [
        ...new Set(mentions.filter(isLimit).map((l) => (l.qualifier as { by: string }).by)),
      ].sort(),
      checks: applicable.map((c) => ({ dimension: c.dimension, outcome: c.outcome })),
      checked: applicable.length > 0,
    };
    claims.set(id, d);
    claimText.set(id, String(readJson(ledger.root, e.path)?.text ?? ""));
    return d;
  };

  const pending: Array<{ start: number; end: number; text: string }> = [];
  const matches = [...template.matchAll(PLACEHOLDER)];
  for (const m of matches) {
    const placeholder = m[0];
    const start = m.index ?? 0;
    const end = start + placeholder.length;
    const body = m[2] ?? "";

    if (m[1] === "cite") {
      // `{{cite:S-0001, p. 3}}`: what is after the comma is the locator, as Pandoc writes it.
      const [, id = "", locator = ""] = /^\s*([^,]*?)\s*(?:,\s*(.*?)\s*)?$/.exec(body) ?? [];
      if (!librarySources.has(id)) {
        problems.push({
          placeholder,
          code: "source_unknown",
          detail: `source ${id} is not in the library`,
        });
        continue;
      }
      citations.add(id);
      pending.push({ start, end, text: `[@${id}${locator === "" ? "" : `, ${locator}`}]` });
      continue;
    }

    if (m[1] === "claim") {
      const [claimPart = "", sourcePart] = body.split("@");
      const id = claimPart.trim();
      const d = claims.get(id) ?? (await disclose(id));
      if (!d) {
        const known = byId.get(id);
        problems.push({
          placeholder,
          code: known && drifted.has(known.path) ? "entity_drifted" : "claim_unknown",
          detail: `claim ${id} is not an admitted claim`,
        });
        continue;
      }
      const attributed = sourcePart?.trim();
      if (attributed !== undefined && !librarySources.has(attributed)) {
        problems.push({
          placeholder,
          code: "source_unknown",
          detail: `source ${attributed} is not in the library`,
        });
        continue;
      }
      const refutedBy = links.some(
        (l) =>
          l.claimId === id &&
          l.relation === "refutes" &&
          (l.target as { kind?: string; id?: string } | undefined)?.kind === "source" &&
          (l.target as { id?: string }).id === attributed,
      );
      if (attributed && refutedBy) {
        problems.push({
          placeholder,
          code: "attribution_refuted",
          detail: `${attributed} refutes ${id}; it cannot be cited as stating it`,
        });
        continue;
      }
      if (attributed) citations.add(attributed);
      const marker =
        (d.contested
          ? ` [contested: ${d.refutes} refuting link${d.refutes === 1 ? "" : "s"}]`
          : "") +
        (d.limitations > 0
          ? ` [limitation: ${d.limitations} declared by ${d.limitationDeclaredBy.join(", ")}]`
          : "") +
        (d.mentions - d.limitations > 0
          ? ` [context: ${d.mentions - d.limitations} mentioning link${d.mentions - d.limitations === 1 ? "" : "s"}]`
          : "");
      const lead = attributed ? `As stated in [@${attributed}]: ` : "";
      pending.push({ start, end, text: `${lead}${claimText.get(id)}${marker}` });
      continue;
    }

    const [id, field] = body.split("#");
    if (!id?.trim() || !field?.trim()) {
      problems.push({ placeholder, code: "malformed", detail: "expected {{value:<id>#<field>}}" });
      continue;
    }
    const resolved = resolveValue(snapshot, id.trim(), field.trim());
    if (!resolved.ok) {
      problems.push({ placeholder, code: resolved.code, detail: resolved.detail });
      continue;
    }
    const v = resolved.value;
    bindings.push({
      placeholder,
      entity: resolved.entity,
      field: field.trim(),
      canonicalHash: resolved.canonicalHash,
      value: v,
    });
    pending.push({ start, end, text: String(v) });
  }

  let output = "";
  let cursor = 0;
  for (const p of pending) {
    output += template.slice(cursor, p.start) + p.text;
    cursor = p.end;
  }
  output += template.slice(cursor);

  return {
    output,
    ok: problems.length === 0,
    bindings,
    claims: [...claims.values()],
    citations: [...citations].sort(),
    problems,
  };
}

/** Bindings whose underlying value moved. A proposal for the author, not an edit. */
export function proposeUpdates(
  previous: readonly Binding[],
  current: readonly Binding[],
): readonly ProposedUpdate[] {
  const now = new Map(current.map((b) => [b.placeholder, b]));
  const out: ProposedUpdate[] = [];
  for (const old of previous) {
    const next = now.get(old.placeholder);
    if (next && next.canonicalHash !== old.canonicalHash && next.value !== old.value) {
      out.push({
        placeholder: old.placeholder,
        entity: old.entity,
        before: old.value,
        after: next.value,
      });
    }
  }
  return out;
}
