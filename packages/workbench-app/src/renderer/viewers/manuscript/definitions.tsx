import { hasDocument, scanLatex } from "@kinquiria/formats";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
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
 * The buffer uses a `kq` macro whose definitions are not input by it nor by a file it inputs. The
 * grammar is the build's (`scanLatex`); the files it inputs are the server's scan of the saved file.
 */
export function useMissingDefinitions(text: string, saved: Definitions | undefined): boolean {
  return useMemo(() => {
    const { macros, inputs } = scanLatex(text);
    if (macros.length === 0) return false;
    const own = inputs.some(
      (input) =>
        input.name.replace(/^\.\//, "").replace(/\.tex$/, "") === "kq-generated/references",
    );
    return !own && !(saved?.inputs === true && !saved.own);
  }, [text, saved]);
}

/** The line was added to the preamble (files-manuscript.html #first-use). */
export function FirstUseNotice({ line, onClose }: { line: number; onClose(): void }) {
  return (
    <div className="notice is-slim" role="status">
      <Icon name="info" />
      <p>
        <Trans>Line {line} was added to the preamble. Figures, tables and values need it.</Trans>
      </p>
      <button className="btn btn-ghost btn-sm" type="button" onClick={onClose}>
        <Trans>OK</Trans>
      </button>
    </div>
  );
}

/** The build's scan found something of the project and no line that defines it (#line-missing). */
export function MissingNotice({
  text,
  onAdd,
}: {
  text: string;
  /** Adds the line; a part of a manuscript has no preamble to add it to. */
  onAdd(): void;
}) {
  const { t } = useLingui();
  return (
    <div className="notice is-slim is-warn" role="status">
      <Icon name="alert" />
      <p>
        <Trans>
          The line that defines figures, tables and values is missing. Without it the build stops.
        </Trans>
      </p>
      <button
        className="btn btn-sm"
        type="button"
        {...(hasDocument(text)
          ? { onClick: onAdd }
          : {
              "aria-disabled": true,
              title: t`This file is a part and has no preamble. The line goes into the main file.`,
            })}
      >
        <Trans>Add the line</Trans>
      </button>
    </div>
  );
}
