import { onlyIn, replacementFor, type SearchHit, withOpenTexts } from "@kinquiria/formats";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { FileIcon } from "../../ui/FileIcon";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import type { DocumentStore } from "./documents";
import { type Replaced, replaceInFiles, undoReplace } from "./replaceInFiles";
import { baseName } from "./types";

type Found = Methods["files.search"]["result"];

/** What was typed and chosen stays while Files is open, so going back to the search finds it as it was. */
export interface SearchState {
  readonly query: string;
  readonly matchCase: boolean;
  readonly wholeWord: boolean;
  readonly regex: boolean;
  /** The words to put in place of what is found; absent while nothing is replaced. */
  readonly replacement?: string | undefined;
  /** The files to look in; absent for all of them. */
  readonly only?: string | undefined;
}
export const NO_SEARCH: SearchState = {
  query: "",
  matchCase: false,
  wholeWord: false,
  regex: false,
};

/** How much of the line is kept before the first change: what is replaced has to be in view in a narrow column. */
const LEAD = 8;

/** The line of an answer with what was found marked in it, or as it will be once `put` takes its place. */
function marked({ text, ranges }: SearchHit, put?: ReturnType<typeof replacementFor>): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;
  const first = ranges[0]?.[0] ?? 0;
  if (put !== undefined && first > LEAD + 1) {
    parts.push("…");
    at = first - LEAD;
  }
  for (const [from, to] of ranges) {
    const match = text.slice(from, to);
    parts.push(
      text.slice(at, from),
      put === undefined ? (
        <mark key={from}>{match}</mark>
      ) : (
        <Fragment key={from}>
          <del className="tc by-1">{match}</del>
          <ins className="tc by-1">{put(text, from, match)}</ins>
        </Fragment>
      ),
    );
    at = to;
  }
  return [...parts, text.slice(at)];
}

const countOf = (hits: readonly SearchHit[]): number =>
  hits.reduce((sum, { ranges }) => sum + ranges.length, 0);
/** A regular expression that is still being written has nothing to put yet. */
function replacer(state: SearchState, replacement: string): ReturnType<typeof replacementFor> {
  try {
    return replacementFor(state, replacement);
  } catch {
    return () => replacement;
  }
}

