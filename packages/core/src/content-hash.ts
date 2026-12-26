import { createHash } from "node:crypto";

/** What identifies the content of a file or a text, everywhere it is recorded: `sha256:` and the hash in hexadecimal. */
export const contentHash = (content: string | Uint8Array): string =>
  `sha256:${createHash("sha256").update(content).digest("hex")}`;
