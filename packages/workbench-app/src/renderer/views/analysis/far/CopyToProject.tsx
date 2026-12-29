import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../../bridge/bridge";
import { Asking } from "../../../ui/Asking";
import { Field } from "../../../ui/Field";
import { Icon } from "../../../ui/Icon";
import { formatBytes } from "../../../ui/paths";
import type { Entry } from "../../files/types";
import type { FarSession } from "./useFarFolders";

/** Copies a file or a folder of there into the project, with where it comes from. To leave stops it, and what came stays. */
export function CopyToProject({
  folder,
  entry,
  onCopied,
  onClose,
}: {
  folder: FarSession["folder"];
  entry: Pick<Entry, "path" | "name" | "kind">;
  onCopied(path: string): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [to, setTo] = useState(`data/${folder.name}`);
  const [copy] = useState(() => crypto.randomUUID());
  const [going, setGoing] = useState<number>();
  // What was refused is settled in the field, that could not be written in meanwhile.
  const field = useRef<HTMLInputElement>(null);
  const isGoing = going !== undefined;
  useEffect(() => {
    if (!isGoing) field.current?.focus();
  }, [isGoing]);
  const measured = useRequest("folders.measure", { id: folder.id, path: entry.path });
  useEvent("folders.copied", (said) => {
    if (said.copy === copy) setGoing((now) => (now === undefined ? now : said.bytes));
  });
  const { files, bytes = 0 } = measured.data ?? {};
  const all = formatBytes(bytes);
  const about =
    files === undefined
      ? t`Counting its files…`
      : entry.kind === "dir"
        ? `${plural(files, { one: "# file", other: "# files" })}, ${all}`
        : all;
  const here = formatBytes(going ?? 0);
  return (
    <Asking
      title={t`Copy ${entry.name} to the project`}
      look="an-dialog"
      note={t`Where it comes from is written down with it: the computer, the folder and what was run.`}
      go={t`Copy`}
      blocked={files === undefined || files === 0}
      onCancel={() => {
        if (isGoing) void bridge.request("folders.leave", { copy });
        onClose();
      }}
      onGo={async () => {
        setGoing(0);
        try {
          const { path } = await bridge.request("folders.bring", {
            copy,
            id: folder.id,
            path: entry.path,
            to: to.trim(),
          });
          onCopied(path);
        } finally {
          setGoing(undefined);
        }
      }}
    >
      {measured.error === undefined ? (
        <p className="meta tnum">{about}</p>
      ) : (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          <span>{measured.error}</span>
        </p>
      )}
      <Field label={t`Folder of the project`} help={t`It is made if it is not there.`}>
        {(id) => (
          <input
            className="input mono"
            id={id}
            data-autofocus
            ref={field}
            spellCheck={false}
            disabled={isGoing}
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        )}
      </Field>
      {isGoing && (
        <p className="notice" role="status">
          <Icon name="clock" />
          <span>{t`${here} of ${all} copied.`}</span>
        </p>
      )}
    </Asking>
  );
}
