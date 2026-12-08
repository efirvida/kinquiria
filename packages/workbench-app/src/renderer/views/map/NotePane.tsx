import { lazy, Suspense, useState } from "react";
import { flushSync } from "react-dom";
import { languageOf } from "../../languages";
import { HREF } from "../../route";
import { ConflictCard } from "../../ui/ConflictCard";
import { Icon } from "../../ui/Icon";
import { MarkdownText } from "../../ui/Markdown";
import { relativeTime } from "../../ui/relativeTime";
import { unavailable } from "../../ui/Unavailable";
import { bodyOf, noteName } from "./note-text";
import type { NoteSession } from "./useNotes";

// The one text editor of the app, fetched when a note is first edited (it is a chunk of its own).
const TextEditor = lazy(() =>
  import("../../ui/TextEditor").then((m) => ({ default: m.TextEditor })),
);
const MARKDOWN = languageOf("note.md");

const CLAIM = /^C-\d+$/i;

/** The claim a note cites. The ledger has no method yet, so the chip is drawn and says so. */
function ClaimChip({ id }: { id: string }) {
  return (
    <button
      className="claim-chip"
      type="button"
      aria-label={`Claim ${id}: not yet available`}
      {...unavailable(`Claim ${id} from the ledger`)}
    >
      {id}
      <span className="dots" aria-hidden="true">
        <span className="dot s-notrun" />
      </span>
    </button>
  );
}

/** The right-hand pane of Maps and notes: the note that is open, read or edited (docs/design/mockups/map.html, map-notes.html). */
export function NotePane({
  session,
  onOpenNote,
  onOpenMap,
  onMakeNote,
  onClose,
}: {
  session: NoteSession;
  /** Open another note (the view asks first when this one holds unsaved text). */
  onOpenNote(path: string): void;
  onOpenMap(path: string): void;
  /** The note a `[[link]]` names does not exist: make it. */
  onMakeNote(title: string): void;
  /** Close the open note (the view asks first when it holds unsaved text). */
  onClose(): void;
}) {
  const { disk, mode, text } = session;
  const open = session.path === undefined ? undefined : noteName(session.path);
  const [backlinks, setBacklinks] = useState(true);
  const editing = mode === "editing";
  return (
    <section className="pane" aria-label={open === undefined ? "Notes" : `Note: ${open}.md`}>
      <div className="tabbar">
        <div className="tablist-flat" role="tablist" aria-label="Open notes">
          {open !== undefined && (
            <button className="tab" role="tab" aria-selected="true" type="button">
              <Icon name="file-text" />
              {open}.md{" "}
              {session.dirty && (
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
                aria-label={`Close ${open}.md`}
                onClick={(event) => {
                  event.stopPropagation();
                  onClose();
                }}
              >
                <Icon name="x" size="sm" />
              </span>
            </button>
          )}
        </div>
        <div className="tabbar-end">
          <fieldset className="seg" aria-label="Note mode">
            <button
              type="button"
              aria-pressed={!editing}
              {...(open === undefined ? unavailable("Reading: no note is open") : {})}
              onClick={() => open !== undefined && session.setMode("reading")}
            >
              Reading
            </button>
            <button
              type="button"
              aria-pressed={editing}
              {...(open === undefined ? unavailable("Editing: no note is open") : {})}
              onClick={() => open !== undefined && session.setMode("editing")}
            >
              Editing
            </button>
          </fieldset>
        </div>
      </div>
      {session.failure !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {session.failure}
        </p>
      )}
      {session.conflict && (
        <ConflictCard
          busy={session.saving}
          onReload={() => void session.reload()}
          onOverwrite={() => void session.save(session.conflict?.revision)}
        />
      )}
      {disk === undefined ? (
        <div className="pane-body map-notes">
          <p className="empty">
            {session.path !== undefined && session.failure === undefined
              ? "Loading…"
              : session.path !== undefined
                ? ""
                : session.notes.length === 0
                  ? session.loading
                    ? "Loading…"
                    : "This project has no notes yet."
                  : "Open a note from the list."}
          </p>
        </div>
      ) : editing ? (
        // `nokey`: the canvas beside it (React Flow) takes Space, Backspace and Delete from anything that is not an input, and the editor is not one for it
        <div className="pane-body ed-scroll nokey">
          <Suspense fallback={null}>
            <TextEditor
              path={disk.path}
              value={text}
              language={MARKDOWN}
              readOnly={false}
              wrap
              label={`${open}.md`}
              // Rendered before the next key: the editor compares its text with the one it is given, and a late render would hand it the one before.
              onChange={(next) => flushSync(() => session.setText(next))}
              onSave={() => void session.save()}
              onCursor={() => undefined}
            />
          </Suspense>
        </div>
      ) : (
        <>
          <div className="pane-body note-scroll">
            <article className="note">
              <p className="note-meta">
                Note · updated {relativeTime(disk.updated)}
                {disk.tags.length > 0 && " · "}
                {disk.tags.map((tag) => (
                  <span key={tag} className="tag">
                    {tag}
                  </span>
                ))}
              </p>
              <MarkdownText
                plain
                text={bodyOf(text)}
                wikilink={(target) => {
                  if (CLAIM.test(target)) return <ClaimChip id={target} />;
                  const found = disk.links[target];
                  return (
                    <a
                      className={`wikilink-text${found ? "" : " is-missing"}`}
                      href={HREF.map}
                      title={
                        found
                          ? `[[${target}]]`
                          : `[[${target}]] does not exist yet. Click to create it.`
                      }
                      onClick={(event) => {
                        event.preventDefault();
                        if (found) onOpenNote(found);
                        else onMakeNote(target);
                      }}
                    >
                      {target}
                    </a>
                  );
                }}
              />
            </article>
          </div>
          <footer className="note-foot">
            <button
              className="note-foot-head"
              type="button"
              aria-expanded={backlinks}
              onClick={() => setBacklinks(!backlinks)}
            >
              <Icon name={backlinks ? "chevron-down" : "chevron-right"} size="sm" />
              Backlinks <span className="tnum">({disk.backlinks.length})</span>
            </button>
            {backlinks && (
              <ul className="backlinks">
                {disk.backlinks.map((link) => (
                  <li key={`${link.kind}:${link.path}`}>
                    <Icon name={link.kind === "map" ? "network" : "file-text"} />
                    <a
                      href={HREF.map}
                      className="trunc"
                      onClick={(event) => {
                        event.preventDefault();
                        if (link.kind === "map") onOpenMap(link.path);
                        else onOpenNote(link.path);
                      }}
                    >
                      {link.title}
                    </a>
                    <span className="kind">{link.kind}</span>
                  </li>
                ))}
              </ul>
            )}
          </footer>
        </>
      )}
    </section>
  );
}
