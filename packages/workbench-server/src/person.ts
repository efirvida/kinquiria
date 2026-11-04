import { userInfo } from "node:os";

/**
 * The person at the keyboard as every record of the app names them (ADR-0011, ADR-0063 `origin.actor`):
 * `human:<os user>`. One user per installation today; with several this is where their identity comes from.
 */
export function personActorId(): string {
  try {
    return `human:${userInfo().username}`;
  } catch {
    // No passwd entry for this user: still one person, named honestly.
    return "human:unknown";
  }
}
