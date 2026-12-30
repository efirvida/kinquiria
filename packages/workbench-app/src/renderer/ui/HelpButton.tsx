import { useLingui } from "@lingui/react/macro";
import { Icon } from "./Icon";
import { tipNow } from "./own-keys";

/** Asks for the help of the place on screen; shell/HelpDialog.tsx shows it. */
export const openHelp = () => window.dispatchEvent(new Event("kinquiria-help"));

export function HelpButton() {
  const { t } = useLingui();
  return (
    <button
      className="btn btn-ghost btn-icon"
      type="button"
      aria-label={t`Help`}
      title={tipNow(t`Help (F1)`)}
      onClick={openHelp}
    >
      <Icon name="help" />
    </button>
  );
}
