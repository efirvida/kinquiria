import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { iconOf } from "./icons";
import { baseName } from "./types";

type Found = Methods["files.search"]["result"];
type Hit = Found["files"][number]["hits"][number];

/** What was typed and chosen stays while Files is open, so going back to the search finds it as it was. */
export interface SearchState {
  readonly query: string;
  readonly matchCase: boolean;
  readonly wholeWord: boolean;
  readonly regex: boolean;
}
export const NO_SEARCH: SearchState = {
  query: "",
  matchCase: false,
  wholeWord: false,
  regex: false,
};

/** The line of an answer with what was found marked in it. */
function marked({ text, ranges }: Hit): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const [from, to] of ranges) {
    parts.push(text.slice(at, from), <mark key={from}>{text.slice(from, to)}</mark>);
    at = to;
  }
  return [...parts, text.slice(at)];
}

/** Search in every text file of the project: its answers take the place of the tree. */
export function SearchFiles({
  state,
  onState,
  onOpen,
  onBack,
}: {
  state: SearchState;
  onState(state: SearchState): void;
  onOpen(path: string, line: number): void;
  onBack(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const field = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState<Found>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  useEffect(() => {
    if (state.query.trim() === "") {
      setFound(undefined);
      setError(undefined);
      return;
    }
    let current = true;
    const { query, matchCase, wholeWord, regex } = state;
    const timer = setTimeout(() => {
      bridge.request("files.search", { query, matchCase, wholeWord, regex }).then(
        (answer) => {
          if (!current) return;
          setFound(answer);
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
  }, [bridge, state]);

  const matches = found?.matches ?? 0;
  const files = found?.files.length ?? 0;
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
      <p className="meta" role="status">
        {error ??
          (found === undefined
            ? ""
            : matches === 0
              ? t`Nothing found`
              : found.truncated
                ? t`The first ${matches} matches, in ${files} files`
                : t`${plural(matches, { one: "# match", other: "# matches" })} in ${plural(files, { one: "# file", other: "# files" })}`)}
      </p>
      {found?.files.map((file) => (
        <div key={file.path}>
          <h3 className="fx-hit-file">
            <Icon name={iconOf({ kind: "file", name: baseName(file.path) })} />
            {file.path}
          </h3>
          <ul>
            {file.hits.map((hit) => (
              <li key={hit.line}>
                <button
                  className="fx-hit"
                  type="button"
                  onClick={() => onOpen(file.path, hit.line)}
                >
                  <span className="ln">{hit.line}</span>
                  <span className="trunc">{marked(hit)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
