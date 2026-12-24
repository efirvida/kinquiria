import { useLingui } from "@lingui/react/macro";
import { useMemo, useRef, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { baseName, dirName } from "../../ui/paths";
import { ChooseDialog } from "../notes/ChooseDialog";
import type { AttachedFile } from "./types";

/** What is read of a file of the computer; the server gives the agent no more of it (`ATTACHED_LIMITS`). */
const HEAD_BYTES = 128_000;
const FILES = 10;

/** The beginning of a file the person chose, read once; without `text` when it is not text. */
async function readOnce(file: File): Promise<AttachedFile> {
  const cut = file.size > HEAD_BYTES;
  const bytes = await file.slice(0, HEAD_BYTES).arrayBuffer();
  try {
    // `stream`: a character cut at the end is left out, not an error.
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: cut });
    return text.includes("\0") ? { name: file.name } : { name: file.name, text, cut };
  } catch {
    return { name: file.name };
  }
}

/** The files that go with the next message. */
export function useAttached() {
  const [files, setFiles] = useState<readonly AttachedFile[]>([]);
  const add = (more: readonly AttachedFile[]) =>
    setFiles((before) => {
      const has = ({ name, path }: AttachedFile) =>
        before.some((one) => (path === undefined ? one.name === name : one.path === path));
      return [...before, ...more.filter((file) => !has(file))].slice(0, FILES);
    });
  return {
    files,
    add,
    addChosen: async (chosen: Iterable<File>) => add(await Promise.all([...chosen].map(readOnce))),
    remove: (file: AttachedFile) => setFiles((before) => before.filter((one) => one !== file)),
    clear: () => setFiles([]),
  };
}
export type Attached = ReturnType<typeof useAttached>;

function PickFile({ onPick, onClose }: { onPick(file: AttachedFile): void; onClose(): void }) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const { data, loading, error } = useRequest("files.find", { query, limit: 50 });
  const rows = useMemo(
    () =>
      (data?.files ?? []).map(({ path }) => ({
        key: path,
        name: baseName(path),
        meta: dirName(path),
      })),
    [data],
  );
  return (
    <ChooseDialog
      title={t`Attach a file`}
      search={t`Search the files of the project`}
      action={t`Attach`}
      rows={rows}
      query={query}
      onQuery={setQuery}
      loading={loading}
      failure={error}
      empty={t`This project has no files yet.`}
      onPick={({ key, name }) => onPick({ name, path: key })}
      onClose={onClose}
    />
  );
}

/** "Attach a file" of a message box: one of the project, or one of the computer, read once. */
export function AttachButton({
  attached,
  disabled,
  className = "btn btn-ghost btn-icon btn-sm",
}: {
  attached: Attached;
  disabled?: string | undefined;
  className?: string;
}) {
  const { t } = useLingui();
  const [picking, setPicking] = useState(false);
  const chosen = useRef<HTMLInputElement>(null);
  const label = t`Attach a file`;
  return (
    <>
      <MenuButton
        label={label}
        name={label}
        title={label}
        className={className}
        disabled={disabled}
        align="start"
        rows={[
          { label: t`A file of this project…`, icon: "folder", run: () => setPicking(true) },
          {
            label: t`A file from this computer…`,
            icon: "upload",
            run: () => chosen.current?.click(),
          },
        ]}
      >
        <Icon name="paperclip" />
      </MenuButton>
      <input
        ref={chosen}
        type="file"
        multiple
        hidden
        aria-label={t`A file from this computer`}
        onChange={({ target }) => {
          const files = [...(target.files ?? [])];
          // The same file can be chosen again.
          target.value = "";
          void attached.addChosen(files);
        }}
      />
      {picking && (
        <PickFile
          onPick={(file) => {
            attached.add([file]);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}

/** The files of a message, in its box (they can be taken out) and once it is sent (`given`: how much the agent got). */
export function AttachedList({
  files,
  onRemove,
}: {
  files: readonly (AttachedFile & { readonly given?: "whole" | "part" | "name" })[];
  onRemove?(file: AttachedFile): void;
}) {
  const { t } = useLingui();
  if (files.length === 0) return null;
  return (
    <ul className="ag-files" aria-label={t`Attached files`}>
      {files.map((file) => {
        const { name, path, given } = file;
        const part = given === "part" || (given === undefined && file.cut === true);
        const nameOnly =
          given === "name" ||
          (given === undefined && path === undefined && file.text === undefined);
        return (
          <li key={path ?? name} className="chip" title={path ?? t`From this computer`}>
            <Icon name="file" />
            <span className="trunc">{name}</span>
            {(part || nameOnly) && (
              <span className="meta">
                {part ? t`only its beginning` : t`not text: only its name`}
              </span>
            )}
            {onRemove !== undefined && (
              <button
                className="btn btn-ghost btn-icon btn-sm"
                type="button"
                aria-label={t`Take out ${name}`}
                title={t`Take out ${name}`}
                onClick={() => onRemove(file)}
              >
                <Icon name="x" />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
