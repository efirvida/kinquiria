/** What Taxonomy and the page of a theme share (docs/design/mockups/theme-parts.js): the references of a theme, and the dialogs. */
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import type { BuildTerm } from "../../route";
import { isoDay } from "../../ui/day";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { ShowMore } from "../../ui/ShowMore";
import { KeywordPicker, type KeywordPickerItem } from "./KeywordPicker";
import { rowOfEntry } from "./keyword-group-list";
import { ReferenceModal } from "./ReferenceModal";
import { type AssignmentRow, authorYear, whyHere } from "./taxonomy-editor";
import {
  askThemes,
  type Change,
  historyLine,
  type TaxonomyView,
  type ThemeView,
} from "./theme-tree";
import { isReadOnly, type Location, nameOf } from "./types";
import type { Vocabulary } from "./useVocabulary";
import { Choice, QueueLink, useSay, VocabularyDialog } from "./vocabulary-ui";

/** The taxonomy of one library, kept up to date. `libraryId` undefined: the project's destination library; null: nothing yet. */
export function useTaxonomyView(path: readonly Location[], libraryId: string | null | undefined) {
  const { t } = useLingui();
  const request = useRequest(
    "taxonomy.get",
    libraryId === null ? null : libraryId === undefined ? {} : { libraryId },
  );
  useEvent("taxonomy.changed", request.reload);
  useEvent("vocabulary.changed", request.reload);
  // The Project column says what the project chose and cites.
  useEvent("keywords.changed", request.reload);
  useEvent("project.changed", request.reload);
  const view: TaxonomyView | undefined =
    typeof libraryId === "string" && request.data?.libraryId !== libraryId
      ? undefined
      : request.data;
  const location = path.find((item) => item.id === view?.libraryId);
  return {
    view,
    error: view === undefined ? request.error : undefined,
    readOnly:
      location !== undefined && isReadOnly(location)
        ? t`${nameOf(location)} is read-only`
        : undefined,
  };
}

/** The references of one theme; undefined until the answer for this theme arrives. */
export function useAssignments(libraryId: string | undefined, themeId: string | undefined) {
  const request = useRequest(
    "taxonomy.theme.assignments",
    themeId === undefined ? null : { themeId, ...(libraryId === undefined ? {} : { libraryId }) },
  );
  useEvent("taxonomy.changed", request.reload);
  return request.data?.themeId === themeId ? request.data : undefined;
}

/** How many open problems the works of each theme of a library state, of those a person kept. */
export function useThemeProblems(libraryId: string | undefined): ReadonlyMap<string, number> {
  const request = useRequest("problems.list", libraryId === undefined ? null : {});
  useEvent("ledger.changed", request.reload);
  useEvent("taxonomy.changed", request.reload);
  return useMemo(() => {
    const counts = new Map<string, number>();
    for (const { proposed, themes } of request.data?.problems ?? [])
      if (!proposed)
        for (const theme of themes)
          if (theme.libraryId === libraryId) counts.set(theme.id, (counts.get(theme.id) ?? 0) + 1);
    return counts;
  }, [request.data, libraryId]);
}

/** Takes back the last changes of the person: every message of these pages offers it. */
export function useUndo(libraryId: string | undefined) {
  const bridge = useBridge();
  return (changes = 1) =>
    () =>
      bridge.request("taxonomy.undo", {
        changes,
        ...(libraryId === undefined ? {} : { libraryId }),
      });
}

/** What a theme searches in Discover: its keywords and those of the themes below it (ADR-0074 decision 2). */
export function themeBuildTerm(
  theme: ThemeView,
  themes: readonly ThemeView[],
  vocabulary: Vocabulary,
): BuildTerm {
  const members = new Set<string>();
  const synonyms = new Set<string>();
  const add = (of: ThemeView) => {
    for (const { entry, label } of of.includeForms) {
      const row = rowOfEntry(vocabulary.rows, entry);
      // The preferred term, or the keyword as the sources print it: the theme can hold only its normal form.
      members.add(row?.label ?? label);
      for (const member of row?.members ?? []) synonyms.add(member.label);
    }
    for (const child of themes) if (child.parentId === of.id) add(child);
  };
  add(theme);
  return { name: theme.label, kind: "theme", members: [...members], labels: [...synonyms] };
}

/** The three places that always exist, in the words of the mockup; the server's ids are not for the person. */
export function useFixedName() {
  const { t } = useLingui();
  return (theme: ThemeView): string =>
    ({ none: t`None of the themes`, other: t`Another subject`, unclear: t`Unclear` })[theme.id] ??
    theme.label;
}

