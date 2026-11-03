import { Icon } from "./Icon";

/**
 * The expand control of a clamped block ("Show more" / "Show less", "Show all N" / "Show fewer"): one button
 * for the Library dock's abstract and the Keywords dock's documents. The chevron is always the down one; the
 * mockup stylesheet turns it when `aria-expanded` is true.
 */
export function ShowMore({
  expanded,
  controls,
  collapsedLabel,
  expandedLabel,
  onToggle,
  id,
  hidden,
  unavailableReason,
}: {
  expanded: boolean;
  /** The id of the block this button expands. */
  controls: string;
  collapsedLabel: string;
  expandedLabel: string;
  onToggle(): void;
  id?: string;
  hidden?: boolean;
  /** When the block has nothing to expand: the button stays, disabled, and says why. */
  unavailableReason?: string;
}) {
  return (
    <button
      className="btn btn-ghost btn-sm abstract-more"
      type="button"
      id={id}
      aria-expanded={expanded}
      aria-controls={controls}
      hidden={hidden}
      {...(unavailableReason === undefined
        ? {}
        : { disabled: true, title: `${unavailableReason}: not yet available` })}
      onClick={onToggle}
    >
      <span>{expanded ? expandedLabel : collapsedLabel}</span>
      <Icon name="chevron-down" size="sm" />
    </button>
  );
}
