import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { goNewKeyword } from "../../route";
import { Icon, type IconName } from "../../ui/Icon";
import { MenuPanel, PanelItem } from "../../ui/MenuPanel";
import { suggestFor } from "../library/keyword-suggest";
import {
  addConcept,
  addLeaveOut,
  addTerm,
  dropGroup,
  type Expansion,
  type Field,
  fieldOf,
  flipJoin,
  type Group,
  removeTerm,
  replaceTerm,
  SUGGESTED,
  sentBy,
  setWord,
  type Term,
  toggleNot,
  typedTerm,
  wordsOf,
} from "./query";
import type { Build } from "./useBuild";
import type { SearchVocabulary } from "./useSearchVocabulary";

/** The icon of what the vocabulary knows; a word that is not in it has none. */
export const KIND_ICON: Partial<Record<Term["kind"], IconName>> = {
  theme: "list-tree",
  concept: "layers",
  keyword: "tag",
};

/** Where a word can be searched, first the usual one. */
function useFields(): readonly { readonly field: Field | undefined; readonly label: string }[] {
  const { t } = useLingui();
  return [
    { field: undefined, label: t`Title and abstract` },
    { field: "title", label: t`Title only` },
    { field: "abstract", label: t`Abstract only` },
    { field: "author", label: t`Author` },
  ];
}

const Separator = () => (
  // biome-ignore lint/a11y/useSemanticElements: the mockup draws a div
  <div className="menu-sep" role="separator" />
);

