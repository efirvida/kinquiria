import { Trans, useLingui } from "@lingui/react/macro";
import { useId } from "react";
import { Icon } from "../../ui/Icon";
import { PanelButton } from "../../ui/PanelButton";
import { plainWords } from "../../ui/plain-words.ts";
import {
  filtersOn,
  NO_FILTER,
  type NoteEntry,
  type NoteFilter,
  shownNotes,
  tagCounts,
} from "./note-list";
import { kindOf, type TagSuggestions } from "./note-tags";

/** The filters of the notes (notes.html #filter); the list and the graph obey the same. */
export function NotesFilters({
  notes,
  suggestions,
  filter,
  onFilter,
}: {
  notes: readonly NoteEntry[];
  suggestions: TagSuggestions;
  filter: NoteFilter;
  onFilter(filter: NoteFilter): void;
}) {
  const { t } = useLingui();
  const id = useId();
  const on = filtersOn(filter);
  const field = <Value extends string>(
    name: string,
    label: string,
    value: Value,
    options: readonly (readonly [Value, string])[],
    change: (value: Value) => void,
  ) => (
    <>
      <label className="field-label" htmlFor={`${id}-${name}`}>
        {label}
      </label>
      <select
        className="select"
        id={`${id}-${name}`}
        value={value}
        onChange={(event) => change(event.target.value as Value)}
      >
        {options.map(([key, words]) => (
          <option key={key} value={key}>
            {words}
          </option>
        ))}
      </select>
    </>
  );
  const counts = tagCounts(shownNotes(notes, NO_FILTER, "when"));
  const options = (kind: "vocabulary" | "free") =>
    counts
      .filter(({ label }) => kindOf(label, suggestions) === kind)
      .map(({ label, count }) => {
        const form = plainWords(label);
        return (
          <label className="notes-tag-option" key={form}>
            <input
              type="checkbox"
              checked={filter.tags.has(form)}
              onChange={(event) => {
                const tags = new Set(filter.tags);
                if (event.target.checked) tags.add(form);
                else tags.delete(form);
                onFilter({ ...filter, tags });
              }}
            />
            <span>{label}</span>
            <span className="tnum muted">{count}</span>
          </label>
        );
      });
  const own = options("free");
  return (
    <PanelButton
      id="notes-filter"
      className="notes-filter-panel"
      label={t`Filters`}
      button={
        <>
          <Icon name="filter" />
          <span>{on === 0 ? t`Filters` : t`Filters · ${on}`}</span>
        </>
      }
    >
      <h2 className="section-label" id={`${id}-tags`}>
        <Trans>Tags</Trans>
      </h2>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group (docs/design/mockups/notes.html) */}
      <div className="notes-tag-options" role="group" aria-labelledby={`${id}-tags`}>
        {options("vocabulary")}
        {own.length > 0 && (
          <p className="notes-tag-own">
            <Trans>Your own tags</Trans>
          </p>
        )}
        {own}
      </div>
      {field(
        "kind",
        t`Belongs to`,
        filter.kind,
        [
          ["", t`Anything`],
          ["source", t`A source`],
          ["cell", t`A notebook cell`],
          ["free", t`Nothing in particular`],
        ],
        (kind) => onFilter({ ...filter, kind }),
      )}
      {field(
        "by",
        t`Written by`,
        filter.by,
        [
          ["", t`Anyone`],
          ["person", t`You`],
          ["agent", t`The agent`],
        ],
        (by) => onFilter({ ...filter, by }),
      )}
      {field(
        "when",
        t`Updated`,
        filter.when,
        [
          ["any", t`Any time`],
          ["today", t`Today`],
          ["week", t`This week`],
          ["month", t`This month`],
        ],
        (when) => onFilter({ ...filter, when }),
      )}
      <button
        className="btn btn-ghost btn-sm"
        type="button"
        onClick={() => onFilter({ ...NO_FILTER, text: filter.text })}
      >
        <Trans>Clear filters</Trans>
      </button>
    </PanelButton>
  );
}
