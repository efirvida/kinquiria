import { useLingui } from "@lingui/react/macro";
import { useMemo, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { baseName, dirName } from "../../ui/paths";
import { ChooseDialog } from "./ChooseDialog";

/** Chooses one file of the project, by the words of its path. */
export function PickFile({
  title,
  action,
  without,
  only,
  note,
  onPick,
  onClose,
}: {
  title: string;
  action: string;
  /** A file that is not offered: the one it is chosen for. */
  without?: string;
  /** The files that can be chosen, as Search in files takes them: "*.png, figures/"; all of them without it. */
  only?: string;
  /** What can be chosen and what cannot, under the list. */
  note?: string;
  onPick(path: string): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const { data, loading, error } = useRequest("files.find", {
    query,
    limit: 50,
    ...(only === undefined ? {} : { only }),
  });
  const rows = useMemo(
    () =>
      (data?.files ?? [])
        .filter(({ path }) => path !== without)
        .map(({ path }) => ({ key: path, name: baseName(path), meta: dirName(path) })),
    [data, without],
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
      note={note}
      {...(only === undefined ? { empty: t`This project has no files yet.` } : {})}
      onPick={({ key }) => onPick(key)}
      onClose={onClose}
    />
  );
}
