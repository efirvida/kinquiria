/**
 * The record of a folder opened to be read, once for all who read it. Opening one checks the whole of its history, which
 * takes most of a second after an import of thousands of references, so it is kept until something moves in the folder.
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { type TreeMark, treeMark, unchanged } from "@kinquiria/core/tree-watch";
import { FileLedger } from "./engine.js";

/** What the ledger keeps by its own hash, or makes from the rest, and the files of the references: none changes what the record says. */
const NOT_READ = new Set([
  "library/blobs",
  "ledger/revisions",
  "ledger/staging",
  "ledger/index",
  "ledger/snapshots",
]);

/** The name, size and time of every file that a record is read from: one stat each, and nothing is read. */
function signatureOf(root: string): string {
  const parts: string[] = [];
  const walk = (folder: string): void => {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
      const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
      if (NOT_READ.has(path)) continue;
      if (entry.isDirectory()) walk(path);
      else {
        const stat = statSync(join(root, path), { bigint: true, throwIfNoEntry: false });
        parts.push(`${path}:${stat?.size}:${stat?.mtimeNs}`);
      }
    }
  };
  walk("");
  return parts.sort().join("|");
}

interface Opened {
  readonly mark: TreeMark | undefined;
  readonly signature: string;
  readonly ledger: Promise<FileLedger>;
}
const records = new Map<string, Opened>();

/** The record at `path`, the same promise while it says the same; none when the folder keeps nothing yet. */
export function readRecord(path: string): Promise<FileLedger> | undefined {
  const root = resolve(path);
  if (!existsSync(join(root, "ledger", "journal"))) return undefined;
  const known = records.get(root);
  if (known !== undefined && unchanged(known.mark)) return known.ledger;
  // Taken before reading: a write meanwhile makes the next call read again.
  const mark = treeMark(root);
  const signature = signatureOf(root);
  const ledger = known?.signature === signature ? known.ledger : open(root);
  records.set(root, { mark, signature, ledger });
  ledger.catch(() => records.delete(root));
  return ledger;
}

async function open(root: string): Promise<FileLedger> {
  // Read-only: the record belongs to whoever commits to it, and a read must not write in it.
  const ledger = new FileLedger(root, { readOnly: true });
  await ledger.reindex({ diagnose: false });
  return ledger;
}
