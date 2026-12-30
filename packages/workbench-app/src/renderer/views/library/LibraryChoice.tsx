import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { isReadOnly, isWritable, type Location, nameOf } from "./types";

/** The library that the person chose last, here or for an import: what comes next is most often for the same one. */
let lastChosen: string | undefined;
export const chooseLibrary = (id: string): void => {
  lastChosen = id;
};

/**
 * Choosing the library something goes to: one library, by a person. A read-only or missing one is drawn disabled, with
 * the reason. The dialog of Documents to review and that of a search's results.
 */
export function LibraryChoice({
  path,
  start,
  note,
  onAdd,
  onCancel,
  children,
}: {
  path: readonly Location[];
  /** The library chosen from the start, when there are several. */
  start?: string | undefined;
  /** What is added, and what comes of it. */
  note: ReactNode;
  /** `said` tells how many are done, when they are many. */
  onAdd(libraryId: string, said: (done: number) => void): Promise<void>;
  onCancel(): void;
  /** What will be added, when it is listed. */
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const [picked, setPicked] = useState<string | undefined>(() => {
    const open = path.filter(isWritable);
    // With one library there is nothing to choose.
    return open.length === 1
      ? open[0]?.id
      : open.find(({ id }) => id === (start ?? lastChosen))?.id;
  });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number>();
  return createPortal(
    <Modal
      id="add-lib"
      title={t`Add to a library`}
      header={{ icon: <Icon name="library" size="lg" />, note }}
      onCancel={onCancel}
    >
      {children}
      <p className="dialog-note" id="al-targets-label">
        <Trans>Library</Trans>
      </p>
      <div className="choices" role="radiogroup" aria-labelledby="al-targets-label">
        {path.map((location) => (
          <label className="choice" key={location.id}>
            <input
              type="radio"
              name="al-target"
              value={location.id}
              disabled={!isWritable(location) || busy}
              checked={picked === location.id}
              data-autofocus={location === path.find(isWritable) ? "" : undefined}
              onChange={() => setPicked(location.id)}
            />
            <span>
              <b>{nameOf(location)}</b>
              {isReadOnly(location) ? (
                <span className="meta">{t`Read-only: nothing can be added to it.`}</span>
              ) : (
                location.status !== "ok" && <span className="meta">{t`Folder not found`}</span>
              )}
            </span>
          </label>
        ))}
      </div>
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onCancel}>
          <Trans>Cancel</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          aria-busy={busy}
          disabled={picked === undefined || busy}
          onClick={() => {
            if (picked === undefined) return;
            chooseLibrary(picked);
            setBusy(true);
            void onAdd(picked, setDone).finally(() => {
              setBusy(false);
              setDone(undefined);
            });
          }}
        >
          <Icon name="library" />
          {done === undefined ? <Trans>Add to library</Trans> : t`Adding… ${done} so far`}
        </button>
      </div>
    </Modal>,
    document.body,
  );
}
