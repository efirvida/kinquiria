import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg } from "@lingui/core/macro";
import { i18n } from "../i18n/language";
import { mainManuscript } from "../route";

/** Something of the project that a manuscript can have, by the id its text names. */
export interface Insertable {
  readonly kind: "figure" | "table" | "passage" | "note";
  readonly chosen: string;
}

type Request = <M extends "manuscript.list" | "manuscript.file.keep">(
  method: M,
  params: Methods[M]["params"],
) => Promise<Methods[M]["result"]>;

/**
 * "Put in the manuscript…", wherever it is asked: the main manuscript opens at its window of Insert with this chosen. `make` keeps
 * what is not kept yet, and is not called when there is no manuscript. Rejects with the reason, in words.
 */
export async function putInManuscript(
  request: Request,
  make: () => Insertable | Promise<Insertable>,
  open: (manuscript: string, what: Insertable) => void,
): Promise<void> {
  const manuscript = mainManuscript(await request("manuscript.list", {}));
  if (manuscript === undefined) throw new Error(i18n._(msg`This project has no manuscript yet.`));
  open(manuscript, await make());
}
