import { Trans, useLingui } from "@lingui/react/macro";
import {
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  createContext,
  type ReactNode,
  useContext,
  useMemo,
} from "react";
import { useEvent, useRequest } from "../bridge/bridge";
import { MODEL_NOT_CHOSEN } from "../bridge/refusal";
import { HREF } from "../route";
import { type AgentModel, agentModel } from "./agent-model";
import { Icon } from "./Icon";
import { useOnline } from "./useOnline";

const Model = createContext<AgentModel & { reload(): void }>({ state: "unknown", reload() {} });

/**
 * Asks once, for the whole application, whether the agent has a model, and again when a provider changes in Settings. Every
 * control that needs one reads it from here.
 */
export function AgentModelProvider({ children }: { children: ReactNode }) {
  const { t } = useLingui();
  const { data, reload } = useRequest("agent.status", {});
  useEvent("providers.changed", reload);
  const online = useOnline();
  const model = useMemo(
    () => ({
      ...agentModel(
        data,
        online,
        (why, reason) =>
          ({
            loading: t`The model is still being loaded.`,
            checking: t`The provider is being asked whether the model works.`,
            offline: t`The agent needs its model, and there is no network.`,
            failed: t`The model cannot be used now. ${reason}`,
          })[why],
      ),
      reload,
    }),
    [data, online, reload, t],
  );
  return <Model.Provider value={model}>{children}</Model.Provider>;
}

export const useAgentModel = () => useContext(Model);

/** Whether what needs the agent is drawn: a model was set up, also when it cannot be used now. */
export function useHasModel(): boolean {
  const { state } = useAgentModel();
  return state === "ready" || state === "blocked";
}

/** Whether the conversations with the agent can be read: it is there, also when its model cannot be reached now. */
export function useAgentConnected(): boolean {
  const model = useAgentModel();
  return model.state === "ready" || (model.state === "blocked" && model.connected);
}

/**
 * A button that needs the agent, inside a page that works by hand too: with no model it is not drawn, and with one that cannot
 * be used now it says why.
 */
export function AgentButton({
  onClick,
  title,
  "aria-disabled": off,
  ...button
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  const model = useAgentModel();
  if (model.state === "unknown" || model.state === "none") return null;
  const why = model.state === "blocked" ? model.why : undefined;
  return (
    <button
      type="button"
      {...button}
      aria-disabled={why !== undefined || off || undefined}
      title={why ?? title}
      onClick={why === undefined ? onClick : undefined}
    />
  );
}

/** The same for a link to the Agent. */
export function AgentLink({
  href,
  title,
  onClick,
  ...link
}: AnchorHTMLAttributes<HTMLAnchorElement>) {
  const model = useAgentModel();
  if (model.state === "unknown" || model.state === "none") return null;
  return model.state === "blocked" ? (
    // A link without an address is not followed; its role says what it is.
    <a {...link} role="link" aria-disabled title={model.why} />
  ) : (
    <a {...link} href={href} title={title} onClick={onClick} />
  );
}

/**
 * Where the agent is what the place is for and there is no model: the line that says so, and the way to Settings › Models
 * (agent.html and every dock, `?model=none`). `children`: what can be done by hand.
 */
export function NeedsModel({ children }: { children?: ReactNode }) {
  if (useAgentModel().state !== "none") return null;
  return (
    <div className="callout is-tight needs-model" role="status">
      <Icon name="plug" />
      <div className="grow">
        <p>
          <strong>
            <Trans>The agent needs a model.</Trans>
          </strong>
        </p>
        {children !== undefined && <p className="meta">{children}</p>}
      </div>
      <a className="btn btn-sm" href={HREF["settings-models"]}>
        <Trans>Set up a model</Trans>
      </a>
    </div>
  );
}

/**
 * Why something was refused, in words. That no model was chosen yet comes with the link to where it is done, wherever the
 * agent was asked from.
 */
export function Reason({ text }: { text: string | undefined }) {
  return text === MODEL_NOT_CHOSEN ? (
    <Trans>
      Choose a model for the agent in{" "}
      <a href={HREF["settings-models"]}>Settings › Agent and models</a>.
    </Trans>
  ) : (
    text
  );
}
