import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { type AgentContext, DockAgent } from "../agent/DockAgent";

export type { AgentContext };

/** The Agent tab of the Library dock. */
export function LibraryAgent({ about }: { about: AgentContext | undefined }) {
  const { t } = useLingui();
  return (
    <DockAgent
      about={about}
      intro={<Trans>Ask about your references. The agent proposes; you decide.</Trans>}
      context={
        about !== undefined && (
          <p className="lb-about meta" id="agent-about">
            <Icon name="corner-down" />
            <span className="trunc">{t`About ${about.shown}`}</span>
          </p>
        )
      }
    />
  );
}
