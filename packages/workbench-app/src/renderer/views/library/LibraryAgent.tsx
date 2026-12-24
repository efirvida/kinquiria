import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { DockAgent } from "../agent/DockAgent";

/** What a question is about: how it is shown to the person, and how the agent is told. */
export interface AgentContext {
  readonly shown: string;
  readonly told: string;
}

/** The Agent tab of the Library dock. With something selected as context, the agent is told what the question is about. */
export function LibraryAgent({ about }: { about: AgentContext | undefined }) {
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
      told={(text) => (about === undefined ? text : `${about.told}\n\n${text}`)}
    >
      <p className="muted">
        <Trans>Ask about your references. The agent proposes; you decide.</Trans>
      </p>
    </DockAgent>
  );
}
