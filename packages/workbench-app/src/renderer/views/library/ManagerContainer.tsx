import { useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { LibraryManager } from "./LibraryManager";
import { AddFolderDialog, NewLibraryDialog, RenameDialog } from "./ManagerDialogs";
import { type PathRow, ResolutionPathEditor } from "./ResolutionPathEditor";
import { isReadOnly, type Libraries, type Location, nameOf, type Share } from "./types";

type Dialog = { kind: "rename"; location: Location } | { kind: "new" } | { kind: "add" };

const toRow = (location: Location): PathRow => ({
  id: location.id,
  name: nameOf(location),
  detail:
    location.status === "ok"
      ? `${location.sourceCount ?? 0} sources · ${isReadOnly(location) ? "read only" : "read and write"}`
      : "folder missing or not readable",
  readOnly: isReadOnly(location),
  share: location.policy?.share ?? "never",
});

/** Registered libraries and this project's resolution path, over the `library.*` methods. */
export function ManagerContainer({ libraries, reload }: { libraries: Libraries; reload(): void }) {
  const bridge = useBridge();
  const references = useRequest("library.sources", { limit: 4 });
  useEvent("library.changed", references.reload);
  const [draft, setDraft] = useState<PathRow[] | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [dialogError, setDialogError] = useState<string>();
  const [notice, setNotice] = useState<{ text: string; error: boolean }>();
  const [saving, setSaving] = useState(false);

  const rows = draft ?? libraries.path.map(toRow);
  const inPath = new Set(rows.map((row) => row.id));
  const candidates = libraries.registered.filter((location) => !inPath.has(location.id));

  const edit = (change: (rows: PathRow[]) => PathRow[]) => {
    setNotice(undefined);
    setDraft(change([...rows]));
  };

  const run = async (action: () => Promise<unknown>, done: string, ownError = false) => {
    try {
      await action();
      setDialog(null);
      setDialogError(undefined);
      setNotice({ text: done, error: false });
      reload();
    } catch (error) {
      if (ownError) throw error;
      if (dialog === null) setNotice({ text: messageOf(error), error: true });
      else setDialogError(messageOf(error));
    }
  };

  const save = async () => {
    setSaving(true);
    const policies = Object.fromEntries(
      rows
        .filter((row) => row.readOnly || row.share !== "never")
        .map((row) => [row.id, { read_only: row.readOnly, share: row.share }]),
    );
    try {
      await bridge.request("library.path.save", {
        resolution: rows.map((row) => row.id),
        policies,
      });
      setDraft(null);
      setNotice({ text: "Path saved", error: false });
      reload();
    } catch (error) {
      setNotice({ text: messageOf(error), error: true });
    } finally {
      setSaving(false);
    }
  };

  const close = () => {
    setDialog(null);
    setDialogError(undefined);
  };

  return (
    <>
      {notice !== undefined && (
        <p
          className={`notice${notice.error ? " is-error" : ""}`}
          role={notice.error ? "alert" : undefined}
          aria-live={notice.error ? undefined : "polite"}
        >
          <Icon name={notice.error ? "alert" : "check-circle"} />
          {notice.text}
        </p>
      )}
      <LibraryManager
        references={references.data?.rows ?? []}
        referenceTotal={references.data?.total ?? 0}
        referencesError={references.error}
        registered={libraries.registered}
        path={libraries.path}
        onNew={() => setDialog({ kind: "new" })}
        onAddFolder={() => setDialog({ kind: "add" })}
        onRename={(location) => setDialog({ kind: "rename", location })}
        onRemove={(location) =>
          run(
            () => bridge.request("library.unregister", { id: location.id }),
            `${nameOf(location)} is no longer in the list. No file was deleted.`,
          )
        }
      />
      <ResolutionPathEditor
        rows={rows}
        candidates={candidates}
        dirty={draft !== null}
        saving={saving}
        onMove={(index, by) =>
          edit((list) => {
            const [moved] = list.splice(index, 1);
            if (moved) list.splice(index + by, 0, moved);
            return list;
          })
        }
        onReadOnly={(id, readOnly) =>
          edit((list) => list.map((row) => (row.id === id ? { ...row, readOnly } : row)))
        }
        onShare={(id, share: Share) =>
          edit((list) => list.map((row) => (row.id === id ? { ...row, share } : row)))
        }
        onAdd={(id) => {
          const location = libraries.registered.find((entry) => entry.id === id);
          if (location) edit((list) => [...list, toRow(location)]);
        }}
        onRemove={(id) => edit((list) => list.filter((row) => row.id !== id))}
        onSave={save}
      />
      {dialog?.kind === "rename" && (
        <RenameDialog
          location={dialog.location}
          error={dialogError}
          onCancel={close}
          onConfirm={(name) =>
            run(
              () =>
                bridge.request("library.rename", {
                  id: dialog.location.id,
                  name,
                  confirmed: true,
                }),
              `Renamed to ${name}`,
            )
          }
        />
      )}
      {dialog?.kind === "new" && (
        <NewLibraryDialog
          error={dialogError}
          onCancel={close}
          onCreate={(values) =>
            run(async () => {
              // Creating a library makes it exist on disk; listing it is what lets a project read it.
              // Only the name is asked; the server makes the id and keeps the folder in the shared home.
              const created = await bridge.request("library.create", { name: values.name });
              await bridge.request("library.register", { root: created.root });
              const read = values.read;
              if (read) {
                // Joins the end of the saved path; the draft the person may be editing is left alone.
                const saved = libraries.path.map(toRow);
                await bridge.request("library.path.save", {
                  resolution: [...saved.map((row) => row.id), created.id],
                  policies: Object.fromEntries(
                    saved
                      .filter((row) => row.readOnly || row.share !== "never")
                      .map((row) => [row.id, { read_only: row.readOnly, share: row.share }]),
                  ),
                });
              }
              return created;
            }, `Created ${values.name}`)
          }
        />
      )}
      {dialog?.kind === "add" && (
        <AddFolderDialog
          onCancel={close}
          onAdd={(root) =>
            run(
              () => bridge.request("library.register", { root }),
              "Library added to the list",
              true,
            )
          }
        />
      )}
    </>
  );
}
