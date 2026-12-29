import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { BinaryFacts } from "../../../ui/Facts";
import { Failure } from "../../../ui/Failure";
import { Icon } from "../../../ui/Icon";
import { Opening } from "../../../ui/Opening";
import type { DocumentHandle, TextHost } from "../../types";
import { useLegacyRead } from "../legacyRead";

/** The most of a text the server reads, and so the most that is shown of one that only opens for reading. */
const MOST = 16 * 1024 * 1024;

/**
 * The text of a document: its buffer, or, above the edit limit, what the server reads of it. `instead` is what to show
 * while there is no text: that it is being read, why it could not be read, or what is known of a file that is not text.
 */
export function useWholeText(
  document: DocumentHandle,
  host: TextHost,
): { text: string | undefined; instead: ReactNode; cut: ReactNode } {
  const { t } = useLingui();
  const needsRead = document.text === undefined;
  const { read, error } = useLegacyRead(host, document.path, document.revision, needsRead, MOST);
  const text = document.text ?? (read?.kind === "text" ? read.text : undefined);
  const cut =
    document.text === undefined && read?.kind === "text" && read.truncated ? (
      <div className="notice is-slim" role="status">
        <Icon name="info" />
        <p>{t`Only the first 16 MB are shown.`}</p>
      </div>
    ) : null;
  if (text !== undefined) return { text, instead: null, cut };
  if (error !== undefined)
    return {
      text,
      cut,
      instead: <Failure>{error}</Failure>,
    };
  return {
    text,
    cut,
    instead:
      read === undefined ? (
        <Opening path={document.path} />
      ) : (
        <BinaryFacts bytes={document.read.bytes} mediaType={document.read.mediaType} />
      ),
  };
}
