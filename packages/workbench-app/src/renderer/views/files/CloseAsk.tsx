import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Ask } from "../../ui/Ask";
import { Icon } from "../../ui/Icon";
import type { Answer, Failure } from "./closeAsk";
import { iconOf } from "./icons";
import { baseName } from "./types";

/**
 * The question asked before text that is not saved is dropped: for one file, for several, and again after a save that did
 * not happen. Cancel and the corner Close both leave the tabs open.
 */
export function CloseAsk({
  files,
  failure,
  onAnswer,
}: {
  /** The files with unsaved text, in the order of the tabs. */
  files: readonly string[];
  failure?: Failure | undefined;
  onAnswer(answer: Answer): void;
}) {
  const { t } = useLingui();
  const failed = failure !== undefined;
  const one = files.length === 1;
  const count = files.length;
  const name = baseName(failed ? failure.path : (files[0] ?? ""));
  return (
    <Ask
      title={
        failed
          ? t`${name} was not saved`
          : one
            ? t`Save changes to ${name}?`
            : t`${plural(count, { one: "# file has", other: "# files have" })} changes that are not saved`
      }
      note={
        failed ? (
          <Trans>The tab stays open and your changes are still in it. Nothing was lost.</Trans>
        ) : one ? (
          <Trans>
            <b>{name}</b> has changes that are not saved. If you close it without saving, they are
            lost.
          </Trans>
        ) : (
          <Trans>Closing now loses the changes in these files.</Trans>
        )
      }
      error={failed ? [t`The file could not be written`, failure.reason] : undefined}
      onCancel={() => onAnswer("cancel")}
      actions={[
        { label: t`Don’t save`, apart: true, run: () => onAnswer("discard") },
        { label: t`Cancel`, focus: true, run: () => onAnswer("cancel") },
        {
          label: one || failed ? t`Save` : t`Save all`,
          look: "primary",
          run: () => onAnswer("save"),
        },
      ]}
    >
      {!one && !failed && (
        <ul className="dialog-list" aria-label={t`Files with unsaved changes`}>
          {files.map((path) => (
            <li key={path}>
              <Icon name={iconOf({ kind: "file", name: baseName(path) })} />
              <span>{path}</span>
            </li>
          ))}
        </ul>
      )}
    </Ask>
  );
}
