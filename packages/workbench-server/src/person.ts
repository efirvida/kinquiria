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

/** The most signs of a name. */
export const MAX_NAME = 80;
/** A name is one line, and nothing in it can pass for something else on the screen. */
export const isName = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= MAX_NAME &&
  value === value.trim() &&
  !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);

/** Somebody whose words came in a file, as the records name them: never the actor of this computer, whatever they sign. */
export const guestActor = (name: string): string => `guest:${name}`;
export const isGuest = (actor: string): boolean => actor.startsWith("guest:");

/** Who an actor id names, for the screen, when it has given no other name. */
export const personOf = (actor: string): string => actor.replace(/^[a-z]+:/, "");

/** The person at the keyboard and the names people go by (ADR-0086 decision 12). */
export interface Signer {
  /** Their actor id, as every record names them. */
  readonly person: () => string;
  /** The name they gave in Settings; nothing until they give one. */
  readonly signed: () => string | undefined;
  /** What the screen calls somebody: `name` is the one kept beside what they wrote. */
  readonly nameOf: (actor: string, name?: string) => string;
}
export function createSigner(
  person: () => string,
  signed: () => string | undefined = () => undefined,
): Signer {
  return {
    person,
    signed,
    nameOf: (actor, name) => (actor === person() ? signed() : undefined) ?? name ?? personOf(actor),
  };
}
