import { useLingui } from "@lingui/react/macro";
import { useMemo, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { baseName, dirName } from "../../ui/paths";
import { ChooseDialog } from "../notes/ChooseDialog";

/** Chooses one file of the project, by the words of its path. */
export function PickFile({
  title,
  action,
  without,
  only,
  onPick,
  onClose,
}: {
  title: string;
  action: string;
  /** A file that is not offered: the one it is chosen for. */
  without?: string;
  /** The files that can be chosen, by their path; all of them without it. */
  only?: RegExp;
  onPick(path: string): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const { data, loading, error } = useRequest("files.find", { query, limit: 50 });
  const rows = useMemo(
    () =>
      (data?.files ?? [])
        .filter(({ path }) => path !== without && only?.test(path) !== false)
        .map(({ path }) => ({ key: path, name: baseName(path), meta: dirName(path) })),
    [data, without, only],
  );
  return (
    <ChooseDialog
      title={title}
      search={t`Search the files of the project`}
      action={action}
      rows={rows}
      query={query}
      onQuery={setQuery}
      loading={loading}
      failure={error}
      {...(only === undefined ? { empty: t`This project has no files yet.` } : {})}
      onPick={({ key }) => onPick(key)}
      onClose={onClose}
    />
  );
}