/** A list of references with Confirm and Move… on each row. */
export function ThemeReferences({
  theme,
  view,
  rows,
  state,
  limit = 5,
  readOnly,
}: {
  theme: ThemeView;
  view: TaxonomyView;
  rows: readonly AssignmentRow[];
  state: AssignmentRow["state"];
  limit?: number;
  readOnly: string | undefined;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { say, fail } = useSay();
  const undo = useUndo(view.libraryId);
  const list = useRef<HTMLUListElement>(null);
  const [all, setAll] = useState(false);
  const [reference, setReference] = useState<string>();
  const [moving, setMoving] = useState<AssignmentRow>();
  const items = rows.filter((row) => row.state === state);
  const shown = all ? items : items.slice(0, limit);
  const id = `as-${state}`;
  // The next Confirm takes the focus once the confirmed row has left the list.
  const next = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list changed
  useEffect(() => {
    if (!next.current) return;
    next.current = false;
    list.current?.querySelector<HTMLElement>('[data-do="confirm"]')?.focus();
  }, [items.length]);
  const confirm = async (row: AssignmentRow) => {
    try {
      await bridge.request("taxonomy.assign.confirm", {
        sourceRef: row.sourceRef,
        themeId: theme.id,
        ...(view.libraryId === undefined ? {} : { libraryId: view.libraryId }),
      });
      next.current = true;
      say(t`Confirmed in ${theme.label}: ${row.title}`, undo());
    } catch (error) {
      fail(error);
    }
  };
  const confirmAll = async () => {
    let done = 0;
    try {
      for (const { sourceRef } of items) {
        await bridge.request("taxonomy.assign.confirm", {
          sourceRef,
          themeId: theme.id,
          ...(view.libraryId === undefined ? {} : { libraryId: view.libraryId }),
        });
        done++;
      }
    } catch (error) {
      fail(error);
    }
    if (done > 0)
      say(
        t`${plural(done, { one: "# reference confirmed", other: "# references confirmed" })} in ${theme.label}`,
        undo(done),
      );
  };
  return (
    <div id={state === "proposed" ? "th-due" : "th-confirmed"}>
      {items.length === 0 ? (
        <p className="ref-line">
          {state === "proposed" ? <Trans>None to confirm.</Trans> : <Trans>None yet.</Trans>}
        </p>
      ) : (
        <ul className="as-list" id={id} ref={list}>
          {shown.map((row, at) => (
            <li className={at === 0 ? "as-row is-first" : "as-row"} key={row.sourceRef}>
              <div className="as-main">
                <button
                  className="as-title"
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => setReference(row.sourceRef)}
                >
                  {row.title}
                </button>
                <span className="meta">{whyHere(row)}</span>
              </div>
              {readOnly === undefined && (
                <div className="as-actions">
                  {state === "proposed" && (
                    <button
                      className="btn btn-sm"
                      type="button"
                      data-do="confirm"
                      aria-label={t`Confirm ${row.title}`}
                      onClick={() => void confirm(row)}
                    >
                      <Icon name="check" />
                      <Trans>Confirm</Trans>
                    </button>
                  )}
                  <button
                    className="btn btn-sm btn-ghost"
                    type="button"
                    data-do="move"
                    aria-haspopup="dialog"
                    aria-label={t`Move… ${row.title}`}
                    onClick={() => setMoving(row)}
                  >
                    <Trans>Move…</Trans>
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <ShowMore
        expanded={all}
        controls={id}
        collapsedLabel={t`Show all ${items.length}`}
        expandedLabel={t`Show fewer`}
        hidden={items.length <= limit}
        onToggle={() => setAll(!all)}
      />
      {state === "proposed" && items.length > 1 && readOnly === undefined && (
        <button
          className="btn btn-ghost btn-sm"
          type="button"
          data-do="confirm-all"
          onClick={() => void confirmAll()}
        >
          <Icon name="check" />
          <Trans>Confirm all {items.length}</Trans>
        </button>
      )}
      {reference !== undefined && (
        <ReferenceModal qualifiedRef={reference} onClose={() => setReference(undefined)} />
      )}
      {moving !== undefined && (
        <MoveReference
          row={moving}
          theme={theme}
          view={view}
          onClose={() => setMoving(undefined)}
        />
      )}
    </div>
  );
}

/** Moves one reference to another theme, or out of the themes; it becomes confirmed there. */
function MoveReference({
  row,
  theme,
  view,
  onClose,
}: {
  row: AssignmentRow;
  theme: ThemeView;
  view: TaxonomyView;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { say } = useSay();
  const undo = useUndo(view.libraryId);
  const fixedName = useFixedName();
  const others = view.themes.filter((item) => !item.reserved && item.id !== theme.id);
  const fixed = view.themes.filter((item) => item.reserved);
  const [to, setTo] = useState((others[0] ?? fixed[0])?.id ?? "");
  const target = view.themes.find((item) => item.id === to);
  const cite = authorYear(row.firstAuthor, row.year);
  const name = cite === "" ? row.title : `${row.title}, ${cite}`;
  return (
    <VocabularyDialog
      title={t`Move to another theme`}
      note={t`${name}. It becomes confirmed there.`}
      ok={t`Move`}
      onClose={onClose}
      onOk={async () => {
        await bridge.request("taxonomy.assign.override", {
          sourceRef: row.sourceRef,
          themeId: to,
          fromThemeId: theme.id,
          ...(view.libraryId === undefined ? {} : { libraryId: view.libraryId }),
        });
        const place = target === undefined ? to : fixedName(target);
        say(t`Moved to ${place}: ${row.title}`, undo());
      }}
    >
      <div className="dialog-field">
        <label className="field-label" htmlFor="tp-to">
          <Trans>Theme</Trans>
        </label>
        <select
          className="select"
          id="tp-to"
          data-autofocus
          value={to}
          onChange={(event) => setTo(event.currentTarget.value)}
        >
          {others.length > 0 && (
            <optgroup label={t`Themes`}>
              {others.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label={t`Not in a theme`}>
            {fixed.map((item) => (
              <option key={item.id} value={item.id}>
                {fixedName(item)}
              </option>
            ))}
          </optgroup>
        </select>
      </div>
    </VocabularyDialog>
  );
}

/** Adds references of the library to a theme by hand; they become confirmed. */
export function AddReferences({
  theme,
  view,
  vocabulary,
  rows,
  onClose,
}: {
  theme: ThemeView;
  view: TaxonomyView;
  vocabulary: Vocabulary;
  /** What the theme holds now. */
  rows: readonly AssignmentRow[];
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { say } = useSay();
  const undo = useUndo(view.libraryId);
  const [chosen, setChosen] = useState<string[]>([]);
  const here = useMemo(
    () => new Set(rows.filter((row) => row.state === "confirmed").map((row) => row.sourceRef)),
    [rows],
  );
  const { sources } = vocabulary;
  const items = useMemo<KeywordPickerItem[]>(
    () =>
      (sources ?? []).map((row) => ({
        form: row.qualifiedRef,
        label: row.title,
        count: authorYear(row.firstAuthor, row.year),
      })),
    [sources],
  );
  return (
    <VocabularyDialog
      title={t`Add references`}
      note={t`To ${theme.label}. They become confirmed.`}
      ok={chosen.length === 0 ? t`Add` : t`Add ${chosen.length}`}
      disabled={chosen.length === 0}
      onClose={onClose}
      onOk={async () => {
        let added = 0;
        try {
          for (const ref of chosen)
            if (
              (
                await bridge.request("taxonomy.assign.add", {
                  ref,
                  themeId: theme.id,
                  ...(view.libraryId === undefined ? {} : { libraryId: view.libraryId }),
                })
              ).added
            )
              added++;
        } finally {
          if (added > 0)
            say(
              t`${plural(added, { one: "# reference", other: "# references" })} added to ${theme.label}.`,
              undo(added),
            );
        }
      }}
    >
      <div className="th-picker" id="tp-picker">
        {sources === undefined ? (
          <p className="ref-line">{vocabulary.error ?? t`Loading references…`}</p>
        ) : (
          <KeywordPicker
            label={t`References of the library`}
            items={items}
            chosen={chosen}
            filterId="tp-picker-filter"
            filterLabel={t`Filter references`}
            noMatch={t`No reference matches.`}
            empty={t`Pick the references to add.`}
            takenBy={(form) => (here.has(form) ? t`here` : undefined)}
            takenText={() => t`Already here`}
            onChange={setChosen}
          />
        )}
      </div>
    </VocabularyDialog>
  );
}

/** Says what deleting a theme does, then deletes it. */
export function DeleteTheme({
  theme,
  view,
  onClose,
}: {
  theme: ThemeView;
  view: TaxonomyView;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { say } = useSay();
  const undo = useUndo(view.libraryId);
  const params = {
    themeId: theme.id,
    ...(view.libraryId === undefined ? {} : { libraryId: view.libraryId }),
  };
  const { data, error } = useRequest("taxonomy.theme.delete.preview", params);
  return (
    <VocabularyDialog
      title={t`Delete ${theme.label}?`}
      ok={t`Delete theme`}
      danger
      disabled={data === undefined}
      onClose={onClose}
      onOk={async () => {
        await bridge.request("taxonomy.theme.delete", params);
        say(t`${theme.label} deleted.`, undo());
      }}
    >
      <ul className="dialog-list">
        {error !== undefined && <li>{error}</li>}
        {data !== undefined && (
          <>
            {data.confirmed > 0 && (
              <li>
                <Icon name="user" />
                {t`${plural(data.confirmed, { one: "# confirmed reference goes to Not sorted yet", other: "# confirmed references go to Not sorted yet" })}`}
              </li>
            )}
            {data.proposed > 0 && (
              <li>
                <Icon name="sparkle" />
                {t`${plural(data.proposed, { one: "# suggestion is withdrawn", other: "# suggestions are withdrawn" })}`}
              </li>
            )}
            {data.children > 0 && (
              <li>
                <Icon name="list-tree" />
                {t`${plural(data.children, { one: "# theme below it moves to the top level", other: "# themes below it move to the top level" })}`}
              </li>
            )}
            {data.confirmed + data.proposed + data.children === 0 && (
              <li>
                <Icon name="info" />
                <Trans>It has no references; nothing else changes</Trans>
              </li>
            )}
          </>
        )}
      </ul>
    </VocabularyDialog>
  );
}

/** The agent looks for groups of references that no theme covers. */
export function SuggestThemes({ view, onClose }: { view: TaxonomyView; onClose(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { sayAsked } = useSay();
  const { sources, notClassified, notRun } = view.summary;
  const left = notClassified + notRun;
  const [which, setWhich] = useState<"left" | "all">(left > 0 ? "left" : "all");
  return (
    <VocabularyDialog
      title={t`Suggest themes`}
      ok={t`Start`}
      note={t`The agent looks for groups of references that no theme covers. Its suggestions wait in Suggested keywords until you accept them.`}
      onClose={onClose}
      onOk={async () => {
        const outcome = await askThemes((params) => bridge.request("taxonomy.themes.ask", params), {
          ...(view.libraryId === undefined ? {} : { libraryId: view.libraryId }),
          ...(which === "left" ? { withoutTheme: true } : {}),
        });
        if (outcome.state !== "started") throw new Error(outcome.reason);
        sayAsked(
          <Trans>
            The agent is reading your keywords and a sample of references. Its themes will wait in{" "}
            <QueueLink />.
          </Trans>,
          outcome.taskId,
        );
      }}
    >
      <div className="choices" role="radiogroup" aria-label={t`Which references`}>
        {left > 0 && (
          <Choice
            name="scope"
            title={t`${plural(left, { one: "# reference without a theme", other: "# references without a theme" })}`}
            text={t`${notClassified} not sorted yet and ${notRun} not looked at.`}
            checked={which === "left"}
            onChoose={() => setWhich("left")}
          />
        )}
        <Choice
          name="scope"
          title={t`${plural(sources, { one: "The only reference", other: "All # references" })}`}
          text={t`It can also suggest to split a large theme.`}
          checked={which === "all"}
          onChoose={() => setWhich("all")}
        />
      </div>
    </VocabularyDialog>
  );
}

/** A short dialog to read: one Close button. */
export function ReadDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose(): void;
  children: ReactNode;
}) {
  return createPortal(
    <Modal title={title} className="kt-editor vt-dialog" onCancel={onClose}>
      {children}
      <div className="dialog-actions">
        <button className="btn btn-primary" type="button" data-autofocus onClick={onClose}>
          <Trans>Close</Trans>
        </button>
      </div>
    </Modal>,
    document.body,
  );
}

/** What changed and when; `named`, each line says its theme. The title of the date says who. */
export function ChangeList({
  changes,
  themes,
  named = false,
}: {
  changes: readonly Change[];
  themes: readonly ThemeView[];
  named?: boolean;
}) {
  return (
    <ul className="hist">
      {changes.map((change) => {
        const { theme, what } = historyLine(change, themes);
        return (
          <li
            key={[change.ts, change.kind, change.themeId, ...(change.sourceRefs ?? [])].join("\n")}
          >
            <time title={change.by.replace(/^human:/, "")}>{isoDay(change.ts)}</time>
            <span>
              {named && (
                <>
                  <b>{theme}</b>{" "}
                </>
              )}
              {what}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** The history of one theme, or of the whole taxonomy (each line then names its theme). */
export function ThemeHistory({
  changes,
  themes,
  theme,
  onClose,
}: {
  changes: readonly Change[];
  themes: readonly ThemeView[];
  theme?: ThemeView | undefined;
  onClose(): void;
}) {
  const { t } = useLingui();
  return (
    <ReadDialog
      title={theme === undefined ? t`History of the taxonomy` : t`History of ${theme.label}`}
      onClose={onClose}
    >
      <ChangeList changes={changes} themes={themes} named={theme === undefined} />
      {changes.length === 0 && (
        <p className="ref-line">
          <Trans>Nobody has changed it.</Trans>
        </p>
      )}
    </ReadDialog>
  );
}
