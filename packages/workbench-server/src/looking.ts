/**
 * What the person is looking at, told to the agent with each message (ADR-0014 decision 1): the view, the open file with its
 * revision, the lines selected and the ids chosen. Never content: the agent reads what it needs with its own tools.
 */

import { readFileSync } from "node:fs";
import { type UiState, workspacePath } from "@kinquiria/harness";
import { revisionOf } from "./documents.js";
import type { Methods } from "./methods.js";

type Looking = Methods["agent.looking"]["params"];

export function createLooking(
  projectDir: string,
  /** The computer of a folder of another computer; nothing when there is no such folder. */
  computerOf: (folder: string) => string | undefined = () => undefined,
) {
  let now: Looking | undefined;
  return {
    set(params: Looking): Record<string, never> {
      now = params;
      return {};
    },
    /** `undefined` until a page has said anything; a file that is gone, or outside the project, is left out. */
    state(): (UiState & { workspace: string }) | undefined {
      if (now === undefined) return undefined;
      const { view, file, ids, part } = now;
      let openFile: UiState["openFile"];
      const selection =
        file?.cells !== undefined
          ? { selection: `cells ${file.cells} (RFC 7111; row 1 is the header)` }
          : file?.from === undefined
            ? {}
            : { selection: words(file.from, file.to) };
      if (file?.folder !== undefined) {
        const { folder, path } = file;
        const computer = computerOf(folder);
        if (computer !== undefined) openFile = { path, there: { folder, computer }, ...selection };
      } else if (file !== undefined)
        try {
          const revision = revisionOf(readFileSync(workspacePath(projectDir, file.path)));
          openFile = { path: file.path, revision, ...selection };
        } catch {
          // Deleted or moved since the page said it.
        }
      return {
        workspace: projectDir,
        activeView: view,
        ...(openFile === undefined ? {} : { openFile }),
        ...(ids === undefined || ids.length === 0 ? {} : { selectedIds: ids }),
        // Of a file that is gone, nothing.
        ...(part === undefined || (file !== undefined && openFile === undefined)
          ? {}
          : { part: partWords(part) }),
      };
    },
  };
}

/** Cards named at most: the agent reads the map for the rest. */
const MOST_CARDS = 12;
function partWords({ page, cells, cards }: NonNullable<Looking["part"]>): string {
  if (page !== undefined) return `page ${page} of the PDF`;
  if (cells !== undefined)
    return cells.from === cells.to
      ? `the cell with index ${cells.from}`
      : `the cells with index ${cells.from} to ${cells.to}`;
  const named = (cards ?? []).slice(0, MOST_CARDS);
  const more = (cards ?? []).length - named.length;
  return `the cards ${named.join(", ")} of the map${more > 0 ? ` and ${more} more` : ""}`;
}

type Place = NonNullable<NonNullable<Looking["file"]>["from"]>;
const words = (from: Place, to: Place | undefined): string =>
  to === undefined
    ? `caret at line ${from.line}`
    : `line ${from.line} column ${from.column} to line ${to.line} column ${to.column}`;
