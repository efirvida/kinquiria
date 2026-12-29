import { AsyncLocalStorage } from "node:async_hooks";
import { userInfo } from "node:os";

const acting = new AsyncLocalStorage<string>();

/**
 * Who does what is being done, as every record names them (ADR-0011, ADR-0063 `origin.actor`): the only place that knows it.
 * On a computer of one person it is `human:<os user>`. It is asked when a record is written, and never kept.
 */
export function personActorId(): string {
  const who = acting.getStore();
  if (who !== undefined) return who;
  try {
    return `human:${userInfo().username}`;
  } catch {
    // No passwd entry for this user: still one person, named honestly.
    return "human:unknown";
  }
}

/** Does some work, and all that it starts, as somebody else: how a server of several people names each of them (ADR-0101). */
export const asPerson = <Result>(actor: string, work: () => Result): Result =>
  acting.run(actor, work);
