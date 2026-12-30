import { Trans, useLingui } from "@lingui/react/macro";
import type { ComponentProps } from "react";
import { Icon } from "../../ui/Icon";
import { Label } from "./Preview";

/** What a label names, under the line that uses it: the text is read and the place is not left (Alt+F12, as in VS Code). */
export function LabelPeek({
  onGo,
  onClose,
  ...of
}: ComponentProps<typeof Label> & { onGo(): void; onClose(): void }) {
  const { t } = useLingui();
  const { name } = of.label;
  return (
    // biome-ignore lint/a11y/useSemanticElements: it is a part of the text, not of a form.
    <div className="ms-peek" role="group" aria-label={t`What ${name} names`}>
      <p className="ms-peek-head">
        <span>{name}</span>
        <span className="card-actions">
          <button className="btn btn-sm" type="button" onClick={onGo}>
            <Trans>Go there</Trans>
          </button>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label={t`Close`}
            title={t`Close`}
            onClick={onClose}
          >
            <Icon name="x" />
          </button>
        </span>
      </p>
      <Label {...of} />
    </div>
  );
}
