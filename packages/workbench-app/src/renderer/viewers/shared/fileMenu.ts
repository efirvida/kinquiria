import { msg } from "@lingui/core/macro";
import { i18n } from "../../i18n/language";
import type { MenuRow } from "../../ui/Menu";
import type { LiveContributions, TextHost } from "../types";
import { askRow } from "./askRow";

/** The "…" of a file that is looked at and not edited (files-media.js): its own rows go after the ones of every file. */
export const lookMenu = (
  host: TextHost,
  own: readonly MenuRow[] = [],
): NonNullable<LiveContributions["menu"]> => ({
  name: i18n._(msg`More for this file`),
  rows: (rows) => [
    rows.openIn,
    ...rows.openAs,
    "-",
    rows.copyPath,
    rows.show,
    ...(own.length === 0 ? [] : ["-" as const, ...own]),
    "-",
    askRow([i18n._(msg`Describe it`), i18n._(msg`Find where it is used`)], (task) =>
      host.ask(task),
    ),
  ],
});
