import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { FilterField, FilterPanel } from "./FilterPanel";
import { CHOSEN, filterCount, NO_FILTERS, type ReferenceFilters } from "./reference-filters";
import { type Location, nameOf } from "./types";

interface ThemeOption {
  readonly value: string;
  readonly label: string;
}

/** The themes of the libraries shown, asked when the panel opens for the first time. */
function useThemes(libraries: readonly Location[], asked: boolean): readonly ThemeOption[] {
  const bridge = useBridge();
  const [themes, setThemes] = useState<readonly ThemeOption[]>([]);
  const [revision, setRevision] = useState(0);
  useEvent("taxonomy.changed", () => setRevision((value) => value + 1));
  const key = JSON.stringify(libraries.map((library) => [library.id, nameOf(library)]));
  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` asks again after a change
  useEffect(() => {
    if (!asked) return;
    let current = true;
    const scopes = JSON.parse(key) as [string, string][];
    void Promise.all(
      scopes.map(([libraryId, name]) =>
        bridge.request("taxonomy.get", { libraryId }).then(
          ({ themes: found }) =>
            found
              .filter((theme) => !theme.reserved)
              .map((theme) => ({
                value: `${libraryId}/${theme.id}`,
                label: scopes.length > 1 ? `${theme.label} · ${name}` : theme.label,
              })),
          // A library whose folder is away has no themes to offer; the others still do.
          () => [],
        ),
      ),
    ).then((lists) => {
      if (current) setThemes(lists.flat());
    });
    return () => {
      current = false;
    };
  }, [bridge, key, asked, revision]);
  return themes;
}

/** Every filter of the references table behind one button, applied as they are set (library.html `#lib-filter`). */
export function LibraryFilters({
  libraries,
  value,
  chosenKeywords,
  onChange,
  slot,
}: {
  /** The libraries the table shows. */
  libraries: readonly Location[];
  value: ReferenceFilters;
  /** The keywords chosen for the project. */
  chosenKeywords: readonly string[];
  onChange(filters: ReferenceFilters): void;
  slot: HTMLElement | null;
}) {
  const { t } = useLingui();
  const [asked, setAsked] = useState(false);
  const themes = useThemes(
    libraries.filter((library) => library.status === "ok"),
    asked,
  );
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
          <option value="not_indexed">{t`Not searchable yet`}</option>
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
          {chosenKeywords.map((label) => (
            <option key={label} value={label}>
              {label}
            </option>
          ))}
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
        {t`Not enriched`}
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

/** The labels of the keywords and preferred terms chosen for the project, once each, in alphabetical order. */
export function useChosenKeywords(): readonly string[] {
  const list = useRequest("keywords.selection.list", {});
  useEvent("keywords.changed", list.reload);
  useEvent("vocabulary.changed", list.reload);
  const labels = (list.data?.items ?? [])
    .filter((item) => item.kind !== "theme")
    .map((item) => item.label);
  return [...new Set(labels)].sort((a, b) => a.localeCompare(b));
}
