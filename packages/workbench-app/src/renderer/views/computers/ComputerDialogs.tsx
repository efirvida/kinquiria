import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { messageOf, refusalOf, useBridge, useRequest } from "../../bridge/bridge";
import { Asking } from "../../ui/Asking";
import { Command } from "../../ui/Command";
import { Field } from "../../ui/Field";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { type ColabState, ColabSteps } from "./ColabSteps";
import { ConnectionFields } from "./ConnectionFields";
import { connectionOf, EMPTY, reachedBy, spread, sshLine, writtenOf } from "./connection";
import { COLAB, type Computer, type FarJob } from "./types";

const LOOK = "an-dialog";

/** The folder of the work there, and the lines before each job. Colab has no folder to choose. */
function Place({
  kind,
  focused = false,
  folder,
  before,
  onFolder,
  onBefore,
}: {
  kind: Computer["kind"];
  /** It appears in a window that is open already, and is what is written next. */
  focused?: boolean;
  folder: string;
  before: string;
  onFolder(text: string): void;
  onBefore(text: string): void;
}) {
  const { t } = useLingui();
  const colab = kind === "colab";
  const first = useRef<HTMLInputElement>(null);
  const lines = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focused) (first.current ?? lines.current)?.focus();
  }, [focused]);
  return (
    <>
      {!colab && (
        <Field
          label={t`Folder for the work there`}
          help={
            kind === "ssh"
              ? t`It is made if it is not there.`
              : t`It is made if it is not there. The nodes have to see it, which many do not do with your home folder.`
          }
        >
          {(id) => (
            <input
              className="input mono"
              id={id}
              required
              data-autofocus
              ref={first}
              spellCheck={false}
              value={folder}
              onChange={(event) => onFolder(event.target.value)}
            />
          )}
        </Field>
      )}
      <Field label={t`Lines before each job`}>
        {(id) => (
          <textarea
            className="textarea mono"
            id={id}
            data-autofocus={colab ? true : undefined}
            ref={lines}
            rows={2}
            spellCheck={false}
            value={before}
            onChange={(event) => onBefore(event.target.value)}
          />
        )}
      </Field>
    </>
  );
}

/** What is missing for Colab, by the code of the refusal. */
const COLAB_NEEDS: Readonly<Record<string, ColabState>> = {
  uv_missing: "no-uv",
  colab_missing: "no-program",
  colab_signed_out: "signed-out",
};

