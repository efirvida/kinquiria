import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { Command } from "../../ui/Command";
import { Icon } from "../../ui/Icon";

const PROGRAM = "google-colab-cli";

/** What this computer has of what Colab needs. */
export type ColabState = "asking" | "no-uv" | "no-program" | "signed-out" | "ready";

function Step({ done, title, children }: { done: boolean; title: string; children: ReactNode }) {
  return (
    <li className={done ? "is-done" : undefined}>
      <Icon name={done ? "check-circle" : "circle-dashed"} />
      <div>
        <p className="cp-step">{title}</p>
        {children}
      </div>
    </li>
  );
}

/** What has to be on this computer before Colab can be used (computers.html#new-colab): each line is run by the person. */
export function ColabSteps({ state, version }: { state: ColabState; version: string }) {
  const { t } = useLingui();
  const program = state === "signed-out" || state === "ready";
  return (
    <ol className="cp-steps" aria-label={t`What it needs`}>
      <Step done={program} title={t`The program of Google, colab`}>
        {program ? (
          <p className="meta">{version === "" ? t`It is here.` : t`It is here, ${version}.`}</p>
        ) : state === "asking" ? (
          <p className="meta">{t`Looking…`}</p>
        ) : state === "no-uv" ? (
          <>
            <p className="meta">
              <Trans>
                It is installed with uv, and neither is on this computer. Run these in a terminal,
                one after the other:
              </Trans>
            </p>
            <Command line="curl -LsSf https://astral.sh/uv/install.sh | sh" />
            <Command line={`~/.local/bin/uv tool install ${PROGRAM}`} />
          </>
        ) : (
          <>
            <p className="meta">
              <Trans>It is not on this computer. Run this in a terminal:</Trans>
            </p>
            <Command line={`uv tool install ${PROGRAM}`} />
          </>
        )}
      </Step>
      <Step done={state === "ready"} title={t`Your Google account`}>
        {state === "ready" ? (
          <p className="meta">{t`You are signed in.`}</p>
        ) : state === "signed-out" ? (
          <>
            <p className="meta">
              <Trans>
                Run this in a terminal. It gives you a page of Google: sign in there, and paste the
                code that it shows in the terminal.
              </Trans>
            </p>
            <Command line="colab sessions" />
          </>
        ) : (
          <p className="meta">{t`After the program. The password is only for Google: it is not asked or kept here.`}</p>
        )}
      </Step>
    </ol>
  );
}
