import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Ask } from "../../ui/Ask";
import { Icon, type IconName } from "../../ui/Icon";
import { useTrash } from "../../ui/useTrash";

type Use = Methods["results.uses"]["result"]["uses"][number];

const ICONS: Record<Use["kind"], IconName> = {
  claim: "list-checks",
  note: "note",
  manuscript: "file-text",
  map: "map",
  figure: "image",
  notebook: "notebook",
  file: "file-text",
};

/** Before a kept result is deleted (files.html#kept-delete): while something names it, what does is said and nothing is deleted. */
export function KeptAsk({
  path,
  revision,
  onClose,
  onDeleted,
}: {
  path: string;
  /** The bytes the person has in front of them. */
  revision: string | undefined;
  onClose(): void;
  onDeleted(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [data, setData] = useState<Methods["results.uses"]["result"]>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const trash = useTrash();
  // Looked for each time it is asked: what was true a moment ago is not enough to delete by.
  useEffect(() => {
    let live = true;
    bridge.request("results.uses", { path }).then(
      (found) => live && setData(found),
      (failure: unknown) => live && setProblem(messageOf(failure)),
    );
    return () => {
      live = false;
    };
  }, [bridge, path]);
  const name = path.slice(path.lastIndexOf("/") + 1);
  const said = ({ kind, name: used }: Use) =>
    kind === "claim" ? t`Claim ${used}` : kind === "note" ? t`Note: ${used}` : used;

  if (data !== undefined && data.uses.length > 0)
    return (
      <Ask
        title={t`${name} is in use`}
        note={t`It cannot be deleted while something in the project rests on it. Take it out of these first:`}
        onCancel={onClose}
        actions={[{ label: t`Close`, focus: true, run: onClose }]}
      >
        <ul className="fx-checks">
          {data.uses.map((use) => (
            <li key={`${use.kind} ${use.name}`}>
              <Icon name={ICONS[use.kind]} />
              {said(use)}
            </li>
          ))}
        </ul>
      </Ask>
    );

  const remove = () => {
    if (revision === undefined) return;
    setBusy(true);
    bridge
      .request("results.delete", { path, revision, ...trash.params })
      .then(onDeleted, (failure: unknown) => {
        setBusy(false);
        trash.failed(failure);
        setProblem(messageOf(failure));
      });
  };
  return (
    <Ask
      title={t`Delete ${name}?`}
      note={
        data === undefined ? (
          <Trans>Looking for what uses it…</Trans>
        ) : trash.toTrash ? (
          data.incomplete ? (
            <Trans>
              Nothing that was looked at uses <b>{name}</b>, but the project has more files than
              were looked at. It goes to the trash of this computer with the record of what made it.
            </Trans>
          ) : (
            <Trans>
              Nothing in the project uses <b>{name}</b>. It goes to the trash of this computer with
              the record of what made it.
            </Trans>
          )
        ) : data.incomplete ? (
          <Trans>
            Nothing that was looked at uses <b>{name}</b>, but the project has more files than were
            looked at. It is deleted with the record of what made it. This cannot be undone.
          </Trans>
        ) : (
          <Trans>
            Nothing in the project uses <b>{name}</b>. It is deleted with the record of what made
            it. This cannot be undone.
          </Trans>
        )
      }
      error={problem === undefined ? undefined : [t`The file could not be deleted`, problem]}
      onCancel={onClose}
      actions={[
        { label: t`Cancel`, focus: true, run: onClose },
        {
          label: trash.action,
          look: "danger",
          icon: "trash",
          busy: busy || data === undefined || revision === undefined,
          run: remove,
        },
      ]}
    />
  );
}
