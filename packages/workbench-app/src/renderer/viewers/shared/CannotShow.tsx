import { useLingui } from "@lingui/react/macro";

/** In the place of a file that its viewer cannot draw: why, and its text when it has one. */
export function CannotShow({ why, asText }: { why: string; asText?: () => void }) {
  const { t } = useLingui();
  return (
    <div className="fx-empty">
      <h2>{t`This file cannot be shown`}</h2>
      <p>{why}</p>
      {asText !== undefined && (
        <button className="btn" type="button" onClick={asText}>
          {t`Open as text`}
        </button>
      )}
    </div>
  );
}
