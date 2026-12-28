import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg, plural } from "@lingui/core/macro";
import { i18n } from "../i18n/language";
import { listOf } from "../i18n/list";

type Standing = Methods["proofs.ties"]["result"]["ties"][number]["state"];

/** Why a theorem that somebody took does not hold up what it did (ADR-0085). */
export function proofWords({
  state,
  through,
}: {
  readonly state: Exclude<Standing, "proved">;
  /** What it uses that has a gap. */
  readonly through?: readonly string[] | undefined;
}): string {
  const list = listOf(through ?? []);
  switch (state) {
    case "gap":
      return through === undefined
        ? i18n._(msg`It has a gap: a line says “sorry”`)
        : plural(through.length, {
            one: `Rests on a gap: ${list} is not proved`,
            other: `Rests on a gap: ${list} are not proved`,
          });
    case "assumes":
      return i18n._(msg`It rests on something its file takes as true`);
    case "changed":
      return i18n._(msg`The theorem changed since it was checked`);
    case "other":
      return i18n._(msg`It is proved, and it states something else than when it was added`);
    case "refused":
      return i18n._(msg`Lean does not accept its file`);
    case "lost":
      return i18n._(msg`The theorem is not in its file any more`);
  }
}
