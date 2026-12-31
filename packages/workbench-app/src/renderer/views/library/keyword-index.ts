import { normalizeKeyword } from "@kinquiria/library/keywords";
import type { Methods, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { msg } from "@lingui/core/runtime-macro";
import { i18n } from "../../i18n/language.ts";
import type { ProjectState } from "./project-selection";
import type { SourceRow } from "./types";

const PAGE_SIZE = 500;
const MAX_SOURCES = 50_000;

type SourceScope = Pick<Methods["library.sources"]["params"], "libraryId">;
type KeywordBridge = Pick<WorkbenchBridge, "request" | "subscribe">;

export interface KeywordGroupView {
  readonly normalForm: string;
  readonly sourceCount: number;
  readonly labels: readonly { readonly label: string; readonly sourceCount: number }[];
  /** Qualified refs of the sources that print one of the labels; lets a concept count each source once. */
  readonly sources: ReadonlySet<string>;
}

export interface KeywordIndex {
  readonly groups: readonly KeywordGroupView[];
  readonly sourceCount: number;
  readonly labelCount: number;
  readonly withoutKeywords: number;
}

const byText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/** Group printed source labels by the library's deterministic normal form; never compare titles. */
export function buildKeywordIndex(rows: readonly SourceRow[]): KeywordIndex {
  const sourceLabels = new Map<string, Set<string>>();
  const groups = new Map<string, { sources: Set<string>; labels: Map<string, Set<string>> }>();

  for (const row of rows) {
    const qualifiedRef = row.qualifiedRef;
    const labelsForSource = sourceLabels.get(qualifiedRef) ?? new Set<string>();
    sourceLabels.set(qualifiedRef, labelsForSource);
    for (const label of row.keywords ?? []) {
      const normalForm = normalizeKeyword(label);
      if (normalForm === "") continue;
      labelsForSource.add(label);
      let group = groups.get(normalForm);
      if (group === undefined) {
        group = { sources: new Set(), labels: new Map() };
        groups.set(normalForm, group);
      }
      group.sources.add(qualifiedRef);
      const labelSources = group.labels.get(label) ?? new Set<string>();
      labelSources.add(qualifiedRef);
      group.labels.set(label, labelSources);
    }
  }

  const result = [...groups.entries()]
    .map(
      ([normalForm, group]): KeywordGroupView => ({
        normalForm,
        sourceCount: group.sources.size,
        sources: group.sources,
        labels: [...group.labels.entries()]
          .sort(([left], [right]) => byText(left, right))
          .map(([label, sources]) => ({ label, sourceCount: sources.size })),
      }),
    )
    .sort(
      (left, right) =>
        right.sourceCount - left.sourceCount || byText(left.normalForm, right.normalForm),
    );
  const sourceCount = sourceLabels.size;
  const labelCount = result.reduce((count, group) => count + group.labels.length, 0);
  const withKeywords = [...sourceLabels.values()].filter((labels) => labels.size > 0).length;

  return {
    groups: result,
    sourceCount,
    labelCount,
    withoutKeywords: sourceCount - withKeywords,
  };
}

function cancellable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = () => signal.removeEventListener("abort", abort);
    const abort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(i18n._(msg`Keyword loading cancelled.`)));
    };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      abort();
      return;
    }
    void promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      },
    );
  });
}

const CHANGED = msg`Project libraries changed while loading keyword data; refresh to retry.`;
const RETRIES = 3;
const RETRY_AFTER_MS = 400;

/**
 * The project's own writes are reported by the file watcher a moment after they land, so a load that
 * starts just after a decision can see that echo as a change. Try again a few times before giving up.
 */
export async function collectKeywordSources(
  bridge: KeywordBridge,
  scope: SourceScope,
  projectLibraryIds: readonly string[],
  signal: AbortSignal,
): Promise<SourceRow[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await collectOnce(bridge, scope, projectLibraryIds, signal);
    } catch (error) {
      if (
        attempt >= RETRIES ||
        signal.aborted ||
        !(error instanceof Error) ||
        error.message !== i18n._(CHANGED)
      )
        throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
    }
  }
}

