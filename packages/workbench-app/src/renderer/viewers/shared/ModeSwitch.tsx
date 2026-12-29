import { useLingui } from "@lingui/react/macro";
import type { LiveContributions } from "../types";

/** The ways to show the open file, in the row of the tabs. */
export function ModeSwitch({ modes }: { modes: LiveContributions["modes"] }) {
  const { t } = useLingui();
  if (modes === undefined) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the mode switch as a div with role="group"
    <div className="seg" role="group" aria-label={t`Show as`}>
      {modes.list.map((mode) => (
        <button
          key={mode.id}
          type="button"
          aria-pressed={mode.id === modes.on}
          onClick={() => modes.select(mode.id)}
        >
          {mode.label}
        </button>
      ))}
    </div>
  );
}
