import { useEffect, useMemo, useState } from "react";
import { messageOf } from "../../bridge/bridge";
import { goReference } from "../../route";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { ConflictCard } from "../manuscript/ConflictCard";
import { MapCanvas } from "./MapCanvas";
import { NewMapDialog } from "./NewMapDialog";
import { NodesList } from "./NodesList";
import { MapActionsContext } from "./nodes";
import { mapName, SidePanel } from "./SidePanel";
import { useMap } from "./useMap";

/** The Maps and notes activity: the maps of the project, the canvas of the open one, and its content as a list. */
export function MapShell() {
  const map = useMap();
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState<string>();
  const { save, dirty } = map;

  // Ctrl+S (⌘S) saves, wherever the focus is in this view.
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
    () => ({ setText: map.setText, openReference: goReference }),
    [map.setText],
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
      <main className="main" aria-label="Map">
        {map.path === undefined ? (
          <p className="empty">
            {map.maps.loading ? "Loading…" : "Make a map to start thinking on a canvas."}
          </p>
        ) : (
          <section className="pane" aria-label={`Map: ${name}`}>
            <div className="pane-head">
              <span className="path">{map.path}</span>
              {map.dirty && (
                <span
                  className="mod-dot"
                  title="Unsaved changes"
                  role="img"
                  aria-label="Unsaved changes"
                />
              )}
              <span className="grow" />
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
                <MapCanvas name={map.path} map={map} />
              </MapActionsContext.Provider>
              {map.loaded && map.nodes.length === 0 && (
                <p className="map-empty">This map is empty. Add a text node to start.</p>
              )}
            </div>
          </section>
        )}
      </main>
      <aside className="dock" aria-label="Dock">
        {map.path !== undefined && (
          // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
          <section className="dock-scroll" aria-label="Map content" tabIndex={0}>
            <NodesList
              nodes={map.nodes}
              edges={map.edges}
              onText={map.setText}
              onDeleteNode={map.removeNode}
              onDeleteEdge={map.removeEdge}
              onConnect={connect}
            />
          </section>
        )}
      </aside>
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
            {name} has changes that are not saved. Opening another map discards them.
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
                map.select(leaving);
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
