import type { IconName } from "../../ui/Icon";
import type { Entry } from "./types";

const KINDS: readonly (readonly [RegExp, IconName])[] = [
  [/\.chart\.json$/i, "scatter"],
  [/\.(csv|tsv)$/i, "table"],
  [/\.(png|jpe?g|gif|webp|svg)$/i, "image"],
  [/\.pdf$/i, "book-open"],
  [/\.(mp4|webm|ogv|mov|mp3|wav|ogg|oga|m4a|flac)$/i, "play"],
  [/\.ipynb$/i, "notebook"],
  [/\.canvas$/i, "network"],
  [/\.bib$/i, "library"],
  [/\.(tex|py|js|ts|tsx|json|ya?ml|toml|sh|r|jl)$/i, "file-code"],
  [/\.(md|txt|rst|log)$/i, "file-text"],
];

/** The icon of an entry, by its name (files-shell.js). */
export function iconOf(entry: Pick<Entry, "kind" | "name">, open = false): IconName {
  if (entry.kind === "dir") return open ? "folder-open" : "folder";
  return KINDS.find(([names]) => names.test(entry.name))?.[1] ?? "file";
}
