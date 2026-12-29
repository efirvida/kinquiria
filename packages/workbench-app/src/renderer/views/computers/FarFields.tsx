import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { Field } from "../../ui/Field";
import { Fold } from "../../ui/Fold";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { NumberField, QueueFields, useQueueAsks } from "./QueueFields";
import type { Computer, FarJob } from "./types";

/** What a job asks of another computer, while the person writes it. `asks` is undefined until all of it is there. */
export function useFarJob(where: Computer | undefined, path: string, again: FarJob | undefined) {
  const computer = where?.name;
  const queueing = useQueueAsks(where, again);
  const { about, traits } = queueing;
  const [lines, setLines] = useState<string | undefined>(again?.before);
  const [withOurs, setWithOurs] = useState<boolean | undefined>(
    again === undefined ? undefined : again.environment !== undefined,
  );
  const [more, setMore] = useState<readonly string[]>(again?.sent.map((file) => file.path) ?? []);
  const [without, setWithout] = useState<readonly string[]>([]);
  // The window that chooses another file: it is drawn over this one, and not in its form, where Enter would send the job.
  const [adding, setAdding] = useState(false);
  const inputs = useRequest("computers.inputs", computer === undefined ? null : { path, more });
  const before = lines ?? about?.computer.before ?? "";
  const files = inputs.data?.files ?? [];
  // As the last job there, or with what is there.
  const environment = traits?.takesEnvironment === false ? undefined : inputs.data?.environment;
  const ours = environment !== undefined && (withOurs ?? about?.jobs[0]?.environment !== undefined);
  const there =
    environment !== undefined &&
    about?.computer.environmentBytes !== 0 &&
    about?.jobs.some((one) => one.environment?.lock === environment.lock && one.number) === true;
  const sent = files.filter((file) => file.path === path || !without.includes(file.path));
  const asks =
    queueing.asks === undefined || inputs.data === undefined
      ? undefined
      : {
          ...queueing.asks,
          before,
          files: sent.map((file) => file.path),
          ...(ours ? { environment: true } : {}),
        };
  return {
    queueing,
    asks,
    computer,
    environment,
    ours,
    there,
    setWithOurs,
    files,
    sent,
    before,
    without,
    problem: inputs.error,
    setLines,
    setWithout,
    adding,
    setAdding,
    add: (one: string) => setMore([...more, one]),
  };
}

/** The part of the window that is of another computer (analysis.html#job-cluster). */
export function FarFields({ far, path }: { far: ReturnType<typeof useFarJob>; path: string }) {
  const { t } = useLingui();
  const { queueing, sent, files } = far;
  const inQueues = queueing.traits?.runsOn === "queues";
  const count = plural(sent.length, { one: "# file", other: "# files" });
  const all = size(sent.reduce((sum, file) => sum + file.bytes, 0));
  const { environment, computer = "" } = far;
  const large = environment?.bytes === undefined ? undefined : size(environment.bytes);
  return (
    <>
      <QueueFields far={far.queueing} problem={far.problem} />
      {environment !== undefined && (
        <Field label={t`Packages`}>
          {(id) => (
            <select
              className="select"
              id={id}
              value={far.ours ? "ours" : "theirs"}
              onChange={(event) => far.setWithOurs(event.target.value === "ours")}
            >
              <option value="theirs">{t`Those of ${computer}`}</option>
              <option value="ours">{t`Those of this project (${environment.name})`}</option>
            </select>
          )}
        </Field>
      )}
      {far.ours && (
        <p className="meta">
          {far.there
            ? t`The environment is there already.`
            : large === undefined
              ? t`The environment goes there the first time. The jobs after it use the same one.`
              : t`The environment goes there the first time, about ${large}. The jobs after it use the same one.`}
        </p>
      )}
      <Fold label={t`What is sent`} end={<span className="meta">{`${count}, ${all}`}</span>}>
        <ul className="dialog-list" aria-label={t`Files that are sent`}>
          {files.map((file) => (
            <li key={file.path}>
              {file.path === path ? (
                <span className="mono">{file.path}</span>
              ) : (
                <label className="ask-remember">
                  <input
                    type="checkbox"
                    checked={!far.without.includes(file.path)}
                    onChange={(event) =>
                      far.setWithout(
                        event.target.checked
                          ? far.without.filter((one) => one !== file.path)
                          : [...far.without, file.path],
                      )
                    }
                  />
                  <span className="mono">{file.path}</span>
                </label>
              )}
              <span className="year">{size(file.bytes)}</span>
            </li>
          ))}
        </ul>
        <p className="meta">
          {files.length > 1 ? (
            <Trans>The files it read the last time it ran here.</Trans>
          ) : (
            <Trans>It is not known what it reads: it has not run here. Add what it needs.</Trans>
          )}
        </p>
        <button className="btn btn-sm" type="button" onClick={() => far.setAdding(true)}>
          <Trans>Add a file…</Trans>
        </button>
      </Fold>
      <Fold label={t`More`} end={<span className="meta">{t`lines before the job`}</span>}>
        {inQueues && (
          <NumberField label={t`GPUs`} value={queueing.gpus} onChange={queueing.setGpus} />
        )}
        <Field label={t`Lines before the job`}>
          {(id) => (
            <textarea
              className="textarea mono"
              id={id}
              rows={2}
              spellCheck={false}
              value={far.before}
              onChange={(event) => far.setLines(event.target.value)}
            />
          )}
        </Field>
      </Fold>
    </>
  );
}
