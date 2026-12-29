import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { lineOf, messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { saySentence } from "../../i18n/server-said";
import { Asking } from "../../ui/Asking";
import { Command } from "../../ui/Command";
import { Field } from "../../ui/Field";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { ServiceFields } from "./ServiceFields";
import { ServiceNeeds } from "./ServiceNeeds";
import type { Computer, FarJob, Offer, Settings, Traits } from "./types";

export const LOOK = "an-dialog";

/** The folder of the work there, and the lines before each job. A machine that ends with its job has no folder to choose. */
function Place({
  runsOn,
  focused = false,
  folder,
  before,
  onFolder,
  onBefore,
}: {
  runsOn: Traits["runsOn"];
  /** It appears in a window that is open already, and is what is written next. */
  focused?: boolean;
  folder: string;
  before: string;
  onFolder(text: string): void;
  onBefore(text: string): void;
}) {
  const { t } = useLingui();
  const ends = runsOn === "own-machines";
  const first = useRef<HTMLInputElement>(null);
  const lines = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focused) (first.current ?? lines.current)?.focus();
  }, [focused]);
  return (
    <>
      {!ends && (
        <Field
          label={t`Folder for the work there`}
          help={
            runsOn === "machine"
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
            data-autofocus={ends ? true : undefined}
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

/** Adds a computer (computers.html#new): it connects first, and then says where the work goes. */
export function AddComputer({
  services,
  onClose,
}: {
  services: readonly Offer[];
  onClose(added?: string): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [chosen, setChosen] = useState<string>();
  const offer = services.find(({ id }) => id === chosen) ?? services[0];
  const [written, setWritten] = useState<Settings>({});
  const [called, setCalled] = useState("");
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState<{ said: string; line: string | undefined }>();
  const [answer, setAnswer] = useState<Methods["computers.look"]["result"]>();
  const [folder, setFolder] = useState("");
  const [before, setBefore] = useState("");
  /** It was looked at, and something has to be done here first. */
  const unmet = answer !== undefined && answer.found === undefined;
  const field = useRef<HTMLInputElement>(null);
  const kind = useRef<HTMLSelectElement>(null);
  /** What was asked last: the answer of a question that was left is not of what is written now. */
  const asked = useRef(0);
  // The answer comes with the button that asked for it switched off: the keyboard goes to what is written next.
  useEffect(() => {
    if (refused !== undefined || unmet) (field.current ?? kind.current)?.focus();
  }, [refused, unmet]);
  // A service with nothing to write is looked at at once.
  const asks = (offer?.fields.length ?? 0) > 0;
  const address = (settings: Settings) =>
    settings[offer?.fields.find(({ is }) => is === "needed")?.id ?? ""]?.trim() ?? "";
  const nameOf = (settings: Settings) => offer?.only ?? (called.trim() || address(settings));
  const connect = async (service: string) => {
    asked.current += 1;
    const mine = asked.current;
    setRefused(undefined);
    setAsking(true);
    try {
      // What was copied from a terminal is taken as it is.
      const { settings } = await bridge.request("computers.written", {
        service,
        settings: written,
      });
      if (mine !== asked.current) return;
      setWritten(settings);
      const only = services.find(({ id }) => id === service)?.only;
      const name = only ?? nameOf(settings);
      const said = await bridge.request("computers.look", { service, name, settings });
      if (mine !== asked.current) return;
      setAnswer(said);
      setFolder(said.found?.folder ?? "");
    } catch (error) {
      if (mine === asked.current) setRefused({ said: messageOf(error), line: lineOf(error) });
    } finally {
      if (mine === asked.current) setAsking(false);
    }
  };
  const looking = useRef(connect);
  looking.current = connect;
  const found = answer?.found;
  // What it needs is done in a terminal: it is looked at again when the person comes back.
  const waits = !asks && found === undefined && !asking ? offer?.id : undefined;
  useEffect(() => {
    if (waits === undefined) return;
    const look = () => void looking.current(waits);
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [waits]);
  const again = () => {
    asked.current += 1;
    setAsking(false);
    setAnswer(undefined);
    setRefused(undefined);
  };
  const needs = answer?.needs ?? (asking ? offer?.needs : undefined) ?? [];
  const name = nameOf(written);
  const { version = "", traits } = found ?? {};
  return (
    <Asking
      title={t`Add a computer`}
      look={LOOK}
      go={found !== undefined ? t`Add it` : asks ? t`Connect` : t`Look again`}
      blocked={asking || offer === undefined}
      onCancel={() => onClose()}
      onGo={async () => {
        if (offer === undefined) return;
        const service = offer.id;
        if (found === undefined) return connect(service);
        await bridge.request("computers.add", { service, name, folder, before, settings: written });
        onClose(name);
      }}
    >
      {services.length > 1 && (
        <Field label={t`What it is`}>
          {(id) => (
            <select
              className="select"
              id={id}
              ref={kind}
              value={offer?.id}
              onChange={(event) => {
                const service = event.target.value;
                setChosen(service);
                again();
                setBefore("");
                if (services.find(({ id: one }) => one === service)?.fields.length === 0)
                  void connect(service);
              }}
            >
              {services.map((one) => (
                <option key={one.id} value={one.id}>
                  {saySentence(one.name)}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      {offer !== undefined && offer.note !== "" && (
        <p className="meta">{saySentence(offer.note)}</p>
      )}
      {offer !== undefined && needs.length > 0 && (
        <ServiceNeeds service={offer.id} needs={needs} onSigned={() => void connect(offer.id)} />
      )}
      {offer !== undefined && asks && (
        <ServiceFields
          offer={offer}
          written={written}
          first={field}
          onWrite={(next) => {
            setWritten(next);
            again();
          }}
          onSpread={(next, from) => setWritten((now) => (now === from ? next : now))}
          beside={
            <Field label={t`Name here`}>
              {(id) => (
                <input
                  className="input"
                  id={id}
                  maxLength={80}
                  placeholder={address(written)}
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
      {asking && asks && (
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
          <span>{refused.said}</span>
        </p>
      )}
      {refused?.line !== undefined && <Command line={refused.line} />}
      {found !== undefined && traits !== undefined && (
        <>
          {traits.runsOn !== "own-machines" && (
            <p className="notice is-ok" role="status">
              <Icon name="check" />
              <span>
                {traits.runsOn === "machine"
                  ? t`It has no queue: a job starts at once. ${version}, ${plural(found.cores ?? 0, { one: "# core", other: "# cores" })} and ${found.memoryGb ?? 0} GB of memory.`
                  : t`It has ${traits.program} ${version}, and your account can use ${plural(found.queues, { one: "# queue", other: "# queues" })}.`}
              </span>
            </p>
          )}
          <Place
            runsOn={traits.runsOn}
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

export function ChangeComputer({
  computer,
  services,
  onClose,
}: {
  computer: Computer;
  services: readonly Offer[];
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { name } = computer;
  const offer = services.find(({ id }) => id === computer.service);
  const [written, setWritten] = useState(computer.settings);
  const [folder, setFolder] = useState(computer.folder);
  const [before, setBefore] = useState(computer.before);
  return (
    <Asking
      title={t`Change ${name}`}
      look={LOOK}
      go={t`Save`}
      onCancel={onClose}
      onGo={async () => {
        await bridge.request("computers.change", { name, folder, before, settings: written });
        onClose();
      }}
    >
      {offer !== undefined && offer.fields.length > 0 && (
        <ServiceFields
          offer={offer}
          written={written}
          onWrite={setWritten}
          onSpread={(next, from) => setWritten((now) => (now === from ? next : now))}
        />
      )}
      <Place
        runsOn={computer.traits.runsOn}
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
  const { runsOn, holder } = computer.traits;
  return (
    <Asking
      title={t`Take ${name} out?`}
      alert
      look={LOOK}
      note={
        runsOn === "own-machines"
          ? going === 0
            ? t`It is forgotten here. Nothing changes in your ${holder} account.`
            : t`It is forgotten here. ${plural(going, { one: "The job goes on", other: "The # jobs go on" })} until ${holder} ends the machine, and what it makes will not come here.`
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
  const ends = job.traits.runsOn === "own-machines";
  const kept = files.filter(({ path }) => brought.includes(path)).length;
  const made =
    files.length === 0
      ? ""
      : t`It made ${plural(files.length, { one: "# file", other: "# files" })}, and ${kept} of them are in the project; those stay.`;
  const gone = ends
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
      {ends ? null : (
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

export function StopJob({
  name,
  computer,
  ends = false,
  onStop,
  onClose,
}: {
  name: string;
  computer: string;
  /** Its machine is of the job, and ends with it. */
  ends?: boolean;
  onStop(): Promise<unknown>;
  onClose(): void;
}) {
  const { t } = useLingui();
  return (
    <Asking
      title={t`Stop this job?`}
      alert
      look={LOOK}
      note={
        ends
          ? t`“${name}” ends now, and its machine is given back. What it had written is lost. Your other machines are not touched.`
          : t`“${name}” ends on ${computer} now. What it had written stays there. Your other jobs are not touched.`
      }
      go={t`Stop the job`}
      onCancel={onClose}
      onGo={async () => {
        await onStop();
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
        job.traits.runsOn === "own-machines"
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