/** Search in every text file of the project: its answers take the place of the tree. */
export function SearchFiles({
  documents,
  state,
  onState,
  onOpen,
  onBack,
}: {
  /** The open files: a text that is not saved is searched and changed as it is in its tab. */
  documents: DocumentStore;
  state: SearchState;
  onState(state: SearchState): void;
  onOpen(path: string, line: number): void;
  onBack(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const field = useRef<HTMLInputElement>(null);
  /** The answer that is drawn, and what was asked: while another answer is awaited nothing of this one is replaced. */
  const [found, setFound] = useState<Found & { readonly asked: string }>();
  const [error, setError] = useState<string>();
  /** What is not replaced: a file by its path, a line by its path and number. */
  const [without, setWithout] = useState<ReadonlySet<string>>(new Set());
  const [done, setDone] = useState<Replaced>();
  const [working, setWorking] = useState(false);
  /** What an undo could not take back, in words. */
  const [kept, setKept] = useState<readonly string[]>([]);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const { query, matchCase, wholeWord, regex, replacement, only = "" } = state;
  const asked = JSON.stringify([query, matchCase, wholeWord, regex, only, again]);
  // What was done is said until something else is looked for.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the words and options are the trigger.
  useEffect(() => {
    setDone(undefined);
    setKept([]);
  }, [query, matchCase, wholeWord, regex, only, replacement]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `asked` has `again`, which asks for the same once more.
  useEffect(() => {
    // What a person chooses from now on is kept when the answer comes.
    setWithout(new Set());
    if (query.trim() === "") {
      setFound(undefined);
      setError(undefined);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      const search = { query, matchCase, wholeWord, regex };
      const look = only.trim() === "" ? search : { ...search, only };
      bridge.request("files.search", look).then(
        (answer) => {
          if (!current) return;
          const wanted = onlyIn(only) ?? (() => false);
          const unsaved = documents.dirtyPaths(documents.openPaths()).flatMap((path) => {
            const text = documents.state(path).document?.text;
            return text === undefined || !wanted(path) ? [] : [{ path, text }];
          });
          const files = withOpenTexts(answer.files, search, unsaved);
          setFound({
            files,
            matches: countOf(files.flatMap(({ hits }) => hits)),
            truncated: answer.truncated,
            asked,
          });
          // What the application writes itself is not chosen: the next build would undo it.
          const generated = answer.files.flatMap((file) => (file.generated ? [file.path] : []));
          setWithout((chosen) => new Set([...chosen, ...generated]));
          setError(undefined);
        },
        (failure: unknown) => {
          if (!current) return;
          setFound(undefined);
          setError(messageOf(failure));
        },
      );
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [bridge, documents, query, matchCase, wholeWord, regex, only, asked]);

  const waiting = found !== undefined && found.asked !== asked;
  const matches = found?.matches ?? 0;
  const files = found?.files.length ?? 0;
  const lineKey = (path: string, line: number) => `${path}\n${line}`;
  const chosen = (found?.files ?? [])
    .filter(({ path }) => !without.has(path))
    .map(({ path, hits }) => ({
      path,
      hits: hits.filter(({ line }) => !without.has(lineKey(path, line))),
    }))
    .filter(({ hits }) => hits.length > 0);
  const chosenMatches = countOf(chosen.flatMap(({ hits }) => hits));
  const put = replacement === undefined ? undefined : replacer(state, replacement);
  const choose = (key: string, on: boolean) =>
    setWithout((all) => {
      const next = new Set(all);
      if (on) next.delete(key);
      else next.add(key);
      return next;
    });
  const replace = async () => {
    if (replacement === undefined || chosenMatches === 0 || working || waiting) return;
    setWorking(true);
    const result = await replaceInFiles(documents, state, replacement, chosen);
    setWorking(false);
    setKept([]);
    setDone(result);
    setAgain((n) => n + 1);
  };
  const undo = async () => {
    if (done === undefined || working) return;
    setWorking(true);
    const left = await undoReplace(documents, done);
    setWorking(false);
    setDone(undefined);
    setKept(left);
    setAgain((n) => n + 1);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape anywhere in the search goes back to the files
    <div
      className="fx-search"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onBack();
      }}
    >
      <div className="fx-search-row">
        <input
          ref={field}
          className="input"
          type="search"
          aria-label={t`Search in files`}
          placeholder={t`Search in files`}
          value={state.query}
          onChange={(event) => onState({ ...state, query: event.target.value })}
        />
        <MenuButton
          className="btn btn-ghost btn-icon btn-sm"
          name={t`Search options`}
          title={t`Options`}
          label={t`Search options`}
          rows={() => [
            {
              label: t`Match case`,
              checked: state.matchCase,
              run: () => onState({ ...state, matchCase: !state.matchCase }),
            },
            {
              label: t`Whole words`,
              checked: state.wholeWord,
              run: () => onState({ ...state, wholeWord: !state.wholeWord }),
            },
            {
              label: t`Regular expression`,
              checked: state.regex,
              run: () => onState({ ...state, regex: !state.regex }),
            },
            "-",
            {
              label: t`Replace in files…`,
              checked: replacement !== undefined,
              run: () =>
                onState({ ...state, replacement: replacement === undefined ? "" : undefined }),
            },
            {
              label: t`Only some files…`,
              checked: state.only !== undefined,
              run: () => onState({ ...state, only: state.only === undefined ? "" : undefined }),
            },
          ]}
        >
          <Icon name="filter" />
        </MenuButton>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label={t`Back to the files`}
          title={t`Back to the files (Esc)`}
          onClick={onBack}
        >
          <Icon name="x" />
        </button>
      </div>
      {replacement !== undefined && (
        <div className="fx-search-row">
          <input
            className="input"
            type="text"
            aria-label={t`Replace with`}
            placeholder={t`Replace with`}
            value={replacement}
            onChange={(event) => onState({ ...state, replacement: event.target.value })}
          />
          <button
            className="btn btn-sm"
            type="button"
            disabled={chosenMatches === 0 || working || waiting}
            onClick={() => void replace()}
          >
            <Trans>Replace</Trans>
          </button>
        </div>
      )}
      {state.only !== undefined && (
        <div className="fx-search-row">
          <input
            className="input"
            type="text"
            aria-label={t`Only in these files`}
            placeholder="*.tex, data/"
            value={state.only}
            onChange={(event) => onState({ ...state, only: event.target.value })}
          />
        </div>
      )}
      {done !== undefined && (
        <p className="meta" role="status">
          {t`${done.matches} replaced in ${plural(done.files.length, { one: "# file", other: "# files" })}`}{" "}
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            disabled={working}
            onClick={() => void undo()}
          >
            <Trans>Undo</Trans>
          </button>
        </p>
      )}
      {done?.refused.map(({ path, reason }) => (
        <p className="notice is-error" role="alert" key={path}>
          <Icon name="alert" />
          {t`${path} was not changed: ${reason}`}
        </p>
      ))}
      {kept.map((path) => (
        <p className="notice is-warn" role="alert" key={path}>
          <Icon name="alert" />
          {t`${path} was changed since, so it stays as it is.`}
        </p>
      ))}
      <p className="meta" role="status">
        {error ??
          (found === undefined
            ? ""
            : matches === 0
              ? done === undefined
                ? t`Nothing found`
                : ""
              : replacement !== undefined
                ? t`${chosenMatches} of ${plural(matches, { one: "# match", other: "# matches" })} chosen, in ${plural(chosen.length, { one: "# file", other: "# files" })}`
                : found.truncated
                  ? t`The first ${matches} matches, in ${files} files`
                  : t`${plural(matches, { one: "# match", other: "# matches" })} in ${plural(files, { one: "# file", other: "# files" })}`)}
      </p>
      {found?.files.map((file) => (
        <div key={file.path}>
          <h3 className="fx-hit-file">
            {put !== undefined && (
              <input
                type="checkbox"
                aria-label={t`Replace in ${file.path}`}
                checked={!without.has(file.path)}
                onChange={(event) => choose(file.path, event.target.checked)}
              />
            )}
            <FileIcon name={baseName(file.path)} />
            {file.path}
          </h3>
          {put !== undefined && file.generated && (
            <p className="meta">
              <Trans>The application writes this file, so a change here would be lost.</Trans>
            </p>
          )}
          <ul>
            {file.hits.map((hit) => (
              <li key={hit.line}>
                {put !== undefined && (
                  <input
                    type="checkbox"
                    aria-label={t`Replace in line ${hit.line} of ${file.path}`}
                    disabled={without.has(file.path)}
                    checked={!without.has(file.path) && !without.has(lineKey(file.path, hit.line))}
                    onChange={(event) => choose(lineKey(file.path, hit.line), event.target.checked)}
                  />
                )}
                <button
                  className="fx-hit"
                  type="button"
                  onClick={() => onOpen(file.path, hit.line)}
                >
                  <span className="ln">{hit.line}</span>
                  <span className="trunc">{marked(hit, put)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
