import { unavailableBecause } from "../../ui/Unavailable";

/** The props of a control that is drawn and cannot act yet: `aria-disabled` and the reason in words. */
export const notBuilt = (reason: string) =>
  ({ "aria-disabled": true, title: unavailableBecause(reason) }) as const;

/** The title of Interrupt while no cell runs (the mockup's words). */
export const NOTHING_RUNNING = "Not available: no cell is running";

/** The props of a control that is drawn and cannot act right now: `aria-disabled` and the reason in words. */
export const notAvailable = (reason: string) =>
  ({ "aria-disabled": true, title: `Not available: ${reason}` }) as const;

/** What a kernel action needs: the notebook's kernel, and why it cannot act when there is none. */
export const NO_KERNEL_TO_RESTART = "there is no kernel to restart";
