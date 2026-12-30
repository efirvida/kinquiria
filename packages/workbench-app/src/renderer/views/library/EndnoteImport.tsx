import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { Choice } from "../../ui/Choice";
import { Failure } from "../../ui/Failure";
import { Icon } from "../../ui/Icon";
import { type OnRead, useBringing } from "./Bringing";
import { FolderField } from "./FolderField";
import { chooseLibrary } from "./LibraryChoice";
import { LibraryDialog } from "./LibraryDialog";
import { LibrarySelect } from "./ReferenceEditor";
import { isWritable, type Location } from "./types";

/** Import from EndNote (library.html `#endnote`): the file of its library, what it has, and the library here that it is for. */
export function EndnoteImport({
  path,
  libraryId,
  onRead,
  onClose,
}: {
  path: readonly Location[];
  /** The library on screen, offered first. */
  libraryId: string | null;
  onRead: OnRead;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [file, setFile] = useState("");
  const look = useRequest("library.endnote.look", file === "" ? null : { path: file });
  const writable = path.filter(isWritable);
  const [to, setTo] = useState(
    (writable.find((library) => library.id === libraryId) ?? writable[0])?.id,
  );
  const [copies, setCopies] = useState(true);
  const [notes, setNotes] = useState(true);
  const bringing = useBringing("EndNote", { onRead, onClose });
  const { reading, error } = bringing;

  const found = look.loading || look.error !== undefined ? undefined : look.data;
  const folder = `${found?.name}.Data`;
  const read = async () => {
    if (to === undefined) return;
    chooseLibrary(to);
    await bringing.begin((bridge) =>
      bridge.request("library.endnote.read", {
        path: file,
        libraryId: to,
        pdfs: copies && (found?.pdfs ?? 0) > 0,
        notes,
      }),
    );
  };
  return (
    <LibraryDialog
      id="endnote"
      icon="book-open"
      title={t`Import from EndNote`}
      note={<Trans>What is read waits in Documents to review. EndNote is not changed.</Trans>}
      onClose={reading ? bringing.close : onClose}
      actions={
        reading ? (
          bringing.stop
        ) : (
          <>
            <button className="btn" type="button" onClick={onClose}>
              <Trans>Cancel</Trans>
            </button>
            {found !== undefined && (
              <button
                className="btn btn-primary"
                type="button"
                disabled={found.references === 0 || to === undefined}
                onClick={() => void read()}
              >
                {t`${plural(found.references, { one: "Read # reference", other: "Read # references" })}`}
              </button>
            )}
          </>
        )
      }
    >
      {reading ? (
        bringing.progress
      ) : (
        <>
          <div className="lb-field">
            <span>
              <Trans>Library of EndNote</Trans>
            </span>
            <FolderField
              id="en-file"
              value={file}
              empty={t`A file .enl or .enlx, or the XML that it exports`}
              button={t`Choose file…`}
              dialog="dialog.chooseEndnote"
              name={t`Library of EndNote`}
              autofocus
              onChange={setFile}
            />
          </div>
          {file !== "" && look.loading && (
            <p className="meta" role="status">
              <Trans>Looking at the library…</Trans>
            </p>
          )}
          {look.error !== undefined && !look.loading && (
            <div className="notice is-warn" role="status">
              <Icon name="alert" />
              <div>
                <p>{look.error}</p>
              </div>
            </div>
          )}
          {found !== undefined && (
            <>
              {to !== undefined && (
                <div className="lb-field">
                  <label htmlFor="en-to">
                    <Trans>Add to</Trans>
                  </label>
                  <LibrarySelect id="en-to" libraries={writable} value={to} onChange={setTo} />
                </div>
              )}
              {found.pdfs + found.pdfsAway + found.notes > 0 && (
                <div className="choices">
                  {found.pdfs + found.pdfsAway > 0 && (
                    <Choice
                      checked={copies && found.pdfs > 0}
                      disabled={found.pdfs === 0}
                      onChange={setCopies}
                      label={<Trans>Copy the PDFs</Trans>}
                    >
                      {found.pdfs > 0
                        ? t`${plural(found.pdfs, { one: "# reference has one. It stays in EndNote too.", other: "# references have one. They stay in EndNote too." })}`
                        : t`${plural(found.pdfsAway, { one: "# reference has one, and it is not beside the file.", other: "# references have one, and they are not beside the file." })} Put the folder ${folder} next to it.`}
                    </Choice>
                  )}
                  {found.notes > 0 && (
                    <Choice
                      checked={notes}
                      onChange={setNotes}
                      label={<Trans>Copy the research notes</Trans>}
                    >
                      {t`${plural(found.notes, { one: "# reference has some.", other: "# references have some." })}`}
                    </Choice>
                  )}
                </div>
              )}
            </>
          )}
          {error !== undefined && <Failure>{error}</Failure>}
        </>
      )}
    </LibraryDialog>
  );
}
