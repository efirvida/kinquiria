import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { FilterField, FilterPanel } from "./FilterPanel";
import {
  CHOSEN,
  type Chosen,
  filterCount,
  NO_FILTERS,
  type ReferenceFilters,
  termValue,
} from "./reference-filters";
import { type Location, nameOf } from "./types";

interface Option {
  readonly value: string;
  readonly label: string;
}

/** What each of the libraries shown offers, asked when the panel opens for the first time and again after `changed`. */
function useOptions(
  libraries: readonly Location[],
  asked: boolean,
  changed: "taxonomy.changed" | "vocabulary.changed",
  read: (bridge: WorkbenchBridge, libraryId: string) => Promise<readonly Option[]>,
): readonly Option[] {
  const bridge = useBridge();
  const [options, setOptions] = useState<readonly Option[]>([]);
  const [revision, setRevision] = useState(0);
  useEvent(changed, () => setRevision((value) => value + 1));
  const key = JSON.stringify(libraries.map((library) => [library.id, nameOf(library)]));
  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` asks again after a change; `read` is one of the two below
  useEffect(() => {
    if (!asked) return;
    let current = true;
    const scopes = JSON.parse(key) as [string, string][];
    void Promise.all(
      scopes.map(([libraryId, name]) =>
        read(bridge, libraryId).then(
          (found) =>
            scopes.length > 1
              ? found.map(({ value, label }) => ({ value, label: `${label} · ${name}` }))
              : found,
          // A library whose folder is away has nothing to offer; the others still do.
          () => [],
        ),
      ),
    ).then((lists) => {
      if (current) setOptions(lists.flat());
    });
    return () => {
      current = false;
    };
  }, [bridge, key, asked, revision]);
  return options;
}

const readThemes: Parameters<typeof useOptions>[3] = async (bridge, libraryId) =>
  (await bridge.request("taxonomy.get", { libraryId })).themes
    .filter((theme) => !theme.reserved)
    .map(({ id, label }) => ({ value: `${libraryId}/${id}`, label }));

const readTerms: Parameters<typeof useOptions>[3] = async (bridge, libraryId) =>
  (await bridge.request("vocabulary.concepts.list", { libraryId })).concepts
    .map(({ id, preferredLabel }) => ({
      value: termValue({ libraryId, id }),
      label: preferredLabel,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

/** Every filter of the references table behind one button, applied as they are set (library.html `#lib-filter`). */
export function LibraryFilters({
  libraries,
  value,
  chosen,
  onChange,
  slot,
}: {
  /** The libraries the table shows. */
  libraries: readonly Location[];
  value: ReferenceFilters;
  /** The keywords and the preferred terms chosen for the project. */
  chosen: Chosen;
  onChange(filters: ReferenceFilters): void;
  slot: HTMLElement | null;
}) {
  const { t } = useLingui();
  const [asked, setAsked] = useState(false);
  const open = libraries.filter((library) => library.status === "ok");
  const themes = useOptions(open, asked, "taxonomy.changed", readThemes);
  const terms = useOptions(open, asked, "vocabulary.changed", readTerms);
  const set = (change: Partial<ReferenceFilters>) => onChange({ ...value, ...change });
  const count = filterCount(value);
  return (
    <FilterPanel
      id="lib-filter"
      icon="filter"
      text={count === 0 ? t`Filters` : t`Filters · ${count}`}
      label={t`Filters`}
      onOpen={() => setAsked(true)}
      slot={slot}
    >
      <div className="lb-field">
        <span>{t`Year`}</span>
        <span className="lb-range">
          <input
            className="input"
            id="f-from"
            inputMode="numeric"
            aria-label={t`From year`}
            value={value.from}
            onChange={(event) => set({ from: event.target.value })}
          />
          <span aria-hidden="true">–</span>
          <input
            className="input"
            id="f-to"
            inputMode="numeric"
            aria-label={t`To year`}
            value={value.to}
            onChange={(event) => set({ to: event.target.value })}
          />
        </span>
      </div>
      <FilterField label={t`Text`} htmlFor="f-text">
        <select
          className="select"
          id="f-text"
          value={value.text}
          onChange={(event) => set({ text: event.target.value as ReferenceFilters["text"] })}
        >
          <option value="">{t`Any`}</option>
          <option value="full_text">{t`Full text`}</option>
          <option value="abstract_only">{t`Abstract only`}</option>
          <option value="not_indexed">{t`Title only`}</option>
        </select>
      </FilterField>
      <FilterField label={t`Keyword`} htmlFor="f-keyword">
        <select
          className="select"
          id="f-keyword"
          value={value.keyword}
          onChange={(event) => set({ keyword: event.target.value })}
        >
          <option value="">{t`Any`}</option>
          <option value={CHOSEN}>{t`Chosen for this project`}</option>
          {terms.length > 0 && (
            <optgroup label={t`Preferred terms, with their variants`}>
              {terms.map((term) => (
                <option key={term.value} value={term.value}>
                  {term.label}
                </option>
              ))}
            </optgroup>
          )}
          {chosen.keywords.length > 0 && (
            <optgroup label={t`Keywords chosen for this project`}>
              {chosen.keywords.map((label) => (
                <option key={label} value={label}>
                  {label}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </FilterField>
      <FilterField label={t`Theme`} htmlFor="f-theme">
        <select
          className="select"
          id="f-theme"
          value={value.theme}
          onChange={(event) => set({ theme: event.target.value })}
        >
          <option value="">{t`Any`}</option>
          {themes.map((theme) => (
            <option key={theme.value} value={theme.value}>
              {theme.label}
            </option>
          ))}
        </select>
      </FilterField>
      <FilterField
        label={t({ message: "Reading", context: "what is to read and what was read" })}
        htmlFor="f-reading"
      >
        <select
          className="select"
          id="f-reading"
          value={value.reading}
          onChange={(event) => set({ reading: event.target.value as ReferenceFilters["reading"] })}
        >
          <option value="">{t`Any`}</option>
          <option value="to_read">{t`To read`}</option>
          <option value="read">{t({ message: "Read", context: "a work that was read" })}</option>
        </select>
      </FilterField>
      <label className="lb-check">
        <input
          type="checkbox"
          id="f-claims"
          checked={value.claims}
          onChange={(event) => set({ claims: event.target.checked })}
        />
        {t`Used in a claim`}
      </label>
      <label className="lb-check">
        <input
          type="checkbox"
          id="f-retracted"
          checked={value.retracted}
          onChange={(event) => set({ retracted: event.target.checked })}
        />
        {t`Retracted, or reported as retracted`}
      </label>
      <label className="lb-check">
        <input
          type="checkbox"
          id="f-lacks"
          checked={value.notEnriched}
          onChange={(event) => set({ notEnriched: event.target.checked })}
        />
        {t`Details not completed`}
      </label>
      <button
        className="btn btn-sm btn-ghost"
        type="button"
        id="f-clear"
        onClick={() => onChange(NO_FILTERS)}
      >
        {t`Clear filters`}
      </button>
    </FilterPanel>
  );
}

/** What is chosen for the project: its keywords, once each in alphabetical order, and its preferred terms. */
export function useChosen(): Chosen {
  const list = useRequest("keywords.selection.list", {});
  useEvent("keywords.changed", list.reload);
  useEvent("vocabulary.changed", list.reload);
  const items = list.data?.items ?? [];
  const labels = items.filter((item) => item.kind === "keyword").map((item) => item.label);
  return {
    keywords: [...new Set(labels)].sort((a, b) => a.localeCompare(b)),
    terms: items
      .filter((item) => item.kind === "term")
      .map(({ libraryId, id }) => ({ libraryId, id })),
  };
}
