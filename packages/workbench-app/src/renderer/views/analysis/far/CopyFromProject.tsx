import { useLingui } from "@lingui/react/macro";
import { useEffect, useMemo, useRef, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../../bridge/bridge";
import { Asking } from "../../../ui/Asking";
import { Field } from "../../../ui/Field";
import { Icon } from "../../../ui/Icon";
import { dirName, formatBytes } from "../../../ui/paths";
import { useDebounced } from "../../../ui/useDebounced";
import type { FarSession } from "./useFarFolders";

/** Copies a file or a folder of the project to the folder of there. To leave stops it, and what went stays. */
export function CopyFromProject({
  folder,
  into,
  onCopied,
  onClose,
}: {
  folder: FarSession["folder"];
  /** The folder that is chosen in the tree. */
  into: string;
  onCopied(path: string): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [path, setPath] = useState("");
  const [to, setTo] = useState(into);
  // The files of the project are offered while the person writes, and the folders where they are.
  const found = useRequest("files.find", { query: useDebounced(path.trim(), 150), limit: 50 });
  const offered = useMemo(() => {
    const files = (found.data?.files ?? []).map((file) => file.path);
    return [...new Set([...files, ...files.map(dirName).filter((name) => name !== "")])];
  }, [found.data]);
  const [copy] = useState(() => crypto.randomUUID());
  const [going, setGoing] = useState<{ readonly bytes: number; readonly of?: number }>();
  const field = useRef<HTMLInputElement>(null);
  const isGoing = going !== undefined;
  useEffect(() => {
    if (!isGoing) field.current?.focus();
  }, [isGoing]);
  useEvent("folders.copied", (said) => {
    if (said.copy === copy) setGoing((now) => (now === undefined ? now : said));
  });
  const gone = formatBytes(going?.bytes ?? 0);
  const all = formatBytes(going?.of ?? 0);
  const text = (id: string, value: string, change: (next: string) => void) => (
    <input
      className="input mono"
      id={id}
      spellCheck={false}
      disabled={isGoing}
      value={value}
      onChange={(event) => change(event.target.value)}
    />
  );
  return (
    <Asking
      title={t`Copy from the project`}
      look="an-dialog"
      note={t`The files of the project stay as they are.`}
      go={t`Copy`}
      onCancel={() => {
        if (isGoing) void bridge.request("folders.leave", { copy });
        onClose();
      }}
      onGo={async () => {
        setGoing({ bytes: 0 });
        try {
          const sent = await bridge.request("folders.send", {
            copy,
            id: folder.id,
            path: path.trim(),
            to: to.trim(),
          });
          onCopied(sent.path);
        } finally {
          setGoing(undefined);
        }
      }}
    >
      <Field label={t`File or folder of the project`}>
        {(id) => (
          <>
            <input
              className="input mono"
              id={id}
              ref={field}
              required
              list={`${id}-files`}
              data-autofocus
              spellCheck={false}
              disabled={isGoing}
              value={path}
              onChange={(event) => setPath(event.target.value)}
            />
            <datalist id={`${id}-files`}>
              {offered.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </>
        )}
      </Field>
      <Field label={t`Folder of ${folder.name}`} help={t`It is made if it is not there.`}>
        {(id) => text(id, to, setTo)}
      </Field>
      {isGoing && (
        <p className="notice" role="status">
          <Icon name="clock" />
          <span>
            {going.of === undefined ? t`Counting its files…` : t`${gone} of ${all} copied.`}
          </span>
        </p>
      )}
    </Asking>
  );
}
