import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";

/** One pickable keyword or preferred term (keyword-picker.js `items`). */
export interface KeywordPickerItem {
  readonly form: string;
  /** What the row shows instead of the form (the mockup's copy for a source is its title). */
  readonly label?: string;
  /** The number on the right of the row; the mockup also passes a text (an author and year) there. */
  readonly count?: number | string;
  /** Other forms the filter matches too. */
  readonly variants?: readonly string[];
  /** A preferred term (a concept): drawn with the layers icon. */
  readonly term?: boolean;
}

/**
 * The mockup's keyword-picker.js: the picked forms as removable chips, a search filter, and the list of items as
 * checkboxes with their count. A row another holder owns is disabled with the holder's name.
 */
export interface KeywordChoiceProps {
  /** Accessible name of the list, e.g. "Keywords in thesis". */
  readonly label: string;
  readonly items: readonly KeywordPickerItem[];
  readonly chosen: readonly string[];
  /** The id of the filter input. */
  readonly filterId: string;
  readonly filterLabel?: string;
  readonly noMatch?: string;
  readonly empty?: string;
  readonly disabled?: boolean;
  /** What already holds the form (the row is disabled); nothing when it is free. */
  takenBy?(form: string): string | undefined;
  /** The note of a disabled row, instead of "in <owner>". */
  takenText?(owner: string): string;
  onChange(chosen: string[]): void;
}

/** The keyword recognition list of a work: what the providers gave, and what the project keeps of it. */
export interface KeywordRecognitionProps {
  readonly labels: readonly string[];
  readonly libraryId?: string;
  readonly sourceId?: string;
  readonly workKey?: string;
  readonly discover?: boolean;
}

export type KeywordPickerProps = KeywordChoiceProps | KeywordRecognitionProps;

/** keyword-picker.js normalize: lower case, no diacritics, dashes as spaces, one space between words. */
export const normalize = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[-–—]/g, " ")
    .replace(/\s+/g, " ");

/** The filter matches the form, the label and every variant, all in normal form. */
export function itemMatches(item: KeywordPickerItem, filter: string): boolean {
  const query = normalize(filter);
  return (
    query === "" ||
    normalize(item.form).includes(query) ||
    (item.label !== undefined && normalize(item.label).includes(query)) ||
    (item.variants ?? []).some((variant) => normalize(variant).includes(query))
  );
}

export function KeywordPicker(props: KeywordPickerProps) {
  return "items" in props ? <ChoicePicker {...props} /> : <RecognitionPicker {...props} />;
}

function ChoicePicker({
  label,
  items,
  chosen,
  filterId,
  filterLabel,
  noMatch,
  empty,
  disabled = false,
  takenBy,
  takenText,
  onChange,
}: KeywordChoiceProps) {
  const { t } = useLingui();
  const [filter, setFilter] = useState("");
  const shown = items.filter((item) => itemMatches(item, filter));
  const nameOf = (form: string) => items.find((item) => item.form === form)?.label ?? form;
  const remove = (form: string) => onChange(chosen.filter((item) => item !== form));
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div (keyword-picker.js); a fieldset would add its own box and legend. */}
      <div className="tag-edit kt-picked" role="group" aria-label={t`Picked: ${label}`}>
        {chosen.length > 0 ? (
          chosen.map((form) => (
            <span className="tag" key={form}>
              {nameOf(form)}
              <button
                className="tag-x"
                type="button"
                aria-label={t`Remove ${nameOf(form)}`}
                disabled={disabled}
                onClick={() => remove(form)}
              >
                <Icon name="x" />
              </button>
            </span>
          ))
        ) : (
          <span className="meta">{empty ?? t`Pick keywords below.`}</span>
        )}
      </div>
      <div className="field kt-pick-filter">
        <Icon name="search" />
        <input
          className="input"
          type="search"
          id={filterId}
          data-autofocus=""
          placeholder={filterLabel ?? t`Filter keywords`}
          aria-label={t`Filter ${label}`}
          aria-disabled={disabled || undefined}
          disabled={disabled}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div (keyword-picker.js); a fieldset would add its own box and legend. */}
      <div className="kt-pick" role="group" aria-label={label}>
        {shown.map((item) => {
          const owner = takenBy?.(item.form);
          return (
            <label
              key={item.form}
              className={owner === undefined ? undefined : "is-taken"}
              title={
                owner === undefined ? undefined : (takenText?.(owner) ?? t`Already in ${owner}`)
              }
            >
              <input
                type="checkbox"
                value={item.form}
                checked={chosen.includes(item.form)}
                disabled={disabled || owner !== undefined}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...chosen, item.form]
                      : chosen.filter((form) => form !== item.form),
                  )
                }
              />
              <span className="kt-li-name">
                {item.term === true && <Icon name="layers" />}
                {item.label ?? item.form}
              </span>
              {owner !== undefined && (
                <span className="meta">{takenText?.(owner) ?? t`in ${owner}`}</span>
              )}
              <span className="kt-count tnum">{item.count}</span>
            </label>
          );
        })}
        {shown.length === 0 && <p className="meta kt-empty">{noMatch ?? t`No keyword matches.`}</p>}
      </div>
    </>
  );
}

