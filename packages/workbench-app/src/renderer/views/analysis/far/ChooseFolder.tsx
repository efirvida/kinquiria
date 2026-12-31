import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf, useBridge } from "../../../bridge/bridge";
import { refusalOf } from "../../../bridge/refusal";
import { go } from "../../../route";
import { Asking } from "../../../ui/Asking";
import { Failure } from "../../../ui/Failure";
import { Field } from "../../../ui/Field";
import { FileIcon } from "../../../ui/FileIcon";
import { Icon } from "../../../ui/Icon";

type Look = Methods["folders.look"]["result"];
export type Machines = Methods["folders.list"]["result"]["machines"];

/** One that is given for the folder: its kind, with what is known of it. */
function MachineField({
  kinds,
  value,
  asking,
  onChange,
}: {
  kinds: Machines[number]["kinds"];
  value: string;
  asking: boolean;
  onChange(kind: string): void;
}) {
  const { t } = useLingui();
  return (
    <>
      <Field label={t`Machine`} help={t`Which ones you can have depends on your plan with Google.`}>
        {(id) => (
          <select
            className="select"
            id={id}
            data-autofocus
            disabled={asking}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          >
            {kinds.map(({ name, cores, memoryGb, gpus }) => (
              <option key={name} value={name}>
                {gpus > 0
                  ? `${name}, ${plural(gpus, { one: "# GPU", other: "# GPUs" })}`
                  : `${name}, ${plural(cores, { one: "# core", other: "# cores" })}, ${memoryGb} GB`}
              </option>
            ))}
          </select>
        )}
      </Field>
      {asking && (
        <p className="notice" role="status">
          <Icon name="clock" />
          <span>
            <Trans>Asking Google for the machine…</Trans>
          </span>
        </p>
      )}
    </>
  );
}

