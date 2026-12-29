import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf, useBridge } from "../../../bridge/bridge";
import { go } from "../../../route";
import { Asking } from "../../../ui/Asking";
import { Field } from "../../../ui/Field";
import { FileIcon } from "../../../ui/FileIcon";
import { Icon } from "../../../ui/Icon";

type Look = Methods["folders.look"]["result"];

/** Chooses the folder of another computer where the analysis is (analysis-folder.html#choose). */
export function ChooseFolder({
  computers,
  from,
  onClose,
}: {
  /** Those whose files can be reached. */
  computers: readonly string[];
  /** The one that is chosen first. */
  from: string | undefined;
  onClose(added?: string): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [computer, setComputer] = useState(from ?? computers[0] ?? "");
  const [path, setPath] = useState("");
  const [look, setLook] = useState<Look>();
  const [refused, setRefused] = useState<string>();
  const [asking, setAsking] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  /** The answer of a question that was left is not of what is looked at now. */
  const asked = useRef(0);
  const show = useCallback(
    async (of: string, folder: string) => {
      asked.current += 1;
      const mine = asked.current;
      setAsking(true);
      setRefused(undefined);
      try {
        const found = await bridge.request("folders.look", { computer: of, path: folder });
        if (mine !== asked.current) return;
        setLook(found);
        setPath(found.path);
        // What was pressed may not be there any more.
        field.current?.focus();
      } catch (error) {
        if (mine !== asked.current) return;
        setLook(undefined);
        setRefused(messageOf(error));
      } finally {
        if (mine === asked.current) setAsking(false);
      }
    },
    [bridge],
  );
  useEffect(() => {
    if (computer !== "") void show(computer, "");
    return () => {
      asked.current += 1;
    };
  }, [computer, show]);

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
  return (
    <Asking
      title={title}
      look="an-dialog"
      note={t`Its files stay there. You open, change and save them there.`}
      go={t`Open this folder`}
      blocked={asking}
      onCancel={() => onClose()}
      onGo={async () => {
        // It did not answer: it is asked again.
        if (refused !== undefined) return show(computer, path);
        const { folder } = await bridge.request("folders.add", { computer, path });
        onClose(folder.id);
      }}
    >
      <Field label={t`Computer`}>
        {(id) => (
          <select
            className="select"
            id={id}
            value={computer}
            onChange={(event) => {
              setLook(undefined);
              setPath("");
              setComputer(event.target.value);
            }}
          >
            {computers.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        )}
      </Field>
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
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          <span>{refused}</span>
        </p>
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
    </Asking>
  );
}
