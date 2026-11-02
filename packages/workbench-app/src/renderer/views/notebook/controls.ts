import { unavailableBecause } from "../../ui/Unavailable";

/** The props of a control that is drawn and cannot act yet: `aria-disabled` and the reason in words. */
export const notBuilt = (reason: string) =>
  ({ "aria-disabled": true, title: unavailableBecause(reason) }) as const;

/** The title of Interrupt while no cell runs (the mockup's words). */
export const NOTHING_RUNNING = "Not available: no cell is running";