/** Chooses the folder of another computer where the analysis is (analysis-folder.html#choose). */
export function ChooseFolder({
  computers,
  machines,
  from,
  onClose,
}: {
  /** Those whose files can be reached. */
  computers: readonly string[];
  /** Those that give a machine for the folder. */
  machines: Machines;
  /** The one that is chosen first. */
  from: string | undefined;
  onClose(added?: string): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [computer, setComputer] = useState(from ?? computers[0] ?? "");
  const [path, setPath] = useState("");
  const kinds = machines.find((one) => one.computer === computer)?.kinds;
  const [kind, setKind] = useState<string>();
  const [making, setMaking] = useState(false);
  /** The person left before the machine came: nobody wants it. */
  const left = useRef(false);
  const [look, setLook] = useState<Look>();
  const [refused, setRefused] = useState<{ readonly text: string; readonly missing: boolean }>();
  const [asking, setAsking] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  /** The answer of a question that was left is not of what is looked at now. */
  const asked = useRef(0);
  const show = useCallback(
    /** Looks at a folder, and gives its whole path when it is there. */
    async (of: string, folder: string, make = false): Promise<string | undefined> => {
      asked.current += 1;
      const mine = asked.current;
      setAsking(true);
      setRefused(undefined);
      try {
        const found = await bridge.request("folders.look", {
          computer: of,
          path: folder,
          ...(make ? { make } : {}),
        });
        if (mine !== asked.current) return undefined;
        setLook(found);
        setPath(found.path);
        // What was pressed may not be there any more.
        field.current?.focus();
        return found.path;
      } catch (error) {
        if (mine !== asked.current) return undefined;
        setLook(undefined);
        setRefused({
          text: messageOf(error),
          missing: refusalOf(error).code === "not_found",
        });
        return undefined;
      } finally {
        if (mine === asked.current) setAsking(false);
      }
    },
    [bridge],
  );
  const isMachine = kinds !== undefined;
  useEffect(() => {
    if (computer !== "" && !isMachine) void show(computer, "");
    return () => {
      asked.current += 1;
    };
  }, [computer, isMachine, show]);

  const title = t`Work in a folder of another computer`;
  if (computers.length === 0)
    return (
      <Asking
        title={title}
        look="an-dialog"
        note={t`No computer is added yet. Add one first, by its server and your user.`}
        go={t`Add a computer…`}
        onCancel={() => onClose()}
        onGo={async () => {
          onClose();
          go("computers");
        }}
      >
        {null}
      </Asking>
    );
  const within = look?.path.endsWith("/") === true ? look.path : `${look?.path ?? ""}/`;
  /** What is written was not looked at yet: it is, before it is chosen. */
  const written = look === undefined || path.trim() !== look.path;
  const machine = kind ?? kinds?.[0]?.name ?? "";
  const getMachine = async () => {
    setMaking(true);
    try {
      const { folder } = await bridge.request("folders.machine", { computer, kind: machine });
      if (left.current) await bridge.request("folders.remove", { id: folder.id });
      else onClose(folder.id);
    } finally {
      setMaking(false);
    }
  };
  return (
    <Asking
      title={title}
      look="an-dialog"
      note={
        isMachine
          ? t`Google gives you a machine for this folder. It begins empty, and its files end with it: copy to the project what you want to keep.`
          : t`Its files stay there. You open, change and save them there.`
      }
      go={isMachine ? t`Get the machine` : t`Open this folder`}
      blocked={!isMachine && asking}
      onCancel={() => {
        left.current = true;
        onClose();
      }}
      onGo={async () => {
        if (isMachine) return getMachine();
        // It did not answer: it is asked again. What is written and was not looked at is, so that one that is not there can be made.
        if (refused !== undefined) return void (await show(computer, path));
        const there = written ? await show(computer, path) : path;
        if (there === undefined) return;
        const { folder } = await bridge.request("folders.add", { computer, path: there });
        onClose(folder.id);
      }}
    >
      <Field label={t`Computer`}>
        {(id) => (
          <select
            className="select"
            id={id}
            disabled={making}
            value={computer}
            onChange={(event) => {
              setLook(undefined);
              setPath("");
              setRefused(undefined);
              setComputer(event.target.value);
            }}
          >
            {computers.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        )}
      </Field>
      {isMachine ? (
        <MachineField kinds={kinds} value={machine} asking={making} onChange={setKind} />
      ) : (
        <>
          <Field label={t`Folder`}>
            {(id) => (
              <span className="cp-key">
                <button
                  className="btn btn-icon"
                  type="button"
                  aria-label={t`Folder above`}
                  title={t`Folder above`}
                  disabled={look?.above === undefined}
                  onClick={() => look?.above !== undefined && void show(computer, look.above)}
                >
                  <Icon name="arrow-up" />
                </button>
                <input
                  className="input mono"
                  id={id}
                  ref={field}
                  required={look !== undefined}
                  data-autofocus
                  spellCheck={false}
                  value={path}
                  onChange={(event) => {
                    setPath(event.target.value);
                    setRefused(undefined);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || !written) return;
                    event.preventDefault();
                    void show(computer, path);
                  }}
                />
              </span>
            )}
          </Field>
          {refused !== undefined ? (
            <Failure>
              <span>{refused.text}</span>
              {refused.missing && (
                <button
                  className="btn btn-sm"
                  type="button"
                  disabled={asking}
                  onClick={() => void show(computer, path, true)}
                >
                  <Trans>Make this folder</Trans>
                </button>
              )}
            </Failure>
          ) : look === undefined ? (
            asking && (
              <p className="notice" role="status">
                <Icon name="clock" />
                <span>
                  <Trans>Asking {computer}…</Trans>
                </span>
              </p>
            )
          ) : (
            <ul className="an-folders" aria-label={t`Folders in ${look.path}`}>
              {look.folders.map((name) => (
                <li key={name}>
                  <button
                    className="tree-row"
                    type="button"
                    onClick={() => void show(computer, `${within}${name}`)}
                  >
                    <FileIcon name={name} folder />
                    <span className="label">{name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Asking>
  );
}
