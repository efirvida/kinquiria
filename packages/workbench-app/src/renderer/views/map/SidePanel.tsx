import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Icon, type IconName } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import type { NoteEntry } from "./useNotes";

type MapFile = Methods["map.list"]["result"]["maps"][number];
export const mapName = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1).replace(/\.canvas$/, "");

/** Where a note lives: the icon of its row and what the row says about it (map.html's `Where a note lives` legend). */
const ORIGIN: Record<NoteEntry["origin"], { icon: IconName; label: string }> = {
  free: { icon: "file-text", label: "Free note" },
  source: { icon: "book-open", label: "On a source" },
  cell: { icon: "notebook", label: "On a notebook cell" },
};

export function SidePanel({
  maps,
  notes,
  active,
  activeNote,
  error,
  notesError,
  onSelect,
  onSelectNote,
  onNew,
}: {
  maps: readonly MapFile[] | undefined;
  notes: readonly NoteEntry[];
  active: string | undefined;
  activeNote: string | undefined;
  error: string | undefined;
  notesError: string | undefined;
  onSelect(path: string): void;
  onSelectNote(path: string): void;
  onNew(): void;
}) {
  return (
    <aside className="sidepanel" aria-label="Maps and notes side panel">
      <div className="panel-head">
        <h2 className="panel-title">Maps and notes</h2>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="New map or note"
          title="New map or note"
          onClick={onNew}
        >
          <Icon name="plus" />
        </button>
      </div>
      <div className="panel-body">
        <div className="tree" role="tree" aria-label="All project notes">
          <div role="none">
            <button
              className="tree-row"
              type="button"
              role="treeitem"
              aria-level={1}
              aria-selected={false}
              {...unavailable("All notes (a list of every note with its links)")}
            >
              <Icon name="file-text" />
              <span className="label">All notes</span>
              <span className="trail">
                <span className="badge-count">{notes.length}</span>
              </span>
            </button>
          </div>
        </div>
        <div className="panel-section">
          <div className="section-label">
            Maps<span className="count">{maps?.length ?? 0}</span>
          </div>
          {error !== undefined && (
            <p className="notice is-error" role="alert">
              <Icon name="alert" />
              {error}
            </p>
          )}
          {maps?.length === 0 && <p className="empty">This project has no maps yet.</p>}
          <div className="tree" role="tree" aria-label="Maps">
            {(maps ?? []).map((map) => (
              <div key={map.path} role="none">
                <button
                  className="tree-row"
                  type="button"
                  role="treeitem"
                  aria-level={1}
                  aria-selected={map.path === active}
                  title={map.problem ?? map.path}
                  onClick={() => onSelect(map.path)}
                >
                  <Icon name="network" />
                  <span className="label">{mapName(map.path)}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
        <div className="panel-section">
          <div className="section-label">
            Notes<span className="count">{notes.length}</span>
          </div>
          {notesError !== undefined && (
            <p className="notice is-error" role="alert">
              <Icon name="alert" />
              {notesError}
            </p>
          )}
          <div className="tree" role="tree" aria-label="Notes">
            {notes.map((note) => {
              const origin = ORIGIN[note.origin];
              return (
                <div key={note.path} role="none">
                  <button
                    className="tree-row"
                    type="button"
                    role="treeitem"
                    aria-level={1}
                    aria-selected={note.path === activeNote}
                    title={origin.label}
                    onClick={() => onSelectNote(note.path)}
                  >
                    <Icon name={origin.icon} label={origin.label} className="origin" />
                    <span className="label">{note.name}</span>
                    {note.uses > 0 && (
                      <span className="trail" title={`Used in ${note.uses} places`}>
                        <Icon name="link" size="sm" />
                        <span className="badge-count">{note.uses}</span>
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="tree-legend" role="note" aria-label="Where a note lives">
        <span title="Free note">
          <Icon name="file-text" size="sm" />
          Free
        </span>
        <span title="Note on a source or PDF passage">
          <Icon name="book-open" size="sm" />
          Source
        </span>
        <span title="Note on a claim">
          <Icon name="target" size="sm" />
          Claim
        </span>
        <span title="Note on a notebook cell">
          <Icon name="notebook" size="sm" />
          Cell
        </span>
      </div>
    </aside>
  );
}
