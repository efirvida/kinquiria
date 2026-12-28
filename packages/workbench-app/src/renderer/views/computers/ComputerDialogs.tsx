import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { Asking } from "../../ui/Asking";
import { Field } from "../../ui/Field";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import type { Computer, FarJob } from "./types";

const LOOK = "an-dialog";

/** The folder of the work there, and the lines before each job. */
function Place({
  focused = false,
  folder,
  before,
  onFolder,
  onBefore,
}: {
  /** It appears in a window that is open already, and is what is written next. */
  focused?: boolean;
  folder: string;
  before: string;
  onFolder(text: string): void;
  onBefore(text: string): void;
}) {
  const { t } = useLingui();
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focused) first.current?.focus();
  }, [focused]);
  return (
    <>
      <Field
        label={t`Folder for the work there`}
        help={t`It is made if it is not there. The nodes have to see it, which many do not do with your home folder.`}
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
      <Field label={t`Lines before each job`}>
        {(id) => (
          <textarea
            className="textarea mono"
            id={id}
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

/** Adds a computer (computers.html#new): it connects first, and then says where the work goes. */
export function AddComputer({ onClose }: { onClose(added?: string): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [host, setHost] = useState("");
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState<string>();
  const [found, setFound] = useState<{ version: string; queues: number }>();
  const [folder, setFolder] = useState("");
  const [before, setBefore] = useState("");
  const field = useRef<HTMLInputElement>(null);
  // The answer comes with the button that asked for it switched off: the keyboard goes to what is written next.
  useEffect(() => {
    if (refused !== undefined) field.current?.focus();
  }, [refused]);
  const name = host.trim().replace(/^ssh\s+/, "");
  const connect = async () => {
    setRefused(undefined);
    setAsking(true);
    try {
      const answer = await bridge.request("computers.look", { name });
      setFound(answer);
      setFolder(answer.folder);
    } catch (error) {
      setRefused(messageOf(error));
    } finally {
      setAsking(false);
    }
  };
  const version = found?.version ?? "";
  return (
    <Asking
      title={t`Add a computer`}
      look={LOOK}
      go={found === undefined ? t`Connect` : t`Add it`}
      onCancel={() => onClose()}
      onGo={async () => {
        if (found === undefined) return connect();
        await bridge.request("computers.add", { name, folder, before });
        onClose(name);
      }}
    >
      <Field
        label={t`What you write after ssh`}
        help={t`It connects as your terminal does, with your keys and your settings. They are not read or kept here.`}
      >
        {(id) => (
          <input
            className="input mono"
            id={id}
            required
            data-autofocus
            spellCheck={false}
            autoCapitalize="none"
            ref={field}
            value={host}
            onChange={(event) => {
              setHost(event.target.value);
              setFound(undefined);
              setRefused(undefined);
            }}
          />
        )}
      </Field>
      {asking && (
        <p className="notice" role="status">
          <Icon name="clock" />
          <span>
            <Trans>Asking {name} what it has…</Trans>
          </span>
        </p>
      )}
      {refused !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          <span>
            {refused}{" "}
            {/publickey|password|denied/i.test(refused) ? (
              <Trans>
                It needs a key: nobody can type a password here. Try ssh {name} in a terminal until
                it does not ask you anything.
              </Trans>
            ) : (
              /^ssh /.test(refused) && (
                <Trans>Try ssh {name} in a terminal until it does not ask you anything.</Trans>
              )
            )}
          </span>
        </p>
      )}
      {found !== undefined && (
        <>
          <p className="notice is-ok" role="status">
            <Icon name="check" />
            <span>
              {t`It has Slurm ${version}, and your account can use ${plural(found.queues, { one: "# queue", other: "# queues" })}.`}
            </span>
          </p>
          <Place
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
  const [folder, setFolder] = useState(computer.folder);
  const [before, setBefore] = useState(computer.before);
  return (
    <Asking
      title={t`Change ${name}`}
      look={LOOK}
      go={t`Save`}
      onCancel={onClose}
      onGo={async () => {
        await bridge.request("computers.change", { name, folder, before });
        onClose();
      }}
    >
      <Place folder={folder} before={before} onFolder={setFolder} onBefore={setBefore} />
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
        going === 0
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

export function StopJob({ job, onClose }: { job: FarJob; onClose(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { id, name, computer } = job;
  return (
    <Asking
      title={t`Stop this job?`}
      alert
      look={LOOK}
      note={t`“${name}” ends on ${computer} now. What it had written stays there. Your other jobs are not touched.`}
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
      note={t`They are copied into the project. The copies there stay until you delete them.`}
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
