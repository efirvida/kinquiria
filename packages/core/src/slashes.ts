import { sep } from "node:path";

/** A path as the records, the protocol and the pages write it, with "/" on every system. */
export const slashed = (path: string): string => path.split(sep).join("/");
