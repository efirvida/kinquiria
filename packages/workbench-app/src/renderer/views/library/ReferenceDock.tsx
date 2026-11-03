import { useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { copyText } from "../../ui/clipboard";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { READ_ONLY_REASON } from "./library-edit";
import { useRemoveReference } from "./RemoveMenu";
import { ReferenceDetail } from "./ReferenceDetail";
import { AcceptedReferenceEditor, type EditorLayout } from "./ReferenceEditor";
import { isReadOnly, nameOf } from "./types";

/** The opened reference, read from `library.source`, with its copy notice; the dock and the keywords' modal both show it. */
export function ReferenceBody({ qualifiedRef }: { qualifiedRef: string | undefined }) {
  const detail = useRequest("library.source", qualifiedRef === undefined ? null : { qualifiedRef });
  useEvent("library.changed", detail.reload);
  const [copyFailed, setCopyFailed] = useState(false);
  const gone = detail.error !== undefined && /^unknown source:/i.test(detail.error);

  return (
    <>
      {/* An excluded or deleted reference is no longer known to the library: say so, and leave the notice with Undo in the foot. */}
      {gone ? (
        <p className="meta">
          This reference is no longer in the library.
        </p>
      ) : (
        <ReferenceDetail
          detail={qualifiedRef === undefined ? undefined : detail.data}
          error={detail.error}
          onCopy={(text) => copyText(text).then((done) => setCopyFailed(!done))}
        />
      )}
      {copyFailed && (
        <p className="notice is-error" role="alert">
          The reference could not be copied.
        </p>
      )}
    </>
  );
}

/**
 * The Edit metadata button of the reference panel and of the reference modal (library.html `#ref-edit`): it opens the editor
 * of the opened reference. A read-only library draws it disabled, with the reason in words under the buttons (`readOnly`).
 */
export function useEditMetadata(qualifiedRef: string | undefined, layout: EditorLayout = "dialog") {
  const libraries = useRequest("library.libraries", {});
  const [editing, setEditing] = useState(false);
  const libraryId =
    qualifiedRef === undefined ? undefined : qualifiedRef.slice(0, qualifiedRef.indexOf(":"));
  const location = libraries.data?.path.find((entry) => entry.id === libraryId);
  const readOnly = location !== undefined && isReadOnly(location);
  return {
    readOnly,
    libraryName: location === undefined ? undefined : nameOf(location),
    editing,
    button: (id: string, noteId: string) => (
      <button
        className="btn btn-sm"
        type="button"
        id={id}
        {...(layout === "dialog" ? { "aria-haspopup": "dialog" } : {})}
        {...(readOnly
          ? {
              disabled: true,
              "aria-disabled": true,
              "aria-describedby": noteId,
              title: READ_ONLY_REASON,
            }
          : qualifiedRef === undefined
            ? { disabled: true, "aria-disabled": true, title: "Select a reference to edit it" }
            : {})}
        onClick={() => setEditing(true)}
      >
        <Icon name="pencil" />
        Edit metadata
      </button>
    ),
    note: (noteId: string) =>
      readOnly && (
        <p className="meta edit-note" id={noteId}>
          {READ_ONLY_REASON}
        </p>
      ),
    editor: editing && qualifiedRef !== undefined && (
      <AcceptedReferenceEditor
        qualifiedRef={qualifiedRef}
        layout={layout}
        onSaved={() => setEditing(false)}
        onCancel={() => setEditing(false)}
      />
    ),
  };
}

/** The Remove… button of the dock and of the modal: it names the reference and its library in the confirmation. */
export function useRemoveReferenceOf(
  qualifiedRef: string | undefined,
  edit: Pick<ReturnType<typeof useEditMetadata>, "readOnly" | "libraryName">,
  menuId: string,
  noteId: string,
) {
  const detail = useRequest("library.source", qualifiedRef === undefined ? null : { qualifiedRef });
  return useRemoveReference({
    qualifiedRef,
    title: detail.data?.metadata.title,
    libraryName: edit.libraryName,
    readOnly: edit.readOnly,
    menuId,
    noteId,
  });
}

/** The dock's Reference tab: the opened reference, and the agent action pinned under it (library.html `.dock-foot`). */
export function ReferenceDock({ qualifiedRef }: { qualifiedRef: string | undefined }) {
  const edit = useEditMetadata(qualifiedRef);
  const remove = useRemoveReferenceOf(qualifiedRef, edit, "ref-remove", "edit-readonly-note");
  return (
    <>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
      <div className="dock-scroll ref-scroll" tabIndex={0}>
        <ReferenceBody qualifiedRef={qualifiedRef} />
      </div>
      <div className="dock-foot">
        {remove.notice}
        {edit.button("ref-edit", "edit-readonly-note")}
        {remove.menu}
        <button
          className="btn btn-ghost btn-ask"
          type="button"
          {...unavailable("Reference-context agent sessions have no server method")}
        >
          <Icon name="sparkle" />
          Ask the agent about this
        </button>
        {edit.note("edit-readonly-note")}
      </div>
      {edit.editor}
      {remove.dialog}
    </>
  );
}
