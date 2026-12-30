import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useRequest } from "../../bridge/bridge";
import { Ask } from "../../ui/Ask";
import { useTrash } from "../../ui/useTrash";
import { extensionOf } from "./menus";

/** Asked before a file or a folder is deleted. A refusal of the server stays in the question, in words. */
export function DeleteAsk({
  name,
  dir,
  others = [],
  unsaved,
  path,
  onCancel,
  onConfirm,
}: {
  name: string;
  dir: boolean;
  /** The names of the others that are deleted with it. */
  others?: readonly string[];
  /** The file, or one of the folder, is open with text that is not saved: it goes too. */
  unsaved: boolean;
  /** The file, when it is only one: its versions are asked for. */
  path?: string | undefined;
  onCancel(): void;
  /** Deletes it; it throws what the server refused. */
  onConfirm(how: { readonly forGood?: true }): Promise<void>;
}) {
  const { t, i18n } = useLingui();
  const trash = useTrash();
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string>();
  const shown = dir ? `${name}/` : name;
  const several = others.length > 0;
  const count = others.length + 1;
  const named = [shown, ...others];
  const folders = named.some((one) => one.endsWith("/"));
  const history = useRequest("history.list", path === undefined ? null : { path });
  const kept = (history.data?.versions.length ?? 0) + (history.data?.named.length ?? 0) > 0;
  const names = new Intl.ListFormat(i18n.locale).format(
    named.length > 5
      ? [...named.slice(0, 4), t`${plural(named.length - 4, { other: "# more" })}`]
      : named,
  );
  const confirm = () => {
    setBusy(true);
    onConfirm(trash.params).catch((failure: unknown) => {
      const message = messageOf(failure);
      const sentence = message.charAt(0).toUpperCase() + message.slice(1);
      setRefusal(/[.!?]$/.test(sentence) ? sentence : `${sentence}.`);
      trash.failed(failure);
      setBusy(false);
    });
  };
  return (
    <Ask
      title={several ? t`Delete ${plural(count, { other: "# items" })}?` : t`Delete ${shown}?`}
      note={
        several ? (
          <>
            {trash.toTrash ? (
              <Trans>
                <b>{names}</b> go to the trash of this computer.
              </Trans>
            ) : (
              <Trans>
                <b>{names}</b> are deleted from the project. This cannot be undone.
              </Trans>
            )}{" "}
            {folders && <Trans>The folders go with all that is in them.</Trans>}{" "}
            {unsaved && <Trans>The changes that are not saved are lost.</Trans>}
          </>
        ) : dir ? (
          <>
            {trash.toTrash ? (
              <Trans>
                <b>{shown}</b> goes to the trash of this computer with all that is in it.
              </Trans>
            ) : (
              <Trans>
                <b>{shown}</b> is deleted from the project with all that is in it. This cannot be
                undone.
              </Trans>
            )}{" "}
            {unsaved && <Trans>The changes that are not saved are lost.</Trans>}
          </>
        ) : trash.toTrash ? (
          unsaved ? (
            <Trans>
              <b>{shown}</b> goes to the trash of this computer. Its changes that are not saved are
              lost.
            </Trans>
          ) : (
            <Trans>
              <b>{shown}</b> goes to the trash of this computer.
            </Trans>
          )
        ) : unsaved ? (
          <Trans>
            <b>{shown}</b> is deleted from the project, and so are its changes that are not saved.
            This cannot be undone.
          </Trans>
        ) : (
          <Trans>
            <b>{shown}</b> is deleted from the project. This cannot be undone.
          </Trans>
        )
      }
      error={
        refusal === undefined
          ? undefined
          : [
              several
                ? t`Not everything could be deleted`
                : dir
                  ? t`The folder could not be deleted`
                  : t`The file could not be deleted`,
              refusal,
            ]
      }
      onCancel={onCancel}
      actions={[
        { label: t`Cancel`, focus: true, run: onCancel },
        { label: trash.action, look: "danger", icon: "trash", busy, run: confirm },
      ]}
    >
      {kept && (
        <p className="meta">
          <Trans>
            The versions of its text stay in the project. A new file with this name and in this
            place has them.
          </Trans>
        </p>
      )}
    </Ask>
  );
}

/** Asked before going to another place of the application: only the person changes workspace (ADR-0060 §4b). */
export function LeaveAsk({
  name,
  onCancel,
  onLeave,
}: {
  /** The place, as the bar of the application names it. */
  name: string;
  onCancel(): void;
  /** `remember`: not to be asked again for this place. Cancelling remembers nothing. */
  onLeave(remember: boolean): void;
}) {
  const { t } = useLingui();
  const [remember, setRemember] = useState(false);
  return (
    <Ask
      title={t`Open in ${name}?`}
      note={
        <Trans>You leave Files. It stays as it is, with its tabs and your place in the text.</Trans>
      }
      onCancel={onCancel}
      actions={[
        { label: t`Cancel`, run: onCancel },
        {
          label: t`Open in ${name}`,
          look: "primary",
          focus: true,
          run: () => onLeave(remember),
        },
      ]}
    >
      <label className="fx-remember">
        <input
          type="checkbox"
          checked={remember}
          onChange={(event) => setRemember(event.target.checked)}
        />{" "}
        <Trans>Remember my choice</Trans>
      </label>
      <p className="field-help">
        <Trans>You can undo this in Settings, Permissions.</Trans>
      </p>
    </Ask>
  );
}

/** The rule of the project for every file with this extension (`project.yaml`, ADR-0060 §3). */
export function AlwaysAsk({
  path,
  choices,
  now,
  onCancel,
  onSave,
}: {
  path: string;
  choices: readonly { readonly id: string; readonly label: string }[];
  /** The viewer such a file opens with now. */
  now: string;
  onCancel(): void;
  /** Answers the reason when the rule was not written. */
  onSave(viewer: string): Promise<string | undefined>;
}) {
  const { t } = useLingui();
  const ext = extensionOf(path);
  const [choice, setChoice] = useState(now);
  const [reason, setReason] = useState<string>();
  return (
    <Ask
      wide
      title={t`Always open .${ext} files as`}
      note={<Trans>For every file of this kind in this project.</Trans>}
      error={reason === undefined ? undefined : [t`The rule was not saved`, reason]}
      onCancel={onCancel}
      actions={[
        { label: t`Cancel`, run: onCancel },
        {
          label: t`Save`,
          look: "primary",
          focus: true,
          run: () => void onSave(choice).then(setReason),
        },
      ]}
    >
      <div className="choices">
        {choices.map(({ id, label }) => (
          <label className="choice" key={id}>
            <input
              type="radio"
              name="always-open-as"
              checked={choice === id}
              onChange={() => setChoice(id)}
            />
            <span>
              <b>{label}</b>
              {id === now && (
                <span className="meta">
                  <Trans>as now</Trans>
                </span>
              )}
            </span>
          </label>
        ))}
      </div>
    </Ask>
  );
}