/** One term of a concept, with the menu of what can be done to it. */
function TermChip({
  term,
  not,
  icon,
  expansion,
  known,
  onTerm,
  onMove,
  onRemove,
}: {
  term: Term;
  /** It is in the row that leaves out. */
  not: boolean;
  icon: IconName | undefined;
  expansion: Expansion;
  /** It is in the person's vocabulary. */
  known: boolean;
  onTerm(term: Term): void;
  onMove(): void;
  onRemove(): void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const fields = useFields();
  const field = fieldOf(term);
  const words = wordsOf(term, expansion);
  const sent = sentBy(term, expansion);
  const { name } = term;
  const close = (back: boolean) => {
    setOpen(false);
    if (back) button.current?.focus();
  };
  const where = fields.find((item) => item.field === field)?.label ?? "";
  return (
    <span className="menu-anchor" ref={anchor}>
      <button
        className="chip"
        type="button"
        ref={button}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {icon !== undefined && <Icon name={icon} size="sm" />}
        {name}
        {field !== undefined ? (
          <>
            {" "}
            <span className="meta">{where.toLocaleLowerCase()}</span>
          </>
        ) : (
          (term.kind === "theme" || words.length > 1) && (
            <>
              {" "}
              <span className="meta" title={sent.join(", ")}>
                {t`${plural(sent.length, { one: "# word", other: "# words" })}`}
              </span>
            </>
          )
        )}
        <Icon name="chevron-down" size="sm" />
      </button>
      {open && (
        <MenuPanel
          label={t`Options of ${name}`}
          anchor={anchor}
          className="qb-menu"
          onClose={close}
        >
          {words.length > 1 && (
            <>
              <p className="menu-label">
                <Trans>Words it searches</Trans>
              </p>
              <div className="qb-words">
                {words.map((word) => (
                  <label className="save-watch" key={word}>
                    <input
                      type="checkbox"
                      checked={sent.includes(word)}
                      onChange={(event) =>
                        onTerm(setWord(term, word, event.currentTarget.checked, expansion))
                      }
                    />{" "}
                    {word}
                  </label>
                ))}
              </div>
              <Separator />
            </>
          )}
          {term.kind !== "theme" && (
            <>
              {fields.map((item) => (
                <PanelItem
                  key={item.label}
                  end={item.field === field ? t`now` : ""}
                  onChoose={() => {
                    onTerm({ name, kind: item.field ?? "free" });
                    close(true);
                  }}
                >
                  {item.label}
                </PanelItem>
              ))}
              <Separator />
            </>
          )}
          {!known && field === undefined && (
            <PanelItem onChoose={() => goNewKeyword(name)}>{t`Add it to my vocabulary…`}</PanelItem>
          )}
          <PanelItem onChoose={onMove}>{not ? t`Search for it` : t`Leave it out`}</PanelItem>
          <PanelItem onChoose={onRemove}>{t`Remove`}</PanelItem>
        </MenuPanel>
      )}
    </span>
  );
}

/** The field at the end of a concept: what the vocabulary has under what is typed, and the text as typed. */
function NewTerm({
  row,
  name,
  empty,
  focus,
  vocabulary,
  onAdd,
}: {
  row: number;
  /** "Concept 2" or "Leave out". */
  name: string;
  empty: boolean;
  /** The row was just made: the caret goes to it. */
  focus: boolean;
  vocabulary: SearchVocabulary;
  onAdd(term: Term): void;
}) {
  const { t } = useLingui();
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focus) input.current?.focus();
  }, [focus]);
  const fields = useFields();
  const typed = value.trim();
  const shown =
    open && typed !== ""
      ? suggestFor(vocabulary.candidates, typed, { held: [], cap: SUGGESTED }).shown
      : [];
  const kinds: Partial<Record<Term["kind"], string>> = {
    theme: t`Theme`,
    concept: t`Preferred term`,
    keyword: t`Keyword`,
    author: t`Author`,
  };
  const add = (term: Term) => {
    onAdd(term);
    setValue("");
    setOpen(false);
    input.current?.focus();
  };
  return (
    <span className="menu-anchor qb-new" ref={anchor}>
      <input
        className="input"
        type="text"
        ref={input}
        data-new={row}
        autoComplete="off"
        aria-label={t`Add a term to ${name}`}
        placeholder={empty ? t`Word, phrase, theme or author` : t`or…`}
        value={value}
        onChange={(event) => {
          setValue(event.currentTarget.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || typed === "") return;
          event.preventDefault();
          add(typedTerm(typed, vocabulary.lookup));
        }}
      />
      {open && typed !== "" && (
        <MenuPanel
          label={t`Suggestions`}
          anchor={anchor}
          className="qb-menu"
          takesFocus={false}
          onClose={(back) => {
            setOpen(false);
            if (back) input.current?.focus();
          }}
        >
          {shown.map(({ form, term }) => (
            <PanelItem
              key={`${term.kind}:${form}`}
              end={kinds[term.kind]}
              onChoose={() => add(term)}
            >
              {form}
            </PanelItem>
          ))}
          {shown.length > 0 && <Separator />}
          {fields.map(({ field, label }) => (
            <PanelItem
              key={label}
              end={label.toLocaleLowerCase()}
              onChoose={() => add({ name: typed.replaceAll('"', ""), kind: field ?? "free" })}
            >
              “{typed}”
            </PanelItem>
          ))}
        </MenuPanel>
      )}
    </span>
  );
}

