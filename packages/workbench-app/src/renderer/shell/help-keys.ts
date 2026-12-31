import { t } from "@lingui/core/macro";
import type { Route } from "../route";

/** What is done and with which keys: two spaces between keys, and the word "or" between two ways. */
export type KeyRow = readonly [what: string, keys: string];
export type KeyGroup = readonly [name: string, rows: readonly KeyRow[]];

const everywhere = (): KeyGroup => [
  t`Everywhere`,
  [
    [t`Search everything`, "Ctrl+K"],
    [t`Commands`, "Ctrl+Shift+P"],
    [t`Help`, "F1"],
    [t`Settings`, "Ctrl+,"],
    [t`Back, forward`, "Alt+←  Alt+→"],
    [t`Show or hide the side panel`, "Ctrl+B"],
    [t`Show or hide the dock`, "Ctrl+J"],
    [t`Everything larger, smaller`, "Ctrl +  Ctrl −"],
    [t`Normal size`, "Ctrl 0"],
  ],
];

const notebook = (): KeyGroup[] => [
  [
    t`Run`,
    [
      [t`Run the cell`, "Ctrl+Enter"],
      [t`Run it and go on`, "Shift+Enter"],
      [t`Run it and add one below`, "Alt+Enter"],
      [t`Interrupt`, "I  I"],
      [t`Restart`, "0  0"],
    ],
  ],
  [
    t`Move and select`,
    [
      [t`Cell above, below`, "↑ ↓  or  K J"],
      [t`Select more cells`, "Shift+↑  Shift+↓"],
      [t`Select to the top, the end`, "Shift+Home  Shift+End"],
      [t`Select all cells`, "Ctrl+A"],
      [t`Write in the cell`, "Enter"],
      [t`Leave the cell`, "Esc  or  Ctrl+M"],
    ],
  ],
  [
    t`Add and change`,
    [
      [t`Code above, below`, "A  B"],
      [t`Heading above, below`, "Shift+A  Shift+B"],
      [t`Make it code, text, plain`, "Y  M  R"],
      [t`Make it a heading`, "1 … 6"],
      [t`Split at the cursor`, "Ctrl+Shift+-"],
      [t`Merge the selected cells`, "Shift+M"],
      [t`Merge with the one above`, "Ctrl+Backspace"],
      [t`Merge with the one below`, "Ctrl+Shift+M"],
    ],
  ],
  [
    t`Edit cells`,
    [
      [t`Cut, copy`, "X  C"],
      [t`Paste below, above`, "V  Shift+V"],
      [t`Delete`, "D  D"],
      [t`Undo, redo`, "Z  Shift+Z"],
      [t`Move up, down`, "Ctrl+Shift+↑  ↓"],
    ],
  ],
  [
    t`Show and hide`,
    [
      [t`Output of the cell`, "O"],
      [t`Scroll a long output`, "Shift+O"],
      [t`Line numbers`, "Shift+L"],
      [t`Text beside its source`, "Shift+R"],
      [t`Fold, unfold a heading`, "←  →"],
      [t`Fold, unfold all headings`, "Ctrl+Shift+←  →"],
    ],
  ],
  [
    t`While writing`,
    [
      [t`Complete, or indent`, "Tab"],
      [t`Help on a function, or less indent`, "Shift+Tab"],
      [t`Save the notebook`, "Ctrl+S"],
    ],
  ],
];

const script = (): KeyGroup => [
  t`Scripts`,
  [
    [t`New script`, "Ctrl+Alt+N"],
    [t`Run the file`, "F5"],
    [t`Run this block`, "Ctrl+Enter"],
    [t`Run block and go on`, "Shift+Enter"],
    [t`Run selection or line`, "F9"],
  ],
];