/** Adds a computer (computers.html#new): it connects first, and then says where the work goes. */
export function AddComputer({ onClose }: { onClose(added?: string): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const offersColab = useRequest("computers.list", {}).data?.offersColab === true;
  const [colab, setColab] = useState(false);
  const [written, setWritten] = useState(EMPTY);
  const [called, setCalled] = useState("");
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState<{ said: string; code?: string | undefined }>();
  const [found, setFound] = useState<Methods["computers.look"]["result"]>();
  const [folder, setFolder] = useState("");
  const [before, setBefore] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const kind = useRef<HTMLSelectElement>(null);
  /** What was asked last: the answer of a question that was left is not of what is written now. */
  const asked = useRef(0);
  // The answer comes with the button that asked for it switched off: the keyboard goes to what is written next.
  useEffect(() => {
    if (refused !== undefined) (field.current ?? kind.current)?.focus();
  }, [refused]);
  // What was copied from a terminal is taken as it is.
  const connection = connectionOf(spread(written));
  const name = colab ? COLAB : called.trim() || connection.host;
  const how = colab ? {} : { connection };
  const connect = async (kind: "colab" | "ssh" = colab ? "colab" : "ssh") => {
    asked.current += 1;
    const mine = asked.current;
    setRefused(undefined);
    setAsking(true);
    setWritten(spread(written));
    try {
      const answer = await bridge.request(
        "computers.look",
        kind === "colab" ? { name: COLAB } : { name, connection },
      );
      if (mine !== asked.current) return;
      setFound(answer);
      setFolder(answer.folder);
    } catch (error) {
      if (mine === asked.current)
        setRefused({ said: messageOf(error), code: refusalOf(error).code });
    } finally {
      if (mine === asked.current) setAsking(false);
    }
  };
  const looking = useRef(connect);
  looking.current = connect;
  // What Colab needs is done in a terminal: it is looked at again when the person comes back.
  const waits = colab && found === undefined && !asking;
  useEffect(() => {
    if (!waits) return;
    const look = () => void looking.current("colab");
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [waits]);
  const version = found?.version ?? "";
  // The line that connects in the same way, for a terminal, that the application never runs.
  const line =
    !colab && refused !== undefined && /^ssh /.test(refused.said) ? sshLine(connection) : undefined;
  const needs = COLAB_NEEDS[refused?.code ?? ""];
  const again = () => {
    asked.current += 1;
    setAsking(false);
    setFound(undefined);
    setRefused(undefined);
  };
  return (
    <Asking
      title={t`Add a computer`}
      look={LOOK}
      go={found !== undefined ? t`Add it` : colab ? t`Look again` : t`Connect`}
      blocked={asking}
      onCancel={() => onClose()}
      onGo={async () => {
        if (found === undefined) return connect();
        await bridge.request("computers.add", { name, folder, before, ...how });
        onClose(name);
      }}
    >
      {offersColab && (
        <Field label={t`What it is`}>
          {(id) => (
            <select
              className="select"
              id={id}
              ref={kind}
              value={colab ? "colab" : "ssh"}
              onChange={(event) => {
                const chosen = event.target.value === "colab";
                setColab(chosen);
                again();
                setBefore("");
                // There is nothing to write: what it needs is looked at at once.
                if (chosen) void connect("colab");
              }}
            >
              <option value="ssh">{t`A computer by SSH`}</option>
              <option value="colab">{COLAB}</option>
            </select>
          )}
        </Field>
      )}
      {colab ? (
        <>
          <p className="meta">
            <Trans>
              Each job has a machine of Google, with your Google account. The files that the job
              needs go to Google. The machine ends with the job.
            </Trans>
          </p>
          {(asking || found !== undefined || needs !== undefined) && (
            <ColabSteps
              state={found !== undefined ? "ready" : (needs ?? "asking")}
              version={version}
            />
          )}
        </>
      ) : (
        <ConnectionFields
          written={written}
          server={field}
          onWrite={(next) => {
            setWritten(next);
            again();
          }}
          beside={
            <Field label={t`Name here`}>
              {(id) => (
                <input
                  className="input"
                  id={id}
                  maxLength={80}
                  placeholder={connection.host}
                  value={called}
                  onChange={(event) => {
                    setCalled(event.target.value);
                    again();
                  }}
                />
              )}
            </Field>
          }
        />
      )}
      {asking && !colab && (
        <p className="notice" role="status">
          <Icon name="clock" />
          <span>
            <Trans>Asking {name} what it has…</Trans>
          </span>
        </p>
      )}
      {refused !== undefined && needs === undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          <span>
            {refused.said}{" "}
            {line === undefined ? null : /publickey|password|denied/i.test(refused.said) ? (
              <Trans>
                It needs a key: nobody can type a password here. Try this in a terminal until it
                does not ask you anything:
              </Trans>
            ) : (
              <Trans>Try this in a terminal until it does not ask you anything:</Trans>
            )}
          </span>
        </p>
      )}
      {line !== undefined && <Command line={line} />}
      {found !== undefined && (
        <>
          {!colab && (
            <p className="notice is-ok" role="status">
              <Icon name="check" />
              <span>
                {found.kind === "ssh"
                  ? t`It has no queue: a job starts at once. ${version}, ${plural(found.cores ?? 0, { one: "# core", other: "# cores" })} and ${found.memoryGb ?? 0} GB of memory.`
                  : t`It has Slurm ${version}, and your account can use ${plural(found.queues, { one: "# queue", other: "# queues" })}.`}
              </span>
            </p>
          )}
          <Place
            kind={found.kind}
            focused
            folder={folder}
            before={before}
            onFolder={setFolder}
            onBefore={setBefore}
          />
        </>
      )}
    </Asking>
  );
}

export function ChangeComputer({ computer, onClose }: { computer: Computer; onClose(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { name } = computer;
  const [written, setWritten] = useState(() => writtenOf(reachedBy(computer)));
  const [folder, setFolder] = useState(computer.folder);
  const [before, setBefore] = useState(computer.before);
  return (
    <Asking
      title={t`Change ${name}`}
      look={LOOK}
      go={t`Save`}
      onCancel={onClose}
      onGo={async () => {
        await bridge.request("computers.change", {
          name,
          folder,
          before,
          ...(computer.kind === "colab" ? {} : { connection: connectionOf(spread(written)) }),
        });
        onClose();
      }}
    >
      {computer.kind !== "colab" && <ConnectionFields written={written} onWrite={setWritten} />}
      <Place
        kind={computer.kind}
        folder={folder}
        before={before}
        onFolder={setFolder}
        onBefore={setBefore}
      />
    </Asking>
  );
}

/** Frees what the environments that were sent take there (computers.html#drop). */
export function DropEnvironments({ computer, onClose }: { computer: Computer; onClose(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { name, environmentBytes = 0 } = computer;
  const all = size(environmentBytes);
  return (
    <Asking
      title={t`Delete the environments there?`}
      alert
      look={LOOK}
      note={t`It frees ${all} on ${name}. The next job that needs one sends it again. Your files and jobs stay.`}
      go={t`Delete them`}
      onCancel={onClose}
      onGo={async () => {
        await bridge.request("computers.drop", { name });
        onClose();
      }}
    >
      {null}
    </Asking>
  );
}

export function RemoveComputer({
  computer,
  going,
  onClose,
}: {
  computer: Computer;
  /** How many jobs that were sent there have not ended. */
  going: number;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { name, folder } = computer;
  return (
    <Asking
      title={t`Take ${name} out?`}
      alert
      look={LOOK}
      note={
        name === COLAB
          ? going === 0
            ? t`It is forgotten here. Nothing changes in your Google account.`
            : t`It is forgotten here. ${plural(going, { one: "The job goes on", other: "The # jobs go on" })} until Google ends the machine, and what it makes will not come here.`
          : going === 0
            ? t`It is forgotten here. Nothing changes there: the files stay in ${folder}.`
            : t`It is forgotten here. Nothing changes there: ${plural(going, { one: "the job goes on", other: "the # jobs go on" })}, and the files stay in ${folder}.`
      }
      go={t`Take it out`}
      onCancel={onClose}
      onGo={async () => {
        await bridge.request("computers.remove", { name });
        onClose();
      }}
    >
      {null}
    </Asking>
  );
}

/** Takes a job that ended out of the list (computers.html#forget), and its folder there when the person says so. */
export function ForgetJob({ job, onClose }: { job: FarJob; onClose(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [there, setThere] = useState(false);
  const { id, name, computer, files, brought } = job;
  const colab = computer === COLAB;
  const kept = files.filter(({ path }) => brought.includes(path)).length;
  const made =
    files.length === 0
      ? ""
      : t`It made ${plural(files.length, { one: "# file", other: "# files" })}, and ${kept} of them are in the project; those stay.`;
  const gone = colab
    ? t`“${name}” is forgotten, and the copies that the application keeps of its files are deleted.`
    : t`“${name}” is forgotten here.`;
  return (
    <Asking
      title={t`Take it out of the list?`}
      alert
      look={LOOK}
      note={[gone, made].filter(Boolean).join(" ")}
      go={t`Take it out`}
      onCancel={onClose}
      onGo={async () => {
        await bridge.request("computers.forget", { id, there });
        onClose();
      }}
    >
      {colab ? null : (
        <label className="ask-remember">
          <input
            type="checkbox"
            checked={there}
            onChange={(event) => setThere(event.target.checked)}
          />
          <span>
            <Trans>Delete its folder on {computer} too</Trans>
          </span>
        </label>
      )}
    </Asking>
  );
}

export function StopJob({ job, onClose }: { job: FarJob; onClose(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { id, name, computer } = job;
  return (
    <Asking
      title={t`Stop this job?`}
      alert
      look={LOOK}
      note={
        computer === COLAB
          ? t`“${name}” ends now, and its machine is given back. What it had written is lost. Your other machines are not touched.`
          : t`“${name}” ends on ${computer} now. What it had written stays there. Your other jobs are not touched.`
      }
      go={t`Stop the job`}
      onCancel={onClose}
      onGo={async () => {
        await bridge.request("computers.stop", { id });
        onClose();
      }}
    >
      {null}
    </Asking>
  );
}

/** Brings what a job made (computers.html#bring). One that the person changed here is not chosen for them. */
export function BringFiles({ job, onClose }: { job: FarJob; onClose(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const read = useRequest("computers.files", { id: job.id });
  const [chosen, setChosen] = useState<Readonly<Record<string, boolean>>>({});
  const files = read.data?.files ?? [];
  const wanted = files.filter(({ path, here }) => chosen[path] ?? here === "none");
  const count = wanted.length;
  const list = useRef<HTMLUListElement>(null);
  const known = read.data !== undefined;
  useEffect(() => {
    if (known) list.current?.closest(".modal")?.querySelector<HTMLElement>(".btn-primary")?.focus();
  }, [known]);
  return (
    <Asking
      title={t`Bring its files`}
      look={LOOK}
      note={
        job.computer === COLAB
          ? t`They are copied into the project. The application keeps its own copy until you take the job out of the list.`
          : t`They are copied into the project. The copies there stay until you delete them.`
      }
      go={plural(count, { 0: "Bring them", one: "Bring # file", other: "Bring # files" })}
      blocked={count === 0}
      onCancel={onClose}
      onGo={async () => {
        await bridge.request("computers.bring", {
          id: job.id,
          paths: wanted.map(({ path }) => path),
        });
        onClose();
      }}
    >
      {read.error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {read.error}
        </p>
      )}
      <ul className="dialog-list" aria-label={t`Files`} ref={list}>
        {files.map(({ path, bytes, here }) => (
          <li key={path}>
            <label className="ask-remember">
              <input
                type="checkbox"
                checked={wanted.some((one) => one.path === path)}
                onChange={(event) => setChosen({ ...chosen, [path]: event.target.checked })}
              />
              <span className="mono">{path}</span>
            </label>
            <span className="year">
              {[
                ...(here === "changed"
                  ? [t`you changed the one here`]
                  : here === "same"
                    ? [t`you have it`]
                    : []),
                size(bytes),
              ].join(", ")}
            </span>
          </li>
        ))}
      </ul>
    </Asking>
  );
}
