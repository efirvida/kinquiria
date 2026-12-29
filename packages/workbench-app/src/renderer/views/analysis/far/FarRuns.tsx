import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../../bridge/bridge";
import { Asking } from "../../../ui/Asking";
import { Field } from "../../../ui/Field";
import { Icon } from "../../../ui/Icon";
import { baseName } from "../../../ui/paths";
import { when } from "../../../ui/when";
import { StateOf } from "../../computers/FarJob";
import { sofar, span, whyWaits } from "../../computers/words";
import type { Folder } from "./useFarFolders";

type Run = Methods["folders.runs"]["result"]["runs"][number];
const goesOn = ({ state }: Run): boolean => state === "waiting" || state === "running";

/** What was run in a folder of another computer, and which is looked at. */
export function useFarRuns(folder: string) {
  const list = useRequest("folders.runs", { id: folder });
  const [chosen, setChosen] = useState<string>();
  useEvent("folders.changed", ({ id }) => {
    if (id === folder) list.reload();
  });
  const runs = list.data?.runs ?? [];
  return {
    runs,
    silent: list.data?.silent,
    chosen: runs.find(({ id }) => id === chosen) ?? runs[0],
    choose: setChosen,
  };
}

/** It is counted there in whole seconds. */
const whole = (seconds: number): string => {
  const all = Math.max(1, Math.round(seconds));
  return all < 60 ? `${all} s` : span(all);
};

/** How it goes or how it ended, in a sentence. */
function useStory(run: Run): string {
  const { t } = useLingui();
  const { seconds = 0, exitCode, why } = run;
  const took = whole(seconds);
  switch (run.state) {
    case "waiting":
      return whyWaits(run.reason) || t`It waits for its turn.`;
    case "running":
      return t`Running for ${seconds < 60 ? whole(seconds) : sofar(Math.round(seconds))}.`;
    case "finished":
      return t`It took ${took}.`;
    case "stopped":
      return t`It was stopped after ${took}.`;
    case "lost":
      return t`Nothing there says how it ended.`;
    case "failed":
      if (why === "memory") return t`It ran out of memory after ${took}.`;
      if (why === "time") return t`It reached its limit of time after ${took}.`;
      if (why === "node") return t`The computer where it ran went down or was restarted.`;
      if (why === "before") return t`The lines to run before it failed.`;
      return exitCode === undefined
        ? t`It failed after ${took}.`
        : t`It ended with code ${exitCode} after ${took}.`;
  }
}

/** What was run in the folder (analysis-folder.html#run-going): the list, and what the chosen one printed. */
export function FarRuns({ folder, far }: { folder: Folder; far: ReturnType<typeof useFarRuns> }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [asking, setAsking] = useState(false);
  const { runs, chosen, silent } = far;
  if (chosen === undefined) return null;
  return (
    <section className="fr-runs" aria-label={t`Runs`}>
      <div className="fr-list">
        <div className="an-h">
          <h2 className="section-label">
            <Trans>Runs</Trans>
          </h2>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label={t`Ask now`}
            title={t`Ask now`}
            disabled={asking}
            onClick={() => {
              setAsking(true);
              const done = () => setAsking(false);
              void bridge.request("folders.ask", { id: folder.id }).then(done, done);
            }}
          >
            <Icon name="refresh" />
          </button>
        </div>
        {silent !== undefined && (
          <p className="notice is-warn" role="status">
            <Icon name="alert" />
            <span>{silent}</span>
          </p>
        )}
        <ul>
          {runs.map((run) => (
            <li key={run.id}>
              <button
                className="fr-run"
                type="button"
                aria-pressed={run.id === chosen.id}
                onClick={() => far.choose(run.id)}
              >
                <span className="label">{baseName(run.path)}</span>
                <StateOf job={run} silent={silent !== undefined} />
                <span className="meta tnum">
                  {[when(run.at), run.number].filter(Boolean).join(", ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <Said key={chosen.id} run={chosen} />
    </section>
  );
}

function Said({ run }: { run: Run }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const said = useRequest("folders.printed", { run: run.id });
  const [stops, setStops] = useState(false);
  const [failure, setFailure] = useState<string>();
  const story = useStory(run);
  const name = baseName(run.path);
  const { reload } = said;
  // Its list was read again: there may be more to read of it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `run` is another each time that something is known of it
  useEffect(reload, [run, reload]);
  const text = [said.data?.printed, said.data?.errors].filter(Boolean).join("\n").trimEnd();
  return (
    <article className="fr-said" aria-label={name}>
      <div className="job-head">
        <code className="job-name mono" title={run.line}>
          {run.line}
        </code>
        {goesOn(run) ? (
          <button className="btn btn-sm" type="button" onClick={() => setStops(true)}>
            <Trans>Stop…</Trans>
          </button>
        ) : (
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            onClick={() =>
              void bridge
                .request("folders.forget", { run: run.id })
                .catch((error: unknown) => setFailure(messageOf(error)))
            }
          >
            <Trans>Take out of the list</Trans>
          </button>
        )}
      </div>
      <p className="meta tnum">{story}</p>
      {failure !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          <span>{failure}</span>
        </p>
      )}
      {text !== "" && (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a long text is read with the keyboard
        <pre className="out-text" role="log" tabIndex={0} aria-label={t`What it printed`}>
          {text}
        </pre>
      )}
      {stops && (
        <Asking
          title={t`Stop ${name}?`}
          alert
          look="an-dialog"
          note={
            run.number === undefined
              ? t`It ends on ${run.computer} now, with all that it started. What it has written stays there.`
              : t`Only this one is stopped, by its number on ${run.computer}, ${run.number}. What it has written stays there.`
          }
          go={t`Stop it`}
          onCancel={() => setStops(false)}
          onGo={async () => {
            await bridge.request("folders.stop", { run: run.id });
            setStops(false);
          }}
        >
          {null}
        </Asking>
      )}
    </article>
  );
}

/** The line that runs a file, for the person to change it (analysis-folder.html#run-with). */
export function RunWith({
  folder,
  line,
  onRun,
  onClose,
}: {
  folder: Folder;
  line: string;
  onRun(line: string): Promise<void>;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [written, setWritten] = useState(line);
  return (
    <Asking
      title={t`Run with…`}
      look="an-dialog"
      note={t`It runs on ${folder.computer}, in ${folder.path}, as if you wrote it in a terminal there.`}
      go={t`Run`}
      onCancel={onClose}
      onGo={async () => {
        await onRun(written);
        onClose();
      }}
    >
      <Field label={t`The line to run`} help={t`It is the one of this file from now on.`}>
        {(id) => (
          <input
            className="input mono"
            id={id}
            required
            data-autofocus
            spellCheck={false}
            value={written}
            onChange={(event) => setWritten(event.target.value)}
          />
        )}
      </Field>
    </Asking>
  );
}
