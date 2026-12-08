import { useCallback, useEffect, useMemo, useState } from "react";
import { messageOf } from "../../bridge/bridge";
import { goReference } from "../../route";
import { ConflictCard } from "../../ui/ConflictCard";
import { Icon } from "../../ui/Icon";
import type { ViewStatus } from "../../ui/StatusBar";
import { LeaveDialog } from "./LeaveDialog";
import { CanvasTools, MapCanvas, type Tool } from "./MapCanvas";
import { NewDialog } from "./NewDialog";
import { NotePane } from "./NotePane";
import { MapActionsContext } from "./nodes";
import { type Making, noteName } from "./note-text";
import { mapName, SidePanel } from "./SidePanel";
import { useMap } from "./useMap";
import type { MapSession } from "./useMapSession";
import type { NoteSession } from "./useNotes";

/** Canvas and notes share the main area; the list remains an accessible editing alternative. */
export function MapShell({
  session,
  notes,
  onStatus,
}: {
  /** The open map, kept above this view (`useMapSession`): leaving the view does not drop it. */
  session: MapSession;
  /** The notes and the open one, kept above this view for the same reason (`useNotes`). */
  notes: NoteSession;
  onStatus(status: ViewStatus): void;
}) {
  const map = useMap(session);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState<string>();
  /** What the person asked for while the open note has unsaved text: done when they discard it. */
  const [leavingNote, setLeavingNote] = useState<{ then(): void }>();
  // The guard for switching project and closing the window asks nothing while this view's own question is open.
  const { asking } = session;
  useEffect(() => {
    asking.current = leaving !== undefined;
    return () => {
      asking.current = false;
    };
  }, [asking, leaving]);
  const noteAsking = notes.asking;
  useEffect(() => {
    noteAsking.current = leavingNote !== undefined;
    return () => {
      noteAsking.current = false;
    };
  }, [noteAsking, leavingNote]);
  const [tool, setTool] = useState<Tool>("select");
  const [zoom, setZoom] = useState(100);
  const [editing, setEditing] = useState<string>();
  const links = map.nodes.flatMap((node) => node.data.links ?? []);
  const linkCount = links.length;
  const unresolved = links.filter((link) => !link.resolved && !link.unchecked).length;
  const count = map.maps.data?.length ?? 0;
  const noteCount = notes.notes.length;
  useEffect(() => {
    onStatus({
      items: [
        {
          icon: "network",
          text: `${count} maps · ${noteCount} notes`,
          title: "Maps and notes in this project",
        },
        {
          icon: "link",
          text: `${linkCount} links · ${unresolved} unresolved`,
          title: "Links reported by map.read; unchecked links are not counted as unresolved",
        },
      ],
      end: [
        { text: `JSON Canvas · ${zoom}%`, title: "Canvas zoom" },
        { text: "Markdown", title: "The notes are Markdown" },
      ],
    });
  }, [count, noteCount, linkCount, unresolved, zoom, onStatus]);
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

  const { open: openNoteNow, close: closeNoteNow, path: openedNote } = notes;
  /** Does `then`, after asking when the open note holds text that is not saved. */
  const afterNote = useCallback(
    (then: () => void) => {
      if (notes.dirty) setLeavingNote({ then });
      else then();
    },
    [notes.dirty],
  );
  const openNote = useCallback(
    (path: string) => {
      if (path === openedNote) return;
      afterNote(() => openNoteNow(path));
    },
    [afterNote, openNoteNow, openedNote],
  );
  const actions = useMemo(
    () => ({
      setText: map.setText,
      openReference: goReference,
      openNote,
      editing,
      edit: setEditing,
    }),
    [map.setText, openNote, editing],
  );
  const select = (path: string) => {
    if (path === map.path) return;
    if (map.dirty) setLeaving(path);
    else map.select(path);
  };
  const create = async (kind: Making, typed: string) => {
    setBusy(true);
    try {
      if (kind === "map") await map.create(`${typed}.canvas`);
      else {
        const path = await notes.create(typed);
        afterNote(() => openNoteNow(path, "editing"));
      }
      setCreating(false);
      setCreateError(undefined);
    } catch (error) {
      setCreateError(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  const name = map.path === undefined ? undefined : mapName(map.path);
  return (
    <>
      <SidePanel
        maps={map.maps.data}
        notes={notes.notes}
        active={map.path}
        activeNote={notes.path}
        error={map.maps.error}
        notesError={notes.listFailure}
        onSelect={select}
        onSelectNote={openNote}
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
            <section className="pane" aria-label={`Map: ${name}.canvas`}>
              <div className="tabbar">
                <div className="tablist-flat" role="tablist" aria-label="Open maps">
                  <button className="tab" role="tab" aria-selected="true" type="button">
                    <Icon name="network" />
                    {name}.canvas{" "}
                    {map.dirty && (
                      <span
                        className="mod-dot"
                        title="Unsaved changes"
                        role="img"
                        aria-label="Unsaved changes"
                      />
                    )}
                    {/* biome-ignore lint/a11y/useKeyWithClickEvents: the mockup's close mark is not a control of its own; it closes the tab with the pointer */}
                    <span
                      className="tab-close"
                      role="img"
                      aria-label={`Close ${name}.canvas`}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (map.dirty) setLeaving("");
                        else map.close();
                      }}
                    >
                      <Icon name="x" size="sm" />
                    </span>
                  </button>
                </div>
                <div className="tabbar-end">
                  <CanvasTools tool={tool} onTool={setTool} />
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
          <NotePane
            session={notes}
            onOpenNote={openNote}
            onOpenMap={select}
            onMakeNote={(title) =>
              void notes.create(title).then(
                (path) => afterNote(() => openNoteNow(path, "editing")),
                (error) => notes.fail(messageOf(error)),
              )
            }
            onClose={() => afterNote(closeNoteNow)}
          />
        </div>
      </main>
      {creating && (
        <NewDialog
          error={createError}
          busy={busy}
          onCreate={(kind, typed) => void create(kind, typed)}
          onCancel={() => setCreating(false)}
        />
      )}
      {leaving !== undefined && (
        <LeaveDialog
          what={name ?? ""}
          consequence="Leaving this map discards them."
          onKeep={() => setLeaving(undefined)}
          onDiscard={() => {
            if (leaving === "") map.close();
            else map.select(leaving);
            setLeaving(undefined);
          }}
        />
      )}
      {leavingNote !== undefined && notes.path !== undefined && (
        <LeaveDialog
          what={`${noteName(notes.path)}.md`}
          consequence="Leaving this note discards them."
          onKeep={() => setLeavingNote(undefined)}
          onDiscard={() => {
            const { then } = leavingNote;
            setLeavingNote(undefined);
            then();
          }}
        />
      )}
    </>
  );
}