async function collectOnce(
  bridge: KeywordBridge,
  scope: SourceScope,
  projectLibraryIds: readonly string[],
  signal: AbortSignal,
): Promise<SourceRow[]> {
  const relevantLibraries = new Set(
    scope.libraryId === undefined ? projectLibraryIds : [scope.libraryId],
  );
  let changed = false;
  const unsubscribe = bridge.subscribe((event) => {
    if (event.event === "project.changed") changed = true;
    else if (
      event.event === "library.changed" &&
      relevantLibraries.has((event.data as { libraryId: string }).libraryId)
    )
      changed = true;
  });
  const check = () => {
    if (signal.aborted) throw new Error(i18n._(msg`Keyword loading cancelled.`));
    if (changed) throw new Error(i18n._(CHANGED));
  };
  const rows: SourceRow[] = [];
  const refs = new Set<string>();
  let offset = 0;
  let total: number | undefined;

  try {
    while (true) {
      check();
      const page = await cancellable(
        bridge.request("library.sources", {
          ...scope,
          includeKeywords: true,
          offset,
          limit: PAGE_SIZE,
        }),
        signal,
      );
      check();
      if (
        page.rows.length > PAGE_SIZE ||
        (total !== undefined && page.total !== total) ||
        page.total < 0 ||
        page.rows.some((row) => refs.has(row.qualifiedRef))
      )
        throw new Error(i18n._(msg`Keyword source pages are inconsistent; refresh to try again.`));
      if (page.rows.some((row) => !Array.isArray(row.keywords))) {
        throw new Error(i18n._(msg`Keyword source response omitted requested keyword labels.`));
      }
      total = page.total;
      if (rows.length + page.rows.length > total || rows.length + page.rows.length > MAX_SOURCES) {
        throw new Error(i18n._(msg`Keyword source set exceeds the 50,000-source view limit.`));
      }
      for (const row of page.rows) {
        refs.add(row.qualifiedRef);
        rows.push(row);
      }
      offset += page.rows.length;
      if (offset === total) return rows;
      if (page.rows.length === 0)
        throw new Error(i18n._(msg`Keyword source pages are incomplete; refresh to try again.`));
    }
  } finally {
    unsubscribe();
  }
}

/** A project concept as `vocabulary.concepts.list` returns it. */
export interface ConceptView {
  readonly id: string;
  readonly preferredLabel: string;
  readonly forms: readonly string[];
  readonly createdBy: string;
  readonly createdTs: string;
  /** Selected by the project and where the project cites it; set by the server. */
  readonly inProject?: ProjectState;
  readonly history: readonly {
    readonly type: string;
    readonly ts: string;
    readonly approvedBy: string;
    readonly detail: string;
  }[];
}

/** The concept each normal form is bound to. */
export function conceptByForm(concepts: readonly ConceptView[]): ReadonlyMap<string, ConceptView> {
  const lookup = new Map<string, ConceptView>();
  for (const concept of concepts) for (const form of concept.forms) lookup.set(form, concept);
  return lookup;
}

/** The "Unbound" chip: groups that no concept holds. */
export function unboundGroups(
  groups: readonly KeywordGroupView[],
  lookup: ReadonlyMap<string, ConceptView>,
): KeywordGroupView[] {
  return groups.filter((group) => !lookup.has(group.normalForm));
}

export interface ConceptTotals {
  readonly groups: readonly KeywordGroupView[];
  readonly labelCount: number;
  readonly sourceCount: number;
}

/** What a concept covers in the groups at hand: its groups, their printed labels, the sources counted once. */
export function conceptTotals(
  concept: ConceptView,
  groups: readonly KeywordGroupView[],
): ConceptTotals {
  const forms = new Set(concept.forms);
  const held = groups.filter((group) => forms.has(group.normalForm));
  const sources = new Set<string>();
  for (const group of held) for (const ref of group.sources) sources.add(ref);
  return {
    groups: held,
    labelCount: held.reduce((count, group) => count + group.labels.length, 0),
    sourceCount: sources.size,
  };
}

/** The label printed by most sources across the groups; ties go to the first group, then alphabetical. */
export function mostFrequentLabel(groups: readonly KeywordGroupView[]): string {
  const counts = new Map<string, number>();
  for (const group of groups)
    for (const { label, sourceCount } of group.labels)
      counts.set(label, (counts.get(label) ?? 0) + sourceCount);
  let best = "";
  let bestCount = -1;
  for (const [label, count] of counts) {
    if (count > bestCount || (count === bestCount && label < best)) {
      best = label;
      bestCount = count;
    }
  }
  return best;
}
