import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";

type MapFile = Methods["map.list"]["result"]["maps"][number];
export const mapName = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1).replace(/\.canvas$/, "");

export function SidePanel({
  maps,
  active,
  error,
  onSelect,
  onNew,
}: {
  maps: readonly MapFile[] | undefined;
  active: string | undefined;
  error: string | undefined;
  onSelect(path: string): void;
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
            Notes
            <span className="count" {...unavailable("Notes index (ADR-0013 decision 8)")}>
              Unavailable
            </span>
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
