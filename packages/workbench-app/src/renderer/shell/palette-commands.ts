import { t } from "@lingui/core/macro";
import { go, goClaim, OPEN_PROBLEMS, type Route, systematicHref } from "../route";
import { openHelp } from "../ui/HelpButton";
import { inMenu, runThere } from "../ui/menu-commands";
import { togglePanel } from "../ui/panels";
import { askProject } from "../ui/project-ask";

/** Something that can be done from any place. */
export interface Command {
  readonly key: string;
  readonly name: string;
  /** Of what it is. */
  readonly kind: string;
  /** Other words with which a person may look for it. */
  readonly also?: string;
  readonly keys?: string;
  /** It asks something of the agent (ADR-0075). */
  readonly agent?: boolean;
  /** Why it cannot be done from here, in words. */
  readonly off?: string;
  run(): void;
}

const place = (name: string, kind: string, route: Route, also = "", keys?: string): Command => ({
  // Two rows can open the same place by two names.
  key: `place ${route} ${name}`,
  name,
  kind,
  also,
  ...(keys === undefined ? {} : { keys }),
  run: () => go(route),
});
/** What a menu of a place does: the place is opened, and the row of that name is run. */
const there = (
  route: Route,
  name: string,
  kind: string,
  also = "",
  more: Pick<Command, "keys" | "agent"> = {},
): Command => ({
  key: `there ${name}`,
  name,
  kind,
  also,
  ...more,
  run: () => runThere(route, name),
});

