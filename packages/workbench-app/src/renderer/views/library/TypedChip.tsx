import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { isoDay } from "../../ui/day";
import { Icon } from "../../ui/Icon";
import { whoIs } from "./library-import";
import type { SourceDetail } from "./types";

/** What a person typed over a reference's data, and was never looked up (the server's `typed`). */
export type Typed = NonNullable<SourceDetail["metadata"]["typed"]>;

const NOT_LOOKED_UP = msg`Nothing was looked up.`;

/**
 * The mark of a value a person typed (`.chip.typed-chip`, mockup.css): the pencil and *Typed by you*. `icon` draws the
 * pencil alone for a table cell, with the words as its name and tooltip.
 */
export function TypedChip({ typed, icon = false }: { typed: Typed; icon?: boolean }) {
  const { t } = useLingui();
  const words = t`Typed by ${whoIs(typed.actor)}`;
  return icon ? (
    <span
      className="chip typed-chip chip-icon"
      role="img"
      aria-label={words}
      title={`${words}. ${t(NOT_LOOKED_UP)}`}
    >
      <Icon name="pencil" />
    </span>
  ) : (
    <span className="chip typed-chip">
      <Icon name="pencil" />
      {words}
    </span>
  );
}

/** The line under the fields of a reference that carries the mark (`p.note-caption`). */
export function TypedCaption({ typed }: { typed: Typed }) {
  const { t } = useLingui();
  const date = isoDay(typed.ts);
  return (
    <p className="note-caption">
      {t`Typed by ${whoIs(typed.actor)} on ${date}.`} {t(NOT_LOOKED_UP)}
    </p>
  );
}
