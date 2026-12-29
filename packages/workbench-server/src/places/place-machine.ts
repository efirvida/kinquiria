/**
 * A computer that somebody gives for a folder, and that ends with its files (ADR-0108, decision 21). A project has one at a
 * time of each service. Only the one that was made here is ever ended.
 */
import type { FarPlace } from "../far-place.js";
import type { Queue } from "../far-script.js";

export interface PlaceMachine {
  /** The kinds that can be asked for. */
  readonly kinds: readonly Queue[];
  /** Where the application keeps what is its own in the one that there is. */
  own(): string;
  /** Who runs a kernel there. */
  readonly place: FarPlace;
  /** There is one for this project, or there was and it was not given back. */
  held(): boolean;
  /** Who asked for the one that there is does not run any more, or has ended asking. */
  left(): boolean;
  /** Asks for one, and comes back with the folder of the work when it can be used. One that ended is forgotten. */
  make(kind: string, signal: AbortSignal): Promise<string>;
  /** Gives it back, with all that it has. One that ended already is forgotten. */
  end(signal: AbortSignal): Promise<void>;
}
