import { useLingui } from "@lingui/react/macro";
import type { ReactNode, Ref } from "react";

interface Said {
  value: string;
  onChange(value: string): void;
}

/** What is said and what it applies to, of a claim or of an open problem. */
export function StatementFields({
  text,
  scope,
}: {
  text: Said & {
    label: ReactNode;
    box: Ref<HTMLTextAreaElement>;
    /** The window opens on another field. */
    waits?: boolean;
  };
  scope: Said & { help: ReactNode; box?: Ref<HTMLInputElement> };
}) {
  const { t } = useLingui();
  return (
    <>
      <div className="dialog-field">
        <label className="field-label" htmlFor="e-text">
          {text.label}
        </label>
        <textarea
          className="textarea"
          id="e-text"
          rows={3}
          ref={text.box}
          {...(text.waits ? {} : { "data-autofocus": true })}
          value={text.value}
          onChange={(event) => text.onChange(event.target.value)}
        />
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor="e-scope">
          {t`Applies to`}
        </label>
        <input
          className="input"
          id="e-scope"
          ref={scope.box}
          value={scope.value}
          onChange={(event) => scope.onChange(event.target.value)}
        />
        <p className="field-help">{scope.help}</p>
      </div>
    </>
  );
}
