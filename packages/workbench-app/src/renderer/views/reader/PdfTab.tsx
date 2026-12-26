import { useLingui } from "@lingui/react/macro";
import { type ReaderTarget, readerHref } from "../../pdf/target";
import { Icon } from "../../ui/Icon";
import { closePdf } from "./openPdfs";
import { useShortName } from "./useShortName";

/**
 * One PDF's tab in the Library views strip (reader.html), after Import: its short name ("Okonkwo 2019"), the file
 * icon and a close mark. The one shown is a button like the other closeable tabs; the others are links to their PDF.
 */
export function PdfTab({ target, selected }: { target: ReaderTarget; selected: boolean }) {
  const { t } = useLingui();
  const label = useShortName(target);
  const close = (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the mockup draws the close icon as an image (role img) inside the tab
    <span
      className="tab-close"
      role="img"
      aria-label={t`Close ${label}`}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        closePdf(target);
      }}
    >
      <Icon name="x" size="sm" />
    </span>
  );
  return selected ? (
    <button
      className="tab"
      role="tab"
      type="button"
      id="tab-main-reader"
      aria-selected="true"
      tabIndex={0}
    >
      <Icon name="file-text" />
      {label} {close}
    </button>
  ) : (
    <a className="tab" role="tab" href={readerHref(target)} aria-selected="false" tabIndex={-1}>
      <Icon name="file-text" />
      {label} {close}
    </a>
  );
}
