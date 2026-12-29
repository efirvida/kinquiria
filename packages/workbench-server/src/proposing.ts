import type { LibraryScopes } from "./library-scope.js";

/** The kind of work these tasks are, for the choice of the model (ADR-0078). */
export const PROPOSING_WORK = "reading" as const;

/** What a task needs that asks the agent to propose something about the keywords of a library: nothing of it is bound until a person says so. */
export interface Proposing {
  workspace: string;
  /** The library the task works in and proposes to (ADR-0038): it is written, so a read-only one is refused. */
  scopes: LibraryScopes;
  /** Throws `agent_unavailable` when no model is connected; checked before anything else (ADR-0013 decision 20). */
  ready(): void;
  /** Starts the task: a session on the route of that work with this instruction; returns its id. */
  start(request: {
    text: string;
    shown: string;
    work: typeof PROPOSING_WORK;
    tools: readonly string[];
  }): Promise<string>;
}