/** *Build a search*: concepts joined by and / or, what is left out, and the same search as text. */
export function Builder({
  build,
  vocabulary,
  say,
}: {
  build: Build;
  vocabulary: SearchVocabulary;
  /** Which sources cannot run it, or why it cannot be read. */
  say: ReactNode;
}) {
  const { t } = useLingui();
  const { groups, change, expansion } = build;
  const [fresh, setFresh] = useState<number>();
  const [folded, setFolded] = useState(true);
  // Closed, nothing would say what runs when the rows cannot show it, or why it does not.
  const open = !folded || build.nested || build.bad;
  const name = (group: Group, row: number) =>
    group.not
      ? t`Leave out`
      : t`Concept ${groups.slice(0, row + 1).filter((item) => !item.not).length}`;
  const words = { AND: t`and`, OR: t`or` };
  /** What had the focus is gone with its term or row: it goes to the field nearest to it. */
  const changeAt = (row: number, next: readonly Group[]) => {
    change(next);
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(`#qb [data-new="${Math.min(row, next.length - 1)}"]`)
        ?.focus(),
    );
  };
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup is a div with role group */}
      <div
        className={`qb${build.nested ? " is-off" : ""}`}
        id="qb"
        role="group"
        aria-label={t`Terms of the search`}
        inert={build.nested}
      >
        {groups.map((group, row) => {
          const label = name(group, row);
          const joined = words[group.join];
          return (
            // biome-ignore lint/a11y/useSemanticElements: the mockup is a div with role group
            <div
              className="qb-row"
              role="group"
              aria-label={label}
              // biome-ignore lint/suspicious/noArrayIndexKey: a row is its place in the search
              key={row}
            >
              {group.not ? (
                <span className="qb-join is-not">
                  <Trans>not</Trans>
                </span>
              ) : row === 0 ? (
                <span className="qb-join" />
              ) : (
                <button
                  className="qb-join"
                  type="button"
                  title={t`Change between and / or`}
                  aria-label={t`Joined with ${joined}. Change`}
                  onClick={() => change(flipJoin(groups, row))}
                >
                  {joined}
                </button>
              )}
              <div className="qb-terms">
                {group.terms.map((term, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the same word can be in a row twice
                  <span key={`${index}:${term.name}`} style={{ display: "contents" }}>
                    {index > 0 && <span className="meta">{words.OR}</span>}
                    <TermChip
                      term={term}
                      not={group.not}
                      icon={
                        KIND_ICON[term.kind] ??
                        KIND_ICON[vocabulary.lookup.entry(term.name)?.kind ?? "free"]
                      }
                      known={
                        term.kind === "theme" || vocabulary.lookup.entry(term.name) !== undefined
                      }
                      expansion={expansion}
                      onTerm={(next) => change(replaceTerm(groups, row, index, next))}
                      onMove={() => changeAt(row, toggleNot(groups, row, index))}
                      onRemove={() => changeAt(row, removeTerm(groups, row, index))}
                    />
                  </span>
                ))}
                <NewTerm
                  row={row}
                  name={label}
                  empty={group.terms.length === 0}
                  focus={fresh === row}
                  vocabulary={vocabulary}
                  onAdd={(term) => change(addTerm(groups, row, term))}
                />
              </div>
              <button
                className="btn btn-ghost btn-icon btn-sm"
                type="button"
                aria-label={t`Remove ${label}`}
                title={t`Remove`}
                onClick={() => changeAt(row, dropGroup(groups, row))}
              >
                <Icon name="x" />
              </button>
            </div>
          );
        })}
      </div>
      <div className="qb-foot">
        <button
          className="btn btn-sm"
          type="button"
          id="qb-add"
          onClick={() => {
            const next = addConcept(groups);
            change(next.groups);
            setFresh(next.at);
          }}
        >
          <Icon name="plus" />
          <Trans>Add a concept</Trans>
        </button>
        <button
          className="btn btn-sm"
          type="button"
          id="qb-not"
          onClick={() => {
            // There is one row of what is left out: the second press goes to it.
            const row = groups.findIndex((group) => group.not);
            if (row < 0) {
              change(addLeaveOut(groups));
              setFresh(groups.length);
            } else document.querySelector<HTMLInputElement>(`.qb [data-new="${row}"]`)?.focus();
          }}
        >
          <Icon name="ban" />
          <Trans>Leave out…</Trans>
        </button>
        <span className="grow" />
        <label className="save-watch">
          <input
            type="checkbox"
            id="qb-syn"
            checked={build.synonyms}
            onChange={(event) => build.setSynonyms(event.currentTarget.checked)}
          />{" "}
          <Trans>Add the synonyms of my vocabulary</Trans>
        </label>
      </div>
      <div className="qb-text">
        <details
          className="ref-fold"
          id="qb-fold"
          open={open}
          onToggle={(event) => {
            const { currentTarget } = event;
            if (!currentTarget.open && (build.nested || build.bad)) currentTarget.open = true;
            else setFolded(!currentTarget.open);
          }}
        >
          <summary>
            <Icon name="chevron-right" size="sm" className="twisty" />
            <span className="label">
              <Trans>Write it as text</Trans>
            </span>
          </summary>
          <textarea
            className="textarea"
            id="qb-q"
            rows={4}
            spellCheck={false}
            aria-label={t`The search as text`}
            aria-describedby="qb-say"
            value={build.text}
            onChange={(event) => build.write(event.currentTarget.value)}
          />
        </details>
        <p className={`meta${build.bad ? " is-bad" : ""}`} id="qb-say" role="status">
          {say}
        </p>
      </div>
    </>
  );
}
