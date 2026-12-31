import type { OpenDialogOptions } from "electron";

/** The kinds of files as the dialog says them: the page gives these words in the person's language (`window.writing`). */
export type Kind =
  "references" | "fullTexts" | "vocabularies" | "reviewFiles" | "libraries" | "allFiles";

interface OpenDialog {
  readonly properties: NonNullable<OpenDialogOptions["properties"]>;
  /** What can be chosen, by its kind or by a name that is the same in every language. */
  readonly files?: readonly (readonly [Kind | "EndNote", readonly string[]])[];
  /** Where it opens: the project, or the hidden folder of the keys of SSH. */
  readonly at?: "project" | "keys";
}

const ALL = ["allFiles", ["*"]] as const;

/** The dialogs of the system with which the window asks for one path. It receives the path, or null when nothing was chosen. */
export const OPEN_DIALOGS: Readonly<Record<string, OpenDialog>> = {
  "dialog.chooseFolder": { properties: ["openDirectory"], at: "project" },
  "dialog.chooseFile": {
    properties: ["openFile"],
    at: "project",
    files: [["references", ["bib", "ris", "json", "pdf"]], ALL],
  },
  // On some computers the library of EndNote is a folder that the dialog shows as a file.
  "dialog.chooseEndnote": {
    properties: ["openFile"],
    files: [["EndNote", ["enl", "enlx", "xml"]], ALL],
  },
  // A full text the person holds, to attach to a reference.
  "dialog.chooseDocument": {
    properties: ["openFile"],
    files: [["fullTexts", ["pdf", "xml", "html", "htm"]], ALL],
  },
  // A controlled vocabulary, to match with the keywords of a library.
  "dialog.chooseVocabulary": {
    properties: ["openFile"],
    files: [["vocabularies", ["rdf", "skos", "xml", "ttl", "nt", "csv", "tsv"]], ALL],
  },
  // A copy to review, which becomes a project of its own (ADR-0086).
  "dialog.chooseReview": { properties: ["openFile"], files: [["reviewFiles", ["kqreview"]]] },
  // A whole library that somebody exported (ADR-0112), which becomes one of the person's.
  "dialog.chooseLibrary": { properties: ["openFile"], files: [["libraries", ["kqlibrary"]]] },
  // The key of a computer by SSH (ADR-0087): only its path is taken.
  "dialog.chooseKey": { properties: ["openFile", "showHiddenFiles"], at: "keys" },
};

/** What Electron is asked for one of them. */
export function openOptions(
  { properties, files, at }: OpenDialog,
  folders: { readonly project: string | undefined; readonly keys: string },
  words: Readonly<Record<string, string>>,
): OpenDialogOptions {
  const folder = at === undefined ? undefined : folders[at];
  return {
    properties: [...properties],
    ...(folder === undefined ? {} : { defaultPath: folder }),
    ...(files === undefined
      ? {}
      : {
          filters: files.map(([kind, extensions]) => ({
            name: words[kind] ?? kind,
            extensions: [...extensions],
          })),
        }),
  };
}
