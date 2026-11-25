import { languageOf } from "../../languages";
import { BinaryFacts } from "../../ui/Facts";
import { Icon } from "../../ui/Icon";
import { baseName, formatBytes } from "../../ui/paths";
import { TextEditor } from "../../ui/TextEditor";
import { useLegacyRead } from "../shared/legacyRead";
import type { ViewerProps } from "../types";

/**
 * A text file in the editor. It edits the document's shared buffer, never a copy (ADR-0060 §5); a text above the edit
 * limit is shown read-only, from its beginning, with the reason (files-text.html #too-large).
 */
export default function TextViewer({ document, host }: ViewerProps) {
  const name = baseName(document.path);
  const language = languageOf(document.path);
  // A notebook or a canvas is offered as its parsed JSON, and a text above the offer is not offered: both show the file's text.
  const needsRead = document.text === undefined;
  const { read, error } = useLegacyRead(host, document.path, document.revision, needsRead);
  const tooLarge = document.read.limit !== undefined;
  if (!needsRead || read?.kind === "text") {
    const text = document.text ?? (read?.kind === "text" ? read.text : "");
    const readOnly = needsRead;
    return (
      <>
        {tooLarge && (
          <section className="notice is-readonly" aria-labelledby="ro-title" role="status">
            <Icon name="lock" />
            <div className="conflict-body">
              <h3 className="conflict-title" id="ro-title">
                Read-only: too large to edit
              </h3>
              <p className="meta">
                This file is {formatBytes(document.read.bytes)}. Files edits text files up to 2 MB,
                so it opens read-only. You can still read, search and copy from it.
              </p>
            </div>
          </section>
        )}
        <div className="ed-scroll">
          <TextEditor
            path={document.path}
            value={text}
            language={language}
            readOnly={readOnly}
            label={readOnly ? `${name}, read-only` : name}
            onChange={document.setText}
            onSave={() => void document.save()}
            onCursor={host.publishSelection}
          />
        </div>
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