const files = (): KeyGroup[] => [
  [
    t`Files`,
    [
      [t`New file…`, "Ctrl+N"],
      [t`Open to the side`, "Ctrl+Enter"],
      [t`Rename…`, "F2"],
      [t`Delete…`, "Del"],
      [t`Select more files`, "Shift+↑  Shift+↓"],
      [t`Copy, cut, paste`, "Ctrl+C  Ctrl+X  Ctrl+V"],
      [t`Put back what was moved`, "Ctrl+Z"],
      [t`Copy path`, "Ctrl+Alt+C"],
      [t`Search in files…`, "Ctrl+Shift+F"],
      [t`Save`, "Ctrl+S"],
      [t`Close the file`, "Ctrl+W"],
      [t`Open again the file closed`, "Ctrl+Shift+T"],
      [t`The file read before`, "Ctrl+Tab"],
      [t`The file beside`, "Ctrl+PgUp  Ctrl+PgDn"],
      [t`Show it on both sides`, "Ctrl+\\"],
      [t`Fit the picture, real size`, "Ctrl 0  Ctrl 1"],
    ],
  ],
  [
    t`Text and code`,
    [
      [t`Find and replace`, "Ctrl+F"],
      [t`Go to line…`, "Ctrl+G"],
      [t`Go to a place by its name`, "Ctrl+Shift+O"],
      [t`Change every one like this`, "Ctrl+F2"],
      [t`Wrap long lines`, "Alt+Z"],
      [t`Undo, redo`, "Ctrl+Z  Ctrl+Shift+Z"],
      [t`Paste without format`, "Ctrl+Shift+V"],
      [t`Tab leaves the text`, "Ctrl+M"],
    ],
  ],
  [
    t`Manuscript`,
    [
      [t`Build now`, "Ctrl+Alt+B"],
      [t`Show or hide the PDF`, "Ctrl+Alt+V"],
      [t`Show in the PDF`, "Ctrl+Alt+J"],
      [t`Cite a reference`, "Ctrl+Alt+C"],
      [t`Comment…`, "Ctrl+Alt+M"],
      [t`Keep a private note`, "Ctrl+Alt+N"],
      [t`Comment out with %`, "Ctrl+/"],
      [t`Bold, italic`, "Ctrl+B  Ctrl+I"],
      [t`Reply to the comment`, "R"],
      [t`Go to where it is defined`, "F12"],
      [t`Look at it here`, "Alt+F12"],
      [t`Find where it is used`, "Shift+F12"],
      [t`Rename the label…`, "F2"],
    ],
  ],
];

const maps = (): KeyGroup[] => [
  [
    t`Notes`,
    [
      [t`New note…`, "N"],
      [t`Open the note`, "Enter"],
      [t`Rename…`, "F2"],
      [t`Delete…`, "Del"],
      [t`Save`, "Ctrl+S"],
    ],
  ],
  [
    t`Maps`,
    [
      [t`Select, write, connect`, "V  N  C"],
      [t`Open or edit the card`, "Enter"],
      [t`Move the card`, "↑  ↓  ←  →"],
      [t`Take the card out`, "Del"],
      [t`Copy, paste a card`, "Ctrl+C  Ctrl+V"],
      [t`Group`, "Ctrl+G"],
      [t`Bring forward`, "]"],
      [t`Zoom in, out`, "+  -"],
      [t`Fit view`, "0"],
    ],
  ],
];

const PLACES: Partial<Record<Route, () => KeyGroup[]>> = {
  agent: () => [
    [
      t`Agent`,
      [
        [t`Send`, "Enter"],
        [t`New line`, "Shift+Enter"],
        [t`Name something of the project`, "@"],
      ],
    ],
  ],
  "review-queue": () => [
    [
      t`Suggestions`,
      [
        [t`Suggestion above, below`, "↑  ↓"],
        [t`Select more suggestions`, "Shift+↑  Shift+↓"],
        [t`Select them all`, "Ctrl+A"],
        [t`Accept`, "A"],
        [t`Reject`, "R"],
      ],
    ],
  ],
  library: () => [
    [
      t`Library`,
      [
        [t`Reference above, below`, "↑  ↓"],
        [t`Select more references`, "Shift+↑  Shift+↓"],
        [t`Select them all`, "Ctrl+A"],
        [t`Open the reference`, "Enter"],
        [t`Edit its details`, "E"],
        [t`Copy its citation`, "Ctrl+C"],
        [t`Take it out of the library…`, "Del"],
      ],
    ],
  ],
  reader: () => [
    [
      t`Reader`,
      [
        [t`Find in the document`, "Ctrl+F"],
        [t`Page before, after`, "PgUp  PgDn"],
        [t`Zoom in, out`, "Ctrl +  Ctrl −"],
        [t`Fit page`, "Ctrl 0"],
        [t`Move the page with the hand`, "H"],
      ],
    ],
  ],
  discover: () => [
    [
      t`Results`,
      [
        [t`Result above, below`, "↑  ↓"],
        [t`Relevant, unclear, not relevant`, "R  U  N"],
      ],
    ],
  ],
  systematic: () => [
    [
      t`Screening`,
      [
        [t`Work above, below`, "↑  ↓"],
        [t`Include, exclude, unclear`, "I  E  U"],
      ],
    ],
  ],
  files,
  manuscript: files,
  notes: maps,
  map: maps,
  notebook: () => [...notebook(), script()],
};

