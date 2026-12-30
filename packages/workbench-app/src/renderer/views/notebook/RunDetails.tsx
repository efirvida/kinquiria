import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Failure } from "../../ui/Failure";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { when } from "../../ui/when";
import { runtime } from "./language";
import { duration, memory, type RunFile, type StoredRun } from "./runrecord";

/** What `manuscript.file.keep` takes: a table or a picture. */
const KEPT_AS = /\.(csv|tsv|png|jpe?g|svg)$/i;

/** Keeps a copy of a file as it is now, to put it in a manuscript and to use it as evidence. */
function KeepFile({ path }: { path: string }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [state, setState] = useState<"busy" | "kept" | { readonly reason: string }>();
  if (state === "kept")
    return (
      <span className="st st-sm is-on" role="status">
        <Icon name="check-circle" />
        <Trans>Kept</Trans>
      </span>
    );
  return (
    <>
      <button
        className="btn btn-sm"
        type="button"
        aria-label={t`Keep ${path}`}
        disabled={state === "busy"}
        onClick={() => {
          setState("busy");
          bridge.request("manuscript.file.keep", { path }).then(
            () => setState("kept"),
            (error) => setState({ reason: messageOf(error) }),
          );
        }}
      >
        <Trans>Keep</Trans>
      </button>
      {typeof state === "object" && <Failure>{state.reason}</Failure>}
    </>
  );
}

/**
 * The record of a cell's last run (notebook.html#details, ADR-0043), folded under the cell until its time is pressed: when and by whom,
 * what it used, where it ran and the project's files it read and wrote. Only what was recorded is said.
 */
export function RunDetails({ id, cell, run }: { id: string; cell: number; run: StoredRun }) {
  const { t } = useLingui();
  const files = (role: RunFile["role"]) => {
    const list = (run.files?.entries ?? []).filter((file) => file.role === role);
    if (list.length === 0) return role === "read" ? t`none of this project` : t`none`;
    return (
      <div className="files">
        {list.map((file) => (
          <span
            key={file.path}
            title={
              file.bytes === undefined
                ? t`The file was not there when the run ended`
                : size(file.bytes)
            }
          >
            <Icon name="file" size="sm" />
            <code>{file.path}</code>
            {role === "written" && file.bytes !== undefined && KEPT_AS.test(file.path) && (
              // What a later run writes is another file, though it has the same name.
              <KeepFile key={run.at} path={file.path} />
            )}
          </span>
        ))}
      </div>
    );
  };
  const at = run.at === undefined ? undefined : when(run.at);
  const wall = duration(run.wallSeconds);
  const processor = duration(run.cpuSeconds);
  const held = memory(run.peakRssKb);
  const more = run.files?.dropped;
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup's markup is a div with role="group"
    <div className="run-details" id={id} role="group" aria-label={t`Run details of cell ${cell}`}>
      <dl>
        {at !== undefined && (
          <>
            <dt>
              <Trans>Run</Trans>
            </dt>
            <dd>{run.by === "agent" ? t`${at}, by the agent` : t`${at}, by you`}</dd>
          </>
        )}
        <dt>
          <Trans>Used</Trans>
        </dt>
        <dd className="tnum">
          <Trans>
            {wall}, {processor} of processor, {held} of memory
          </Trans>
        </dd>
        {run.environment !== undefined && (
          <>
            <dt>
              <Trans>Environment</Trans>
            </dt>
            <dd>
              {[
                run.environment,
                run.version !== undefined
                  ? runtime(run.language, run.version)
                  : run.python === undefined
                    ? undefined
                    : runtime("python", run.python),
              ]
                .filter((part) => part !== undefined)
                .join(", ")}
              {run.lockfile !== undefined && (
                <>
                  {", "}
                  <Trans>packages</Trans>{" "}
                  <code title={t`It identifies the exact versions of every package`}>
                    {run.lockfile}
                  </code>
                </>
              )}
            </dd>
          </>
        )}
        {run.files !== undefined && (
          <>
            <dt>
              <Trans>Files read</Trans>
            </dt>
            <dd>{files("read")}</dd>
            <dt>
              <Trans>Files written</Trans>
            </dt>
            <dd>{files("written")}</dd>
          </>
        )}
      </dl>
      {run.files !== undefined && (
        <p className="meta">
          {more !== undefined && more > 0 && <>{t`${more} more files are not listed.`} </>}
          <Trans>A file that another program opens is not seen here.</Trans>
        </p>
      )}
    </div>
  );
}
