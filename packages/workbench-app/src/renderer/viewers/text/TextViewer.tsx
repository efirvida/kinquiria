import { BinaryFacts } from "../../ui/Facts";
import { Icon } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import { useLegacyRead } from "../shared/legacyRead";
import type { ViewerProps } from "../types";

/** A text file as plain text, with the beginning of one too long to be offered whole. */
export default function TextViewer({ document, host }: ViewerProps) {
  const name = baseName(document.path);
  // A notebook or a canvas is offered as its parsed JSON, and a text above the offer is not offered: both show the file's text.
  const needsRead = document.text === undefined;
  const { read, error } = useLegacyRead(host, document.path, document.revision, needsRead);
  if (!needsRead || read?.kind === "text") {
    const text = document.text ?? (read?.kind === "text" ? read.text : "");
    const truncated = read?.kind === "text" && read.truncated;
    return (
      <>
        {truncated && (
          <p className="notice" role="note">
            <Icon name="info" />
            Only the beginning is shown. The end of this file is not shown.
          </p>
        )}
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
        <section className="text-scroll" aria-label={`Contents of ${name}`} tabIndex={0}>
          <pre className="text-view">{text}</pre>
        </section>
      </>
    );
  }
  if (read !== undefined)
    return <BinaryFacts bytes={document.read.bytes} mediaType={document.read.mediaType} />;
  return error === undefined ? null : (
    <p className="notice is-error" role="alert">
      <Icon name="alert" />
      {error}
    </p>
  );
}
