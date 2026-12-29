import { FIGURE_SUFFIX, isFigureFile } from "@kinquiria/formats";
import { msg } from "@lingui/core/runtime-macro";
import { i18n } from "../../i18n/language.ts";
import { checkedBy, checkTab } from "./check/check-tab.ts";
import type { ManuscriptTemplate } from "./manuscriptTemplates.ts";

/** The checks on a name typed for a new file or folder, or over an entry's own, before the server is asked. */

export type NewKind = "file" | "folder" | "figure" | ManuscriptTemplate;

export type NameCheck = { path: string } | { error: string };

/**
 * A name typed under `dir` ("" is the project root). A folder name may hold `/` only to nest; a file name is one name.
 * Nothing absolute, no `..`, no `.git`: the server refuses these too, and this says why before asking it.
 */
export function checkName(typed: string, kind: NewKind, dir: string): NameCheck {
  const name = kind === "folder" ? typed.trim().replace(/\/+$/, "") : typed.trim();
  if (name === "") return { error: i18n._(msg`Write a name.`) };
  if (name.includes("\0")) return { error: i18n._(msg`A name cannot contain a NUL character.`) };
  if (/^([/\\]|[A-Za-z]:)/.test(name))
    return { error: i18n._(msg`Use a name inside the project, not an absolute path.`) };
  if (kind !== "folder" && name.includes("/"))
    return { error: i18n._(msg`A file name cannot contain /. Create the folder first.`) };
  const parts = name.split("/");
  if (parts.some((part) => part === ""))
    return { error: i18n._(msg`A name cannot have an empty part.`) };
  if (parts.some((part) => part === "." || part === ".."))
    return { error: i18n._(msg`A name cannot contain “.” or “..”.`) };
  if (parts.some((part) => part === ".git"))
    return { error: i18n._(msg`The .git folder is not changed from here.`) };
  // A figure is known by its name.
  const whole = kind === "figure" && !isFigureFile(name) ? `${name}${FIGURE_SUFFIX}` : name;
  return { path: dir === "" ? whole : `${dir}/${whole}` };
}

/** The server's reason as a sentence; an existing name is said as the mockup says it. */
export function reasonOf(message: string, name: string, dir: string): string {
  if (message === "already exists")
    return dir === ""
      ? i18n._(msg`“${{ name }}” already exists in the project.`)
      : i18n._(msg`“${{ name }}” already exists in ${{ dir }}/.`);
  const sentence = message.charAt(0).toUpperCase() + message.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}

export type RenameCheck = { path: string } | { unchanged: true } | { error: string };

/** A name typed over an entry's own: one name, in the same folder. The server refuses the rest (taken, the application's folder). */
export function checkRename(typed: string, entry: { readonly path: string }): RenameCheck {
  if (typed.includes("/")) return { error: i18n._(msg`A name cannot contain /.`) };
  const dir = entry.path.includes("/") ? entry.path.slice(0, entry.path.lastIndexOf("/")) : "";
  const checked = checkName(typed, "file", dir);
  if ("error" in checked) return checked;
  return checked.path === entry.path ? { unchanged: true } : checked;
}

/** The tab a path names, after `from` (a file, or a folder and all inside it) became `to`. */
export const follow = (path: string, from: string, to: string): string => {
  const checked = checkedBy(path);
  if (checked !== undefined) return checkTab(follow(checked, from, to));
  return path === from
    ? to
    : path.startsWith(`${from}/`)
      ? `${to}${path.slice(from.length)}`
      : path;
};

/** The open tabs and the active one after a rename: each keeps its place and takes the new path. */
export function followRename(
  tabs: readonly string[],
  active: string | undefined,
  from: string,
  to: string,
): { tabs: string[]; active: string | undefined } {
  return {
    tabs: tabs.map((path) => follow(path, from, to)),
    active: active === undefined ? undefined : follow(active, from, to),
  };
}
