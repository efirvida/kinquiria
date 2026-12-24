import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { Icon } from "../../ui/Icon";
import { type AgentContext, DockAgent } from "../agent/DockAgent";

export type { AgentContext };

/** The Agent tab of the Library dock. With something selected as context, the agent is told what the question is about. */
export function LibraryAgent({
  about,
  children,
}: {
  about: AgentContext | undefined;
  /** What the page says above the conversation. */
  children?: ReactNode;
}) {
  const { t } = useLingui();
  return (
    <DockAgent
      about={
        about !== undefined && (
          <p className="lb-about meta" id="agent-about">
            <Icon name="corner-down" />
            <span className="trunc">{t`About ${about.shown}`}</span>
          </p>
        )
      }
      context={about?.told}
      above={children}
    >
      <p className="muted">
        <Trans>Ask about your references. The agent proposes; you decide.</Trans>
      </p>
    </DockAgent>
  );
}
