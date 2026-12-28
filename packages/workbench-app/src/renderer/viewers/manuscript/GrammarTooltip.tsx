import { useLingui } from "@lingui/react/macro";
import { HoverTip } from "../shared/HoverTip";
import type { Finding } from "./grammar";

/**
 * What a grammar finding says when the pointer rests on it: manuscript-editor.js's lint tooltip, with its markup and its order
 * (the message, the fix and "Ignore this rule" as buttons, the source under them), fixed above the word. The fix is the first
 * replacement LTeX+ offers; a finding with none has only the ignore, as the checker's own answer allows.
 */
export function GrammarTooltip({
  finding,
  at,
  onFix,
  onIgnore,
  onEnter,
  onLeave,
}: {
  finding: Finding;
  /** The finding's first character on the screen. */
  at: { left: number; top: number; bottom: number };
  onFix(text: string): void;
  onIgnore(): void;
  onEnter(): void;
  onLeave(): void;
}) {
  const { t } = useLingui();
  const fix = finding.replacements[0];
  return (
    <HoverTip at={at} of={finding} className="cm-tooltip-above" onEnter={onEnter} onLeave={onLeave}>
      <ul className="cm-tooltip-lint cm-tooltip-section">
        <li className="cm-diagnostic cm-diagnostic-warning">
          <span className="cm-diagnosticText">{finding.message}</span>
          {fix !== undefined && (
            <button
              type="button"
              className="cm-diagnosticAction"
              aria-label={t`Action: ${fix}.`}
              onClick={() => onFix(fix)}
            >
              {fix}
            </button>
          )}
          <button
            type="button"
            className="cm-diagnosticAction"
            aria-label={t`Action: Ignore this rule in the project.`}
            onClick={onIgnore}
          >
            {t`Ignore this rule in the project`}
          </button>
          <div className="cm-diagnosticSource">{`LTeX+ · ${finding.rule}`}</div>
        </li>
      </ul>
    </HoverTip>
  );
}
