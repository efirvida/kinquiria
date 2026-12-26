import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { excerpt } from "../../pdf/anchor";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";

/** What other projects of the library noted on this source and shared (reader.html, "From other projects"): to read, and to copy. */
export function SharedNotes({ qualifiedRef }: { qualifiedRef: string }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { data, reload } = useRequest("notes.shared", { qualifiedRef });
  const [failure, setFailure] = useState<string>();
  useEvent("annotations.changed", reload);
  useEvent("files.changed", reload);
  const notes = data?.notes ?? [];
  if (notes.length === 0) return null;
  const copy = async (libraryId: string, id: string) => {
    setFailure(undefined);
    try {
      await bridge.request("notes.copy", { libraryId, id });
      reload();
    } catch (error) {
      setFailure(messageOf(error));
    }
  };
  return (
    <Fold
      id="shared-notes"
      className="ref-fold"
      label={t`From other projects`}
      end={<span className="meta">{notes.length}</span>}
    >
      <ul className="rd-hls" id="rd-shared">
        {notes.map(({ id, libraryId, text, author, project, copied, page }) => (
          <li className="rd-hl" key={`${libraryId}/${id}`}>
            <div className="rd-hl-top">
              <span>{page === undefined ? t`The whole source` : t`p. ${page}`}</span>
              <button
                className="btn btn-ghost btn-sm rd-hl-more"
                type="button"
                disabled={copied}
                onClick={() => void copy(libraryId, id)}
              >
                {copied ? <Trans>Copied</Trans> : <Trans>Copy to this project</Trans>}
              </button>
            </div>
            <p className="rd-hl-q">{excerpt(text, 200)}</p>
            <p className="rd-hl-why">
              {author} · {project}
            </p>
          </li>
        ))}
      </ul>
      {failure !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {failure}
        </p>
      )}
    </Fold>
  );
}
