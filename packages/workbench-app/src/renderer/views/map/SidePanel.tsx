import type { Methods } from "@gentle-science/workbench-server/protocol";
import { Icon } from "../../ui/Icon";

type MapFile = Methods["map.list"]["result"][number];

export const mapName = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1).replace(/\.canvas$/, "");

/** The maps of the project, and the way to make one. */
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
    <aside className="sidepanel" aria-label="Maps side panel">
      <div className="panel-head">
        <h2 className="panel-title">Maps and notes</h2>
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
          {maps !== undefined && maps.length === 0 && (
            <p className="empty">This project has no maps yet.</p>
          )}
          <ul className="tree" aria-label="Maps">
            {(maps ?? []).map((map) => (
              <li key={map.path}>
                <button
                  className="tree-row"
                  type="button"
                  aria-current={map.path === active ? "true" : undefined}
                  title={map.problem ?? map.path}
                  onClick={() => onSelect(map.path)}
                >
                  <Icon name="network" />
                  <span className="label">{mapName(map.path)}</span>
                  <span className="trail">
                    <span className="badge-count">
                      {map.problem === undefined ? `${map.nodes} nodes` : "unreadable"}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <button className="btn btn-sm map-new" type="button" onClick={onNew}>
            <Icon name="plus" />
            New map…
          </button>
        </div>
      </div>
    </aside>
  );
}
