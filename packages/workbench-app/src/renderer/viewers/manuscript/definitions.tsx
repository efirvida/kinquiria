import { DEFINITIONS_INPUT, hasDocument, scanLatex } from "@kinquiria/formats";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { unavailableBecause } from "../../ui/Unavailable";
import type { HostApi } from "../types";

type Definitions = Methods["manuscript.definitions"]["result"];

/**
 * What the build's own scan says of the saved file and the files it inputs (`manuscript.definitions`): whether one of them
 * inputs `kq-generated/references`. Asked again when the file is saved and when a project file changes.
 */
export function useDefinitions(
  host: HostApi,
  path: string,
  revision: string,
): Definitions | undefined {
  const [held, setHeld] = useState<{ path: string; definitions: Definitions }>();
  const [again, setAgain] = useState(0);
  useEvent(
    "files.changed",
    useCallback(() => setAgain((n) => n + 1), []),
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` and `again` are what make the answer stale.
  useEffect(() => {
    let live = true;
    host.request("manuscript.definitions", { path }).then(
      (definitions) => live && setHeld({ path, definitions }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [host, path, revision, again]);
  return held?.path === path ? held.definitions : undefined;
}

/**
 * The `kq` macros the buffer uses when its definitions are not input by it nor by a file it inputs, else `undefined`. The
 * grammar is the build's (`scanLatex`); the files it inputs are the server's scan of the saved file.
 */
export function useMissingDefinitions(
  text: string,
  saved: Definitions | undefined,
): string[] | undefined {
  return useMemo(() => {
    const uses = [...new Set(scanLatex(text).macros.map((use) => `\\${use.macro}`))];
    if (uses.length === 0) return undefined;
    const own = scanLatex(text).inputs.some(
      (input) =>
        input.name.replace(/^\.\//, "").replace(/\.tex$/, "") === "kq-generated/references",
    );
    if (own || (saved?.inputs === true && !saved.own)) return undefined;
    return uses;
  }, [text, saved]);
}

const Code = ({ children }: { children: string }) => <code>{children}</code>;

/** "The editor added the line" (files-manuscript-references.html #first-use). */
export function FirstUseNotice({ line }: { line: number }) {
  return (
    <div className="notice" role="status">
      <Icon name="info" />
      <p>
        Added <Code>{DEFINITIONS_INPUT}</Code> to the preamble, line {line}. It defines the
        reference macros, and the build writes that file.
      </p>
    </div>
  );
}

/** "The definitions are not input" (#line-missing): the build's scan found a `kq` macro and no line that inputs them. */
export function MissingNotice({
  file,
  uses,
  text,
  onAdd,
}: {
  file: string;
  uses: readonly string[];
  text: string;
  onAdd(): void;
}) {
  const possible = hasDocument(text);
  return (
    <div className="notice is-warn" role="status">
      <Icon name="alert" />
      <div className="conflict-body">
        <p className="conflict-title">The reference definitions are not input</p>
        <p>
          {file} uses{" "}
          {uses.map((use, at) => (
            <span key={use}>
              {at > 0 && ", "}
              <Code>{use}</Code>
            </span>
          ))}{" "}
          but does not input <Code>kq-generated/references</Code>. Until it does, LaTeX stops with
          “Undefined control sequence”.
        </p>
        <div className="card-actions">
          <button
            className="btn btn-sm"
            type="button"
            {...(possible
              ? { onClick: onAdd }
              : {
                  "aria-disabled": true,
                  title: unavailableBecause(
                    `${file} has no \\begin{document}, so it has no preamble: add the line to the file that has.`,
                  ),
                })}
          >
            <Icon name="plus" />
            Add the line to the preamble
          </button>
        </div>
      </div>
    </div>
  );
}
