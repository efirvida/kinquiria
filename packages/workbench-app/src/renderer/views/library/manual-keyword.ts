import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg, plural } from "@lingui/core/runtime-macro";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../../i18n/language.ts";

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
): { tone: "ok" | "error"; text: string } | undefined {
  if (check === undefined) return undefined;
  const { existing } = check;
  if (existing === undefined) return { tone: "ok", text: i18n._(msg`Not in the vocabulary yet.`) };
  if (existing.reason === "preferred-term")
    return { tone: "error", text: i18n._(msg`Already a preferred term.`) };
  const count = existing.documentCount;
  const there = i18n._(
    plural(
      { count },
      { one: "Already there, in # reference", other: "Already there, in # references" },
    ),
  );
  const owner = existing.preferredTerm?.label;
  return {
    tone: "error",
    text:
      owner === undefined ? `${there}.` : i18n._(msg`${{ there }}, as a variant of ${{ owner }}.`),
  };
}
