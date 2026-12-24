import { Trans, useLingui } from "@lingui/react/macro";
import { useLayoutEffect, useRef } from "react";
import type { HelpText } from "./helptext";

/** What the function at the cursor does (notebook.html#help; Jupyter's Shift+Tab): in short first, all of it the second time. */
export function FnHelp({ help, all }: { help: HelpText; all: boolean }) {
  const { t } = useLingui();
  const name = help.signature?.split("(")[0]?.trim() ?? "";
  const brief = help.signature !== undefined || help.brief !== undefined;
  // Under the last line of a cell at the end of the page it would open out of sight.
  const card = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `all` makes the card taller
  useLayoutEffect(() => {
    card.current?.scrollIntoView({ block: "nearest" });
  }, [all]);
  return (
    <div
      ref={card}
      className={`fn-help${all ? " is-all" : ""}`}
      role="note"
      aria-label={name === "" ? t`Help` : t`Help on ${name}`}
    >
      {all || !brief ? (
        <pre className="out-text">{help.whole}</pre>
      ) : (
        <>
          {help.signature !== undefined && (
            <p>
              <code>{help.signature}</code>
            </p>
          )}
          {help.brief !== undefined && <p>{help.brief}</p>}
        </>
      )}
      <p className="meta">
        {all || !brief ? (
          <Trans>Esc closes it.</Trans>
        ) : (
          <Trans>Shift+Tab again shows all of it. Esc closes it.</Trans>
        )}
      </p>
    </div>
  );
}