/** Every place, what is begun in each, and what is looked for by a name that no screen shows. */
export function commandsOfTheApplication(): Command[] {
  const library = t`Library`;
  const files = t`Files`;
  const analysis = t`Analysis`;
  const claims = t`Claims`;
  const notes = t`Notes`;
  const agent = t`Agent`;
  const manuscript = t`Manuscript`;
  const settings = t`Settings`;
  const view = t`View`;
  const going = t`Place`;
  return [
    place(t`Go to Agent`, going, "agent", t`chat assistant ask`),
    place(t`Go to Files`, going, "files", t`explorer folder`),
    place(t`Go to Library`, going, "library", t`references bibliography papers`),
    place(t`Go to Notes`, going, "notes"),
    place(t`Go to Analysis`, going, "notebook", t`Python R Julia Jupyter code run`),
    place(t`Go to Claims`, going, "ledger", t`evidence ledger`),
    place(t`Go to Maps`, going, "map", t`canvas concept map`),

    {
      key: "project new",
      name: t`New project…`,
      kind: t`Project`,
      also: t`create folder begin`,
      run: () => askProject("new"),
    },
    {
      key: "project other",
      name: t`Open project…`,
      kind: t`Project`,
      also: t`switch another folder recent`,
      run: () => askProject("selector"),
    },
    place(t`Search literature…`, library, "discover", t`papers find discover OpenAlex PubMed`),
    there("library", t`Add a reference…`, library, t`DOI new source paper by hand`),
    there("library", t`Import references (.bib, .ris)…`, library, t`BibTeX Mendeley EndNote`),
    there("library", t`Import from Zotero…`, library, t`collections`),
    there("library", t`Import from EndNote…`, library, "enl enlx"),
    there("library", t`Import a folder of PDFs…`, library, t`papers add documents`),
    place(t`Review imported documents`, library, "imports"),
    {
      key: "systematic",
      name: t`Systematic review…`,
      kind: library,
      also: t`PRISMA protocol screening meta-analysis extraction`,
      run: () => {
        window.location.hash = systematicHref("new");
      },
    },
    place(t`Open the vocabulary`, library, "keywords", t`keywords tags`),
    place(
      t`Suggestions`,
      library,
      "review-queue",
      t`review accept keywords synonyms authors same person`,
    ),
    there("library", t`Check for retractions…`, library, t`retracted withdrawn correction`),
    place(t`Open the themes`, library, "taxonomy", t`taxonomy collections classify folders`),
    place(t`Open the vocabulary map`, library, "vocabulary-map", t`network graph keywords`),
    place(
      t`Open the bibliometrics`,
      library,
      "bibliometrics",
      t`charts authors journals years citations statistics`,
    ),
    there("bibliometrics", t`Export the works`, library, t`CSV table save`),
    place(t`Manage libraries…`, library, "manage", t`folder connect new library`),

    there("files", t`New file…`, files, t`create Lean proof text`, { keys: "Ctrl+N" }),
    there("files", t`New folder…`, files, t`create directory`),
    ...[t`Article…`, t`Report…`, t`Thesis…`].map((kind) =>
      there("files", inMenu(t`New manuscript`, kind), files, t`create LaTeX paper document`),
    ),
    there("files", t`New figure of several panels…`, files, t`create compose picture multi-panel`),
    there("files", t`Search in files…`, files, t`find text grep replace`, { keys: "Ctrl+Shift+F" }),

    there("notebook", t`New script`, analysis, t`create Python`, { keys: "Ctrl+Alt+N" }),
    there("notebook", t`New notebook`, analysis, t`create Jupyter ipynb R Julia`),
    there(
      "notebook",
      t`A folder of another computer…`,
      analysis,
      t`remote server cluster SSH Slurm HPC Colab`,
    ),
    place(
      t`Other computers`,
      analysis,
      "computers",
      t`remote server cluster SSH jobs queue Slurm HPC Colab`,
    ),
    place(t`Manage environments`, analysis, "environments", t`packages conda pixi kernel install`),
    place(t`Kept results`, analysis, "kept-results", t`run again compare reproduce`),
    place(
      t`Package to deposit`,
      analysis,
      "deposit",
      t`export share Zenodo data archive reproduce`,
    ),

    there("notes", t`New note…`, notes, t`create write`),
    there("notes", t`New map…`, notes, t`create canvas`),
    {
      key: "problems",
      name: t`Open problems`,
      kind: claims,
      also: t`gap question unsolved not known`,
      run: () => goClaim(OPEN_PROBLEMS),
    },
    there("ledger", t`New claim`, claims, t`create evidence statement`),
    there("ledger", t`New open problem`, claims, t`create question gap`),
    there("ledger", t`Study plan`, claims, t`preregistration hypothesis protocol`),

    there("agent", t`Research session`, agent, t`new chat conversation`, { agent: true }),
    there("agent", t`Only from my sources`, agent, t`new session answer from my library quotes`, {
      agent: true,
    }),
    there("agent", t`Have something reviewed…`, agent, t`independent review peer critic`, {
      agent: true,
    }),

    there("manuscript", t`Check before submitting…`, manuscript, t`submission journal errors`),
    there("manuscript", t`Methods from the records…`, manuscript, t`write section`),
    there(
      "manuscript",
      t`Write the letter to the editor…`,
      manuscript,
      t`cover letter submission`,
      {
        agent: true,
      },
    ),
    there(
      "manuscript",
      t`Answer the reviewers…`,
      manuscript,
      t`response letter rebuttal referees revision`,
      {
        agent: true,
      },
    ),
    there("manuscript", t`Send for review…`, manuscript, t`share co-author comments`),
    there("manuscript", t`Open a review that came back…`, manuscript, t`comments co-author`),
    there("manuscript", t`Versions`, manuscript, t`history compare snapshot`),
    ...[t`One .tex for the journal…`, t`Word document…`, t`Slides or a poster…`, t`The PDF…`].map(
      (kind) =>
        there(
          "manuscript",
          inMenu(t`Export`, kind),
          manuscript,
          t`save as docx Beamer presentation talk`,
        ),
    ),
    {
      key: "chart",
      name: t`Extract data from the chart…`,
      kind: files,
      also: t`chart graph digitize table CSV figure`,
      off: t`Open the picture, or choose the figure in the PDF.`,
      run: () => undefined,
    },

    place(t`Settings`, settings, "settings", t`preferences options configuration`, "Ctrl+,"),
    place(t`Change the language…`, settings, "settings-appearance", t`theme dark light colours`),
    place(t`Choose the models`, settings, "settings-models", t`agent provider key API`),
    place(t`Change the keys…`, settings, "settings-latex", t`keyboard shortcuts keys Vim Emacs`),
    place(t`Permissions of the agent`, settings, "settings-permissions", t`allow ask`),
    place(
      t`How the texts are written`,
      settings,
      "settings-project",
      t`style voice journal manner learn`,
    ),
    place(t`About the project`, settings, "settings-project", t`rules description libraries`),
    place(
      t`Work from another program`,
      settings,
      "settings-models",
      "Claude Code Codex OpenCode MCP",
    ),
    place(t`Settings of LaTeX and writing`, settings, "settings-latex", t`TeX compiler spelling`),
    {
      key: "back",
      name: t`Go back`,
      kind: view,
      keys: "Alt+←",
      also: t`previous page return history`,
      run: () => window.history.back(),
    },
    {
      key: "forward",
      name: t`Go forward`,
      kind: view,
      keys: "Alt+→",
      also: t`next page history`,
      run: () => window.history.forward(),
    },
    {
      key: "side",
      name: t`Show or hide the side panel`,
      kind: view,
      keys: "Ctrl+B",
      run: () => togglePanel("side"),
    },
    {
      key: "dock",
      name: t`Show or hide the dock`,
      kind: view,
      keys: "Ctrl+J",
      run: () => togglePanel("dock"),
    },
    { key: "help", name: t`Help`, kind: view, keys: "F1", also: t`keys shortcuts`, run: openHelp },
  ];
}
