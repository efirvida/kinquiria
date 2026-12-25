import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { MenuAction, MenuRow } from "./Menu";

type Status = Methods["agent.status"]["result"];

/**
 * What the agent can do now (ADR-0075, amendment of 2026-12-24). `unknown`: nobody has answered yet, so nothing is drawn and
 * nothing is said. `none`: no model was ever set up. `blocked`: one was, and it cannot be used now; `connected`, the agent is
 * there all the same, and its conversations can be read.
 */
export type AgentModel =
  | { readonly state: "unknown" | "none" | "ready" }
  | { readonly state: "blocked"; readonly why: string; readonly connected: boolean };
export type Blocked = "offline" | NonNullable<Status["cause"]>;

/** `say` puts in words why a model that was set up cannot be used. */
export function agentModel(
  status: Status | undefined,
  online: boolean,
  say: (why: Blocked, reason: string) => string,
): AgentModel {
  if (status === undefined) return { state: "unknown" };
  if (!status.setUp) return { state: "none" };
  if (!status.available)
    return {
      state: "blocked",
      why: say(status.cause ?? "failed", status.reason ?? ""),
      connected: false,
    };
  return online || status.local !== false
    ? { state: "ready" }
    : { state: "blocked", why: say("offline", ""), connected: true };
}

const isAction = (row: MenuRow): row is MenuAction => row !== "-" && !("note" in row);

/**
 * The rows of a menu as they are drawn: those that need the agent go away with no model, and with them a separator that would
 * divide nothing and a submenu that would be empty. With a model that cannot be used they stay, and say why.
 */
export function rowsWith(model: AgentModel, rows: readonly MenuRow[]): readonly MenuRow[] {
  if (model.state === "ready") return rows;
  const kept = rows.flatMap((row): readonly MenuRow[] => {
    if (!isAction(row)) return [row];
    if (row.agent) return model.state === "blocked" ? [{ ...row, reason: model.why }] : [];
    if (row.sub === undefined) return [row];
    const sub = rowsWith(model, row.sub);
    return sub.length === 0 ? [] : [{ ...row, sub }];
  });
  if (kept.length === rows.length) return kept;
  // A separator is drawn only before the next row, and never twice.
  return kept.filter((row, at) => row !== "-" || (at > 0 && (kept[at + 1] ?? "-") !== "-"));
}
