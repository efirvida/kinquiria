import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { Icon } from "../../ui/Icon";
import { DockAgent } from "../agent/DockAgent";

/** What a question is about: how it is shown to the person, and how the agent is told. */
export interface AgentContext {
  readonly shown: string;
  readonly told: string;
}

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
