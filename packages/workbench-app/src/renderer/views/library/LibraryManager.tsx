import { Icon } from "../../ui/Icon";
import { StatusLabel } from "../../ui/StatusLabel";
import { unavailable } from "../../ui/Unavailable";
import { SEARCHABLE } from "./LibraryTable";
import { isReadOnly, type Location, nameOf, type SourceRow } from "./types";

const STATE = {
  ok: { tone: "on", icon: "check-circle", words: "Ready" },
  missing: { tone: "warn", icon: "link-off", words: "Missing" },
  id_mismatch: { tone: "warn", icon: "alert", words: "Id mismatch" },
  unnamed: { tone: "off", icon: "info", words: "Unnamed" },
} as const;

export function LibraryManager({
  registered,
  path,
  references,
  referenceTotal,
  referencesError,
  onNew,
  onAddFolder,
  onRename,
  onRemove,
}: {
  registered: readonly Location[];
  path: readonly Location[];
  references: readonly SourceRow[];
  referenceTotal: number;
  referencesError: string | undefined;
  onNew(): void;
  onAddFolder(): void;
  onRename(location: Location): void;
  onRemove(location: Location): void;
}) {
  return (
    <>
      <section className="mgr-sec" aria-labelledby="reg-title">
        <div className="mgr-head">
          <h1 id="reg-title">Registered libraries</h1>
          <button className="btn btn-primary btn-sm" type="button" onClick={onNew}>
            <Icon name="plus" />
            New library…
          </button>
          <button className="btn btn-sm" type="button" onClick={onAddFolder}>
            <Icon name="folder-open" />
            Add an existing folder…
          </button>
        </div>
        <div className="tbl">
          <table className="table" aria-label="Registered libraries">
            <colgroup>
              <col className="col-name" />
              <col className="col-name" />
              <col />
              <col className="col-count" />
              <col className="col-state" />
              <col className="col-position" />
              <col className="col-actions" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Id</th>
                <th scope="col">Location on disk</th>
                <th scope="col" className="r">
                  Sources
                </th>
                <th scope="col">State</th>
                <th scope="col">In this path</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {registered.map((location) => {
                const state = STATE[location.status];
                const at = path.findIndex((entry) => entry.id === location.id);
                return (
                  <tr key={location.id}>
                    <td className="cell-title">{nameOf(location)}</td>
                    <td className="cell-mono">{location.id}</td>
                    <td className="cell-mono" title={location.root}>
                      {location.root ?? "—"}
                    </td>
                    <td className="r">{location.sourceCount ?? "—"}</td>
                    <td>
                      <StatusLabel tone={state.tone} icon={state.icon}>
                        {state.words}
                      </StatusLabel>
                    </td>
                    <td>
                      {at < 0 ? (
                        <span className="muted">not in this path</span>
                      ) : (
                        <span className="pos-cell">
                          {at + 1}
                          {at === 0 ? " · first" : ""}
                          {isReadOnly(path[at] as Location) && (
                            <>
                              {" · "}
                              <Icon name="lock" />
                              read-only
                            </>
                          )}
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="cell-actions">
                        <button
                          className="btn btn-ghost btn-icon btn-sm"
                          type="button"
                          aria-label={`Rename ${nameOf(location)}…`}
                          title="Rename…"
                          onClick={() => onRename(location)}
                        >
                          <Icon name="pencil" />
                        </button>
                        <button
                          className="btn btn-ghost btn-icon btn-sm"
                          type="button"
                          aria-label={`Show ${nameOf(location)} in the file manager`}
                          {...unavailable(
                            "Showing a library in the file manager has no desktop or server method",
                          )}
                        >
                          <Icon name="folder-open" />
                        </button>
                        <button
                          className="btn btn-ghost btn-icon btn-sm"
                          type="button"
                          aria-label={`Remove ${nameOf(location)} from the list`}
                          title="Remove from the list"
                          onClick={() => onRemove(location)}
                        >
                          <Icon name="x" />
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mgr-note">
          <Icon name="info" />
          <span>
            <b>Rename…</b> asks you to confirm, because it changes existing metadata.{" "}
            <b>Remove from the list</b> deletes no file. This table shows this project only: the
            registry does not record which other projects use a library.
          </span>
        </p>
      </section>
      <section className="mgr-sec" aria-labelledby="refs-title">
        <div className="mgr-head">
          <h2 id="refs-title">References in all libraries in the path</h2>
          <span className="grow" />
          <span className="meta tnum">
            {references.length} of {referenceTotal.toLocaleString()} shown
          </span>
        </div>
        {referencesError !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {referencesError}
          </p>
        )}
        <div className="tbl">
          <table className="table" aria-label="References from all libraries in the path">
            <colgroup>
              <col />
              <col style={{ width: 128 }} />
              <col style={{ width: 56 }} />
              <col style={{ width: 112 }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Title</th>
                <th scope="col">Library</th>
                <th scope="col" className="r">
                  Year
                </th>
                <th scope="col">Searchable</th>
              </tr>
            </thead>
            <tbody>
              {references.map((row) => {
                const searchable = SEARCHABLE[row.searchable];
                return (
                  <tr key={row.qualifiedRef}>
                    <td className="cell-title" title={row.title}>
                      {row.title}
                    </td>
                    <td>
                      <span
                        className="chip lib-chip"
                        title={`${row.libraryName} · id ${row.libraryId}`}
                      >
                        <Icon name="library" />
                        {row.libraryName}
                      </span>
                    </td>
                    <td className="r">{row.year ?? "—"}</td>
                    <td>
                      <StatusLabel tone={searchable.tone} icon={searchable.icon}>
                        {searchable.words}
                      </StatusLabel>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mgr-note">
          <Icon name="info" />
          <span>
            The Library column says which library a source comes from; its id is in the tooltip. The
            same DOI in two libraries is two rows.
          </span>
        </p>
      </section>
    </>
  );
}
