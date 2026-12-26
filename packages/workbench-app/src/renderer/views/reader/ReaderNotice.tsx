import type { Placement } from "@kinquiria/library/annotations";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { placesCount } from "../../pdf/passages";
import { Icon } from "../../ui/Icon";
import { useReferences } from "../../ui/useReferences";

/** What the reader says over the pages, and what to do about it (reader.html `#rd-notice`). */
export function ReaderNotice({
  children,
  actions,
}: {
  children: ReactNode;
  actions: readonly {
    readonly label: string;
    readonly act: () => void;
    readonly busy?: boolean;
    /** Why it cannot be done now, in words. */
    readonly unavailable?: string | undefined;
  }[];
}) {
  return (
    <div className="rd-notice" role="status">
      <Icon name="alert" />
      <p>{children}</p>
      {actions.map(({ label, act, busy = false, unavailable }) => (
        <button
          key={label}
          className="btn btn-sm"
          type="button"
          aria-busy={busy}
          aria-disabled={unavailable !== undefined}
          title={unavailable}
          disabled={busy}
          onClick={unavailable === undefined ? act : undefined}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** The work that is read was retracted, or its journal warns of it: said over its pages, before somebody takes a passage. */
export function RetractedNotice({
  qualifiedRef,
  onWhy,
}: {
  qualifiedRef: string | undefined;
  onWhy(): void;
}) {
  const { t } = useLingui();
  const facts = useReferences(qualifiedRef === undefined ? [] : [qualifiedRef]);
  const mark = facts.get(qualifiedRef ?? "")?.metadata.retraction?.mark;
  if (mark === undefined) return null;
  return (
    <ReaderNotice actions={[{ label: t`See why`, act: onWhy }]}>
      {
        {
          retracted: t`You marked this work as retracted.`,
          reported: t`A source reports that this work was retracted. You have not decided yet.`,
          concern: t`The journal of this work warns that what it says may not hold.`,
        }[mark]
      }
    </ReaderNotice>
  );
}

/** The file of the source was replaced: how many notes are not at their old place, and the way to place them together. */
export function ReplacedNotice({
  placements,
  found,
  busy,
  onLook,
  onDone,
}: {
  placements: ReadonlyMap<string, Placement>;
  /** How many the last look put in their place. */
  found: number | undefined;
  busy: boolean;
  onLook(): void;
  onDone(): void;
}) {
  const { t } = useLingui();
  const { lost, review, moved } = placesCount(placements);
  const all = lost + review + moved;
  if (all === 0 && found === undefined) return null;
  if (found !== undefined) {
    const left = [
      review > 0 &&
        t`${plural(review, { one: "# note needs review", other: "# notes need review" })}`,
      lost > 0 &&
        t`${plural(lost, { one: "# note lost its place", other: "# notes lost their place" })}`,
      moved > 0 && t`${plural(moved, { one: "# note moved", other: "# notes moved" })}`,
    ].filter((part) => part !== false);
    return (
      <ReaderNotice actions={[{ label: t`Done`, act: onDone }]}>
        {t`Found ${found} more.`}
        {left.length > 0 && ` ${left.join(", ")}.`}
      </ReaderNotice>
    );
  }
  const parts = [
    lost > 0 && t`${lost} lost`,
    review > 0 && t`${review} to review`,
    moved > 0 && t`${moved} moved`,
  ].filter((part) => part !== false);
  return (
    <ReaderNotice actions={[{ label: t`Look again`, busy, act: onLook }]}>
      {t`${plural(all, { one: "The file of this source was replaced, and # note is not at its old place", other: "The file of this source was replaced, and # notes are not at their old place" })}`}
      {`: ${parts.join(", ")}.`}
    </ReaderNotice>
  );
}
