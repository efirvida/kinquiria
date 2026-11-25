/** The checks on a name typed into the tree's New file and New folder row, before the server is asked. */

export type NewKind = "file" | "folder";

export type NameCheck = { path: string } | { error: string };

/**
 * A name typed under `dir` ("" is the project root). A folder name may hold `/` only to nest; a file name is one name.
 * Nothing absolute, no `..`, no `.git`: the server refuses these too, and this says why before asking it.
 */
export function checkName(typed: string, kind: NewKind, dir: string): NameCheck {
  const name = kind === "folder" ? typed.trim().replace(/\/+$/, "") : typed.trim();
  if (name === "") return { error: "Type a name." };
  if (name.includes("\0")) return { error: "A name cannot contain a NUL character." };
  if (/^([/\\]|[A-Za-z]:)/.test(name))
    return { error: "Use a name inside the project, not an absolute path." };
  if (kind === "file" && name.includes("/"))
    return { error: "A file name cannot contain /. Create the folder first." };
  const parts = name.split("/");
  if (parts.some((part) => part === "")) return { error: "A name cannot have an empty part." };
  if (parts.some((part) => part === "." || part === ".."))
    return { error: "A name cannot contain “.” or “..”." };
  if (parts.some((part) => part === ".git"))
    return { error: "The .git folder is not changed from here." };
  return { path: dir === "" ? name : `${dir}/${name}` };
}

/** The server's reason as a sentence; an existing name is said as the mockup says it. */
export function reasonOf(message: string, name: string, dir: string): string {
  if (message === "already exists")
    return `“${name}” already exists in ${dir === "" ? "the project" : `${dir}/`}.`;
  const sentence = message.charAt(0).toUpperCase() + message.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}
