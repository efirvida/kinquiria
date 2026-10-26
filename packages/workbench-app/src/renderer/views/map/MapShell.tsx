import { useEffect, useMemo, useState } from "react";
import { messageOf } from "../../bridge/bridge";
import { goReference } from "../../route";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import type { StatusItem } from "../../ui/StatusBar";
import { Unavailable } from "../../ui/Unavailable";
import { ConflictCard } from "../manuscript/ConflictCard";
import { CanvasTools, MapCanvas, type Tool } from "./MapCanvas";
import { NewMapDialog } from "./NewMapDialog";
import { NodesList } from "./NodesList";
import { MapActionsContext } from "./nodes";
import { mapName, SidePanel } from "./SidePanel";
import { useMap } from "./useMap";

/** Canvas and notes share the main area; the list remains an accessible editing alternative. */
export function MapShell({ onStatus }: { onStatus(items: StatusItem[]): void }) {
  const map = useMap();
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState<string>();
  const [tool, setTool] = useState<Tool>("select");
  const [zoom, setZoom] = useState(100);
  const [editing, setEditing] = useState<string>();
  const links = map.nodes.flatMap((node) => node.data.links ?? []);
  const linkCount = links.length;
  const unresolved = links.filter((link) => !link.resolved && !link.unchecked).length;
  const count = map.maps.data?.length ?? 0;
  useEffect(() => {
    onStatus([
      { icon: "network", text: `${count} maps`, title: "Maps in this project" },
      {
        icon: "link",
        text: `${linkCount} links · ${unresolved} unresolved`,
        title: "Links reported by map.read; unchecked links are not counted as unresolved",
      },
      { icon: "map", text: `JSON Canvas · ${zoom}%`, title: "Canvas zoom" },
    ]);
  }, [count, linkCount, unresolved, zoom, onStatus]);
  const { save, dirty } = map;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (dirty) void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save, dirty]);

  const actions = useMemo(
    () => ({ setText: map.setText, openReference: goReference, editing, edit: setEditing }),
    [map.setText, editing],
  );
  const select = (path: string) => {
    if (path === map.path) return;
    if (map.dirty) setLeaving(path);
    else map.select(path);
  };
  const create = async (path: string) => {
    setBusy(true);
    try {
      await map.create(path);
      setCreating(false);
      setCreateError(undefined);
    } catch (error) {
      setCreateError(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  const connect = (from: string, to: string) =>
    map.connect({ source: from, target: to, sourceHandle: null, targetHandle: null });
  const name = map.path === undefined ? undefined : mapName(map.path);
  return (
    <>
      <SidePanel
        maps={map.maps.data}
        active={map.path}
        error={map.maps.error}
        onSelect={select}
        onNew={() => {
          setCreateError(undefined);
          setCreating(true);
        }}
      />
      <main className="main" aria-label="Maps and notes">
        <div className="split map-split">
          {map.path === undefined ? (
            <p className="empty">
              {map.maps.loading ? "Loading…" : "Make a map to start thinking on a canvas."}
            </p>
          ) : (
            <section className="pane" aria-label={`Map: ${name}`}>
              <div className="tabbar">
                <div className="map-tabs" role="tablist" aria-label="Open maps">
                  <button className="tab" role="tab" aria-selected="true" type="button">
                    <Icon name="network" />
                    {name}.canvas
                  </button>
                </div>
                <button
                  className="btn btn-ghost btn-icon btn-sm map-close"
                  type="button"
                  aria-label={`Close ${name}.canvas`}
                  onClick={() => {
                    if (map.dirty) setLeaving("");
                    else map.close();
                  }}
                >
                  <Icon name="x" size="sm" />
                </button>
                {map.dirty && (
                  <span
                    className="mod-dot"
                    title="Unsaved changes"
                    role="img"
                    aria-label="Unsaved changes"
                  />
                )}
                <div className="tabbar-end">
                  <CanvasTools tool={tool} onTool={setTool} />
                  <button
                    className="btn btn-sm btn-primary"
                    type="button"
                    disabled={!map.dirty || map.saving}
                    onClick={() => void map.save()}
                  >
                    <Icon name="check" />
                    Save
                  </button>
                </div>
              </div>
              {map.failure !== undefined && (
                <p className="notice is-error" role="alert">
                  <Icon name="alert" />
                  {map.failure}
                </p>
              )}
              {map.conflict && (
                <ConflictCard
                  busy={map.saving}
                  onReload={() => void map.reload()}
                  onOverwrite={() => void map.save(map.conflict?.revision)}
                />
              )}
              <div className="pane-body map-body">
                <MapActionsContext.Provider value={actions}>
                  <MapCanvas
                    key={map.path}
                    name={map.path}
                    map={map}
                    tool={tool}
                    onTool={setTool}
                    zoom={zoom}
                    onZoom={setZoom}
                  />
                </MapActionsContext.Provider>
                {map.loaded && map.nodes.length === 0 && (
                  <p className="map-empty">This map is empty. Add a text node to start.</p>
                )}
              </div>
            </section>
          )}
          <section className="pane" aria-label="Notes">
            <div className="tabbar" role="tablist" aria-label="Open notes">
              <button className="tab" role="tab" aria-selected="true" type="button">
                Notes
              </button>
            </div>
            <div className="pane-body map-notes">
              <Unavailable title="Notes">
                The notes index, reading, editing and backlinks are not yet available (ADR-0013
                decision 8).
              </Unavailable>
              {map.path !== undefined && (
                <details className="map-list-region">
                  <summary>Edit as list</summary>
                  <section aria-label="Map content">
                    <NodesList
                      nodes={map.nodes}
                      edges={map.edges}
                      onText={map.setText}
                      onDeleteNode={map.removeNode}
                      onDeleteEdge={map.removeEdge}
                      onConnect={connect}
                    />
                  </section>
                </details>
              )}
            </div>
          </section>
        </div>
      </main>
      {creating && (
        <NewMapDialog
          error={createError}
          busy={busy}
          onCreate={(path) => void create(path)}
          onCancel={() => setCreating(false)}
        />
      )}
      {leaving !== undefined && (
        <Modal title="Leave without saving?" alert onCancel={() => setLeaving(undefined)}>
          <p className="dialog-message">
            {name} has changes that are not saved. Leaving this map discards them.
          </p>
          <div className="dialog-actions">
            <button
              className="btn"
              type="button"
              data-autofocus
              onClick={() => setLeaving(undefined)}
            >
              Keep editing
            </button>
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => {
                if (leaving === "") map.close();
                else map.select(leaving);
                setLeaving(undefined);
              }}
            >
              Discard changes
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
