import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { Choice } from "../../ui/Choice";
import { dateText } from "../../ui/day";
import { Icon } from "../../ui/Icon";
import { type OnRead, useBringing } from "./Bringing";
import { chooseLibrary } from "./LibraryChoice";
import { LibraryDialog } from "./LibraryDialog";
import { LibrarySelect } from "./ReferenceEditor";
import { isWritable, type Location } from "./types";

type Places = Methods["library.zotero.places"]["result"];
type Place = Extract<Places, { state: "ready" }>["places"][number];

/** Import from Zotero (library.html `#zotero`): what to read of the Zotero that is open on this computer, and for which library. */
export function ZoteroImport({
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
  const places = useRequest("library.zotero.places", {});
  const writable = path.filter(isWritable);
  const [to, setTo] = useState(
    (writable.find((library) => library.id === libraryId) ?? writable[0])?.id,
  );
  const [chosen, setChosen] = useState<string>();
  const [everything, setEverything] = useState(false);
  const [pdfs, setPdfs] = useState(true);
  const [notes, setNotes] = useState(true);
  const [collections, setCollections] = useState(true);
  const bringing = useBringing("Zotero", { onRead, onClose });
  const { reading, error } = bringing;

  const found = places.data?.state === "ready" ? places.data.places : [];
  const place = found.find(({ id }) => id === chosen) ?? found[0];
  const changed = everything ? undefined : place?.read?.changed;
  const count = changed ?? place?.references ?? 0;
  // A place is the whole library, or a collection of it.
  const [library] = (place?.id ?? "").split("/collections/");
  const hasCollections = found.some(({ id }) => id.startsWith(`${library}/collections/`));
  const read = async () => {
    if (place === undefined || to === undefined) return;
    chooseLibrary(to);
    await bringing.begin((bridge) =>
      bridge.request("library.zotero.read", {
        libraryId: to,
        place: place.id,
        what: changed === undefined ? "all" : "changed",
        pdfs,
        notes,
        collections: collections && hasCollections,
      }),
    );
  };
  const nameOf = ({ name, depth, references }: Place) =>
    `${"\u2003".repeat(depth)}${name || t`My Library`} (${references})`;
  const unreachable =
    places.data?.state === "closed" ? (
      <Says>
        <Trans>Zotero does not answer. Open it and try again.</Trans>
      </Says>
    ) : places.data?.state === "forbidden" ? (
      <Says
        more={
          <Trans>
            In Zotero: Settings › Advanced › Allow other applications on this computer to
            communicate with Zotero.
          </Trans>
        }
      >
        <Trans>Zotero does not let other programs read it.</Trans>
      </Says>
    ) : places.error !== undefined ? (
      <Says>{places.error}</Says>
    ) : undefined;
  return (
    <LibraryDialog
      id="zotero"
      icon="book-open"
      title={t`Import from Zotero`}
      note={
        unreachable === undefined ? (
          <Trans>What is read waits in Documents to review. Zotero is not changed.</Trans>
        ) : undefined
      }
      onClose={reading ? bringing.close : onClose}
      actions={
        reading ? (
          bringing.stop
        ) : (
          <>
            <button className="btn" type="button" onClick={onClose}>
              <Trans>Cancel</Trans>
            </button>
            {unreachable !== undefined ? (
              <button
                className="btn btn-primary"
                type="button"
                disabled={places.loading}
                onClick={places.reload}
              >
                <Trans>Try again</Trans>
              </button>
            ) : (
              <button
                className="btn btn-primary"
                type="button"
                disabled={count === 0 || to === undefined}
                onClick={() => void read()}
              >
                {t`${plural(count, { one: "Read # reference", other: "Read # references" })}`}
              </button>
            )}
          </>
        )
      }
    >
      {unreachable ??
        (reading ? (
          bringing.progress
        ) : place === undefined ? (
          <p className="meta" role="status">
            <Trans>Asking Zotero…</Trans>
          </p>
        ) : (
          <>
            <div className="lb-field">
              <label htmlFor="zt-place">
                <Trans>What to read</Trans>
              </label>
              <select
                className="select"
                id="zt-place"
                value={place.id}
                onChange={(event) => setChosen(event.target.value)}
              >
                {found.map((one) => (
                  <option key={one.id} value={one.id}>
                    {nameOf(one)}
                  </option>
                ))}
              </select>
            </div>
            {to !== undefined && (
              <div className="lb-field">
                <label htmlFor="zt-to">
                  <Trans>Add to</Trans>
                </label>
                <LibrarySelect id="zt-to" libraries={writable} value={to} onChange={setTo} />
              </div>
            )}
            <div className="choices">
              {place.read !== undefined && (
                <>
                  <Choice
                    among="zt-what"
                    checked={!everything}
                    onChange={() => setEverything(false)}
                    label={<Trans>New or changed</Trans>}
                  >
                    {t`${place.read.changed} since ${dateText(new Date(place.read.at))}`}
                  </Choice>
                  <Choice
                    among="zt-what"
                    checked={everything}
                    onChange={() => setEverything(true)}
                    label={<Trans>Everything</Trans>}
                  >
                    {t`${plural(place.references, { one: "# reference", other: "# references" })}`}
                  </Choice>
                </>
              )}
              <Choice checked={pdfs} onChange={setPdfs} label={<Trans>Copy the PDFs</Trans>}>
                <Trans>They stay in Zotero too</Trans>
              </Choice>
              <Choice
                checked={notes}
                onChange={setNotes}
                label={<Trans>Copy the notes and the marks on the PDFs</Trans>}
              >
                <Trans>They are yours to change here</Trans>
              </Choice>
              {hasCollections && (
                <Choice
                  checked={collections}
                  onChange={setCollections}
                  label={<Trans>Make themes of the collections</Trans>}
                >
                  <Trans>
                    Each reference has the theme of its collection. They are in Library › Themes
                  </Trans>
                </Choice>
              )}
            </div>
          </>
        ))}
      {error !== undefined && (
        <div className="notice is-error" role="alert">
          <Icon name="alert" />
          <p>{error}</p>
        </div>
      )}
    </LibraryDialog>
  );
}

function Says({ children, more }: { children: ReactNode; more?: ReactNode }) {
  return (
    <div className="notice is-warn" role="status">
      <Icon name="alert" />
      <div>
        <p>{children}</p>
        {more !== undefined && <p className="meta">{more}</p>}
      </div>
    </div>
  );
}
