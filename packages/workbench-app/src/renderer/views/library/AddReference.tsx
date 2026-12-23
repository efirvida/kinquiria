import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { messageOf, refusalOf, useBridge } from "../../bridge/bridge";
import { goReference, HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { LibraryDialog } from "./LibraryDialog";
import { LibrarySelect, NewReferenceEditor } from "./ReferenceEditor";
import { isWritable, type Location } from "./types";

type Found = Methods["library.reference.find"]["result"];

/**
 * Add a reference (library.html `#add-reference`): a DOI, a number, a link or a title is looked for, and what is found goes
 * into the library the person chooses. What no source knows is typed in the editor.
 */
export function AddReference({
  path,
  libraryId,
  onClose,
}: {
  path: readonly Location[];
  /** The library on screen, offered first. */
  libraryId: string | null;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const writable = path.filter(isWritable);
  const [text, setText] = useState("");
  const [to, setTo] = useState(
    writable.some((library) => library.id === libraryId) ? libraryId : (writable[0]?.id ?? null),
  );
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Found>();
  const [error, setError] = useState<ReactNode>();
  const [typing, setTyping] = useState(false);

  const opened = (ref: string) => {
    onClose();
    goReference(ref);
  };
  if (typing && to !== null)
    return (
      <NewReferenceEditor
        libraries={writable}
        libraryId={to}
        onLibrary={setTo}
        onAdded={opened}
        onCancel={onClose}
      />
    );

  const find = async () => {
    if (text.trim() === "" || busy) return;
    setBusy(true);
    setError(undefined);
    setFound(undefined);
    try {
      setFound(await bridge.request("library.reference.find", { text: text.trim() }));
    } catch (failure) {
      setError(
        refusalOf(failure).code === "network_not_granted" ? (
          <Trans>
            The network is off for this project, so nothing was looked up.{" "}
            <a href={HREF["settings-sources"]}>Library and sources</a>
          </Trans>
        ) : (
          messageOf(failure)
        ),
      );
    } finally {
      setBusy(false);
    }
  };
  const add = async () => {
    if (found?.status !== "found" || to === null) return;
    setBusy(true);
    try {
      const added = await bridge.request("library.reference.add", {
        libraryId: to,
        fields: found.fields,
      });
      opened(added.qualifiedRef);
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };
  const byHand = (
    <button className="btn" type="button" onClick={() => setTyping(true)}>
      <Trans>Type it yourself…</Trans>
    </button>
  );
  const cancel = (
    <button className="btn" type="button" onClick={onClose}>
      {found?.status === "known" ? <Trans>Close</Trans> : <Trans>Cancel</Trans>}
    </button>
  );
  const known = found?.known;
  return (
    <LibraryDialog
      id="add-ref"
      icon="plus"
      title={t`Add a reference`}
      onClose={onClose}
      actions={
        <>
          {cancel}
          {found?.status === "found" && to !== null && (
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy}
              onClick={() => void add()}
            >
              <Trans>Add</Trans>
            </button>
          )}
          {found === undefined && to !== null && byHand}
        </>
      }
    >
      <label className="field-label" htmlFor="add-find">
        <Trans>DOI, ISBN, arXiv number, link or title</Trans>
      </label>
      <div className="lb-find">
        <input
          className="input"
          id="add-find"
          autoComplete="off"
          data-autofocus=""
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setFound(undefined);
            setError(undefined);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") void find();
          }}
        />
        <button
          className="btn"
          type="button"
          id="add-go"
          aria-busy={busy}
          disabled={busy || text.trim() === ""}
          onClick={() => void find()}
        >
          {busy && found === undefined ? <Trans>Looking…</Trans> : <Trans>Find</Trans>}
        </button>
      </div>
      {to === null && (
        <p className="lb-warn">
          <Icon name="info" />
          <span>
            <Trans>
              No library here can be added to. <a href={HREF.manage}>Manage libraries…</a>
            </Trans>
          </span>
        </p>
      )}
      {error !== undefined && (
        <div className="notice is-error" role="alert">
          <Icon name="alert" />
          <p>{error}</p>
        </div>
      )}
      {(found?.status === "found" || known !== undefined) && found !== undefined && (
        <div className="lb-found" role="status">
          <Work fields={found.fields} title={known?.title} />
          {known !== undefined ? (
            <p className="lb-warn">
              <Icon name="info" />
              {t`It is already in ${known.libraryName}. Nothing to add.`}
            </p>
          ) : (
            to !== null && (
              <div className="lb-field">
                <label htmlFor="add-to">
                  <Trans>Add to</Trans>
                </label>
                <LibrarySelect id="add-to" libraries={writable} value={to} onChange={setTo} />
              </div>
            )
          )}
        </div>
      )}
      {found?.status === "nothing_found" && (
        <div className="lb-found" role="status">
          <p>
            <Icon name="alert" />{" "}
            <Trans>
              No source knows this. Check it, or{" "}
              <button
                className="btn btn-sm btn-ghost"
                type="button"
                disabled={to === null}
                onClick={() => setTyping(true)}
              >
                type the reference yourself
              </button>
            </Trans>
          </p>
        </div>
      )}
    </LibraryDialog>
  );
}

/** The work a source answered with, in two lines, so the person sees it is the right one. */
function Work({ fields, title }: { fields: Found["fields"]; title: string | undefined }) {
  const { t } = useLingui();
  const [first, ...others] = fields.authors ?? [];
  const line = [
    first === undefined ? undefined : others.length > 0 ? t`${first} et al.` : first,
    fields.year,
    fields.container,
    fields.doi,
  ].filter((part) => part !== undefined && part !== "");
  return (
    <>
      <p className="lb-found-t">
        <b>{fields.title ?? title}</b>
      </p>
      {line.length > 0 && <p className="meta">{line.join(" · ")}</p>}
    </>
  );
}