/** What a chord does, in one place or in several. */
export interface KeyedCommand {
  readonly keys: string;
  readonly name: string;
}
/** The same in every program there is: they stay as they are. */
const COMMON = new Set(["Ctrl+A", "Ctrl+C", "Ctrl+V", "Ctrl+Shift+V", "Ctrl+X", "Ctrl+Z"]);
/** Every command whose keys can be changed: those with one chord that writes nothing by itself. */
export function keyedCommands(): KeyedCommand[] {
  const names = new Map<string, Set<string>>();
  const groups = [everywhere(), ...Object.values(PLACES).flatMap((groupsOf) => groupsOf())];
  for (const [what, keys] of groups.flatMap(([, rows]) => rows))
    if (/^(?:(?:Ctrl|Alt)\+\S+|(?:Shift\+)?F\d+)$/.test(keys) && !COMMON.has(keys))
      names.set(keys, (names.get(keys) ?? new Set()).add(what.replace(/…$/, "")));
  return [...names].map(([keys, what]) => ({ keys, name: [...what].join(" · ") }));
}

/** The keys of the place on screen, and after them those that work in all of them. */
export const keysOf = (route: Route): KeyGroup[] => [...(PLACES[route]?.() ?? []), everywhere()];

/** The guide of the place on screen: what it teaches, and its page on the web site. */
export function guideOf(route: Route): { page: string; name: string } {
  switch (route) {
    case "agent":
      return { page: "agent", name: t`How to work with the agent` };
    case "files":
      return { page: "files-it-opens", name: t`What each file opens as` };
    case "manuscript":
      return { page: "write-a-paper", name: t`How to write a paper` };
    case "reader":
      return { page: "read-and-annotate", name: t`How to read and annotate` };
    case "discover":
      return { page: "find-literature", name: t`How to find literature` };
    case "systematic":
      return { page: "systematic-review", name: t`How to do a systematic review` };
    case "keywords":
    case "review-queue":
    case "taxonomy":
    case "theme":
    case "vocabulary-map":
      return { page: "keywords-and-themes", name: t`How to use keywords and themes` };
    case "bibliometrics":
      return { page: "bibliometrics", name: t`How to see the shape of a field` };
    case "notes":
    case "map":
      return { page: "maps-and-notes", name: t`How to use notes and maps` };
    case "notebook":
    case "kept-results":
      return { page: "analyse-data", name: t`How to analyse data` };
    case "environments":
      return { page: "environments", name: t`How to have the packages you need` };
    case "computers":
      return { page: "other-computers", name: t`How to work on another computer` };
    case "deposit":
      return { page: "your-data", name: t`How to keep and share your work` };
    case "ledger":
      return { page: "claims", name: t`How to keep claims and their evidence` };
    case "settings-models":
      return { page: "models-and-permissions", name: t`How to choose the models` };
    case "start":
      return { page: "get-started", name: t`How to begin` };
    default:
      // Every other page of Settings: the guide says where each option is, and leads to the guide of each part.
      return route.startsWith("settings")
        ? { page: "settings", name: t`Where each option of Settings is` }
        : { page: "library", name: t`How to organise your references` };
  }
}