function RecognitionPicker({
  labels,
  libraryId,
  sourceId,
  workKey,
  discover = false,
}: KeywordRecognitionProps) {
  const { t } = useLingui();
  const bridge = useBridge();
  const recognition = useRequest("keywords.recognise", labels.length ? { labels } : null);
  const [pressed, setPressed] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const identity = JSON.stringify([labels, libraryId, sourceId, workKey]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: identity represents the complete work and labels
  useEffect(() => {
    setPressed([]);
    setError(undefined);
  }, [identity]);
  useEvent("keywords.changed", recognition.reload);
  // Only the project's own choice is drawn as in the project (ADR-0038 d5): a preferred term does not select its variants.
  const known = new Map(
    (recognition.data?.recognised ?? [])
      .filter((entry) => entry.by === "project")
      .map((entry) => [entry.label, entry]),
  );
  const chosen = pressed.filter((label) => !known.has(label));
  const enabled = libraryId !== undefined;
  const note =
    error ??
    recognition.error ??
    (labels.length === 0
      ? t`The providers gave no keywords for this work.`
      : !enabled
        ? t`Import the work to choose its keywords for the project.`
        : t`Choose the ones that matter to this project. Studying, merging and organising them comes later in Vocabulary.`);
  const add = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await bridge.request("keywords.project.add", {
        labels: chosen.map((label) => ({
          label,
          ...(libraryId === undefined ? {} : { libraryId }),
          ...(sourceId === undefined ? {} : { sourceId }),
          ...(workKey === undefined ? {} : { workKey }),
        })),
      });
      recognition.reload();
      setPressed([]);
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <ul
        className="keywords kw-pick"
        id="kw-list"
        aria-label={discover ? t`Keywords of this work` : t`Keywords`}
      >
        {[...new Set(labels)].map((label) => {
          const match = known.get(label);
          return (
            <li key={label}>
              {match ? (
                <span
                  className="chip chip-selected"
                  title={
                    match.by === "concept"
                      ? t`A concept of the vocabulary: ${match.concept}`
                      : t`In the project’s keywords`
                  }
                >
                  <Icon name="check" />
                  {label}
                </span>
              ) : (
                <button
                  className="chip"
                  type="button"
                  aria-pressed={chosen.includes(label)}
                  disabled={!enabled || busy}
                  title={enabled ? t`Choose for the project’s keywords` : undefined}
                  onClick={() =>
                    setPressed((current) =>
                      current.includes(label)
                        ? current.filter((item) => item !== label)
                        : [...current, label],
                    )
                  }
                >
                  <Icon name="plus" />
                  {label}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="kw-foot">
        <button
          className="btn btn-sm btn-primary"
          type="button"
          id="kw-add"
          disabled={!enabled || chosen.length === 0 || busy}
          onClick={() => void add()}
        >
          {chosen.length
            ? t`${plural(chosen.length, { one: "Add # to project keywords", other: "Add # to project keywords" })}`
            : t`Add to project keywords`}
        </button>
        <span className="meta" id="kw-note">
          {note}
        </span>
      </div>
    </>
  );
}
