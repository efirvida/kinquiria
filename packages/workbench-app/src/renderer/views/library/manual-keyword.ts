import type { Methods } from "@kinquiria/workbench-server/protocol";

export type KeywordCheck = Methods["keywords.manual.check"]["result"];
type Request = <M extends "keywords.manual.check" | "keywords.manual.create">(
  method: M,
  params: Methods[M]["params"],
) => Promise<Methods[M]["result"]>;

const scoped = (libraryId: string | null) => (libraryId === null ? {} : { libraryId });

/** Read-only: asked on every keystroke. */
export const checkKeyword = (request: Request, label: string, libraryId: string | null) =>
  request("keywords.manual.check", { label, ...scoped(libraryId) });

/** The person writes a keyword. A taken name is refused by the server; the caller shows that as a plain error. */
export const createKeyword = (request: Request, label: string, libraryId: string | null) =>
  request("keywords.manual.create", { label, ...scoped(libraryId) });

/**
 * The line under the field. The words are the label and the preferred term's own label, never text derived from
 * the stemmed normal form. Nothing for an empty field.
 */
export function checkLine(
  check: KeywordCheck | undefined,
  typed: string,
): { tone: "ok" | "error"; text: string } | undefined {
  if (check === undefined) return undefined;
  const { existing } = check;
  if (existing === undefined) return { tone: "ok", text: "Not in the vocabulary yet." };
  if (existing.reason === "preferred-term")
    return {
      tone: "error",
      text: `Already a preferred term: ${existing.preferredTerm?.label ?? existing.label ?? typed}.`,
    };
  return {
    tone: "error",
    text: `Already exists: ${existing.label ?? typed} · ${existing.documentCount} documents${existing.preferredTerm ? `, a variant of ${existing.preferredTerm.label}` : ""}.`,
  };
}
