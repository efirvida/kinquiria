import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { Icon } from "../../ui/Icon";

/** What is done most with a drawing, over a corner of it (files-media.html #mesh, #fits). All of it is in the menu of the file too. */
export function DrawnTools({
  onFit,
  onSave,
  children,
}: {
  onFit(): void;
  onSave(): void;
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const fit = t`Fit to the window`;
  const save = t`Save this view as a picture`;
  return (
    <div className="drawn-tools">
      {children}
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label={fit}
        title={fit}
        onClick={onFit}
      >
        <Icon name="maximize" />
      </button>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label={save}
        title={save}
        onClick={onSave}
      >
        <Icon name="image" />
      </button>
    </div>
  );
}
