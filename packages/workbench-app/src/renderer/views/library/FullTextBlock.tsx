import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { unavailableBecause } from "../../ui/Unavailable";
import { readerHref } from "../reader/target";
import { FullTextAction } from "./FullTextAction";
import type { SourceDetail } from "./types";

type Native = {
  request(method: "dialog.chooseDocument", params: object): Promise<string | null>;
  request(method: "shell.openExternal", params: { url: string }): Promise<boolean>;
};

const size = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** `sha256 3f9a1c4e…7d21`: the algorithm, the first eight digits and the last four. */
const hashLabel = (hash: string) => {
  const [algorithm, digest] = hash.includes(":") ? hash.split(":", 2) : ["sha256", hash];
  return `${algorithm} ${digest?.slice(0, 8)}…${digest?.slice(-4)}`;
};

/**
 * The reference's Full text block (docs/design/mockups/library.html): one chip per attached file,
 * the newest file's hash and size, and what the person can do. Where a file came from is not shown:
 * it is in the provenance below.
 */
export function FullTextBlock({
  detail,
  actions = true,
}: {
  detail: SourceDetail;
  /** library-manager.html and folder-import.html draw the block without its buttons. */
  actions?: boolean;
}) {
  const bridge = useBridge();
  const native = bridge as unknown as Native;
  const canNative = window.workbench !== undefined;
  const [error, setError] = useState<string>();
  const files = detail.files;
  const newest = files[0];
  const doi = detail.metadata.identifiers.find((id) => id.scheme === "doi")?.value;
  const pdfs = files.filter((file) => file.kind === "PDF");
  const hasPdf = pdfs.length > 0;

  const attach = async () => {
    if (!canNative) return;
    setError(undefined);
    const path = await native.request("dialog.chooseDocument", {});
    if (path === null) return;
    try {
      const result = await bridge.request("library.attachFile", {
        libraryId: detail.libraryId,
        sourceId: detail.sourceId,
        path,
      });
      if (!result.accepted) setError(result.problems.join("; ") || "The file was not attached.");
    } catch (failure) {
      setError(messageOf(failure));
    }
  };
  // Drawn as the mockup draws it, honestly unavailable outside the desktop app (ui/Unavailable.tsx).
  const nativeOnly = (what: string) =>
    canNative
      ? {}
      : { "aria-disabled": true, title: unavailableBecause(`${what} needs the desktop app`) };

  const openDoi = (
    <button
      className="btn btn-ghost btn-sm"
      type="button"
      {...(doi === undefined
        ? { "aria-disabled": true, title: unavailableBecause("this reference has no DOI") }
        : nativeOnly("Opening a browser"))}
      onClick={() => {
        if (doi !== undefined && canNative)
          void native.request("shell.openExternal", { url: `https://doi.org/${doi}` });
      }}
    >
      <Icon name="external" />
      Open DOI in browser
    </button>
  );
  const fileButton = (label: string) => (
    <button
      className="btn btn-ghost btn-sm"
      type="button"
      {...nativeOnly("Choosing a file")}
      onClick={() => void attach()}
    >
      <Icon name="upload" />
      {label}
    </button>
  );

  return (
    <section className="ref-sec" aria-labelledby="ft-label">
      <div className="ref-block">
        <div className="ref-block-head">
          <h3 className="name" id="ft-label">
            Full text
          </h3>
          <span className="ft-chips">
            {files.length === 0 ? (
              <span className="chip">No PDF attached</span>
            ) : (
              [...new Set(files.map((file) => file.kind))].map((kind) => (
                <span className="chip" key={kind}>
                  <Icon name="paperclip" />
                  {kind} attached
                </span>
              ))
            )}
          </span>
        </div>
        {newest !== undefined && (
          <div className="ref-block-meta">
            <span className="hash" title={newest.byteHash}>
              {hashLabel(newest.byteHash)}
            </span>
            <span>
              {size(newest.bytes)}
              {detail.fullText?.pages !== undefined && ` · ${detail.fullText.pages} pages`}
            </span>
          </div>
        )}
        {!actions ? null : files.length === 0 ? (
          <FullTextAction
            libraryId={detail.libraryId}
            sourceId={detail.sourceId}
            more={
              <>
                {openDoi}
                {fileButton("Attach a file…")}
              </>
            }
          />
        ) : (
          <div className="ref-block-actions">
            {/* A link, as in library.html: the reader, on the newest PDF (named by its hash when there are several). */}
            <a
              className="btn btn-primary"
              role="link"
              {...(hasPdf
                ? {
                    href: readerHref({
                      ref: detail.qualifiedRef,
                      ...(pdfs.length > 1 && pdfs[0] !== undefined
                        ? { byteHash: pdfs[0].byteHash }
                        : {}),
                    }),
                  }
                : { "aria-disabled": true, title: unavailableBecause("no PDF is attached") })}
            >
              <Icon name="book-open" />
              Open PDF
            </a>
            <span className="meta">Opens in the reader, in this window</span>
            <span className="row-break" />
            {openDoi}
            {fileButton("Replace file…")}
          </div>
        )}
        {error !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
