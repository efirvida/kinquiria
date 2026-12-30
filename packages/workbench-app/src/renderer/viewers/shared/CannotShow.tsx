import { useLingui } from "@lingui/react/macro";

/** In the place of a file that its viewer cannot draw: why. */
export function CannotShow({ why }: { why: string }) {
  const { t } = useLingui();
  return (
    <div className="fx-empty">
      <h2>{t`This file cannot be shown`}</h2>
      <p>{why}</p>
    </div>
  );
}
