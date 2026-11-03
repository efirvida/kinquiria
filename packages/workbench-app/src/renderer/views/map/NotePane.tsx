import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { type NoteFile, noteName, splitNote, type useNotes } from "./useNotes";

const WIKI = "kinquiria-wikilink:";
const CLAIM = /^C-\d+$/i;
const slug = (text: string): string => text.trim().toLowerCase().replace(/\s+/g, "-");

/** `[[Target]]` becomes a Markdown link the renderer below draws as a wikilink or a claim chip. */
const withWikilinks = (body: string): string =>
  body.replace(
    /\[\[([^\]\n]+)\]\]/g,
    (_, target: string) => `[${target}](${WIKI}${encodeURIComponent(target)})`,
  );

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

function Body({
  text,
  notes,
  onOpen,
}: {
  text: string;
  notes: readonly NoteFile[];
  onOpen(path: string): void;
}) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      urlTransform={(url) => url}
      components={{
        a: ({ href, children }) => {
          if (href === undefined || !href.startsWith(WIKI)) return <span>{children}</span>;
          const target = decodeURIComponent(href.slice(WIKI.length));
          if (CLAIM.test(target)) return <ClaimChip id={target} />;
          const found = notes.find((note) => slug(note.name) === slug(target));
          return (
            <a
              className={`wikilink-text${found ? "" : " is-missing"}`}
              href={HREF.map}
              title={found ? `[[${target}]]` : `[[${target}]] does not exist yet`}
              onClick={(event) => {
                event.preventDefault();
                if (found) onOpen(found.path);
              }}
            >
              {children}
            </a>
          );
        },
      }}
    >
      {withWikilinks(text)}
    </Markdown>
  );
}

/** The right-hand pane of Maps and notes: the note that is open, in reading mode (docs/design/mockups/map.html). */
export function NotePane({ state }: { state: ReturnType<typeof useNotes> }) {
  const open = state.path === undefined ? undefined : noteName(state.path);
  const parsed = state.text === undefined ? undefined : splitNote(state.text);
  return (
    <section className="pane" aria-label={open === undefined ? "Notes" : `Note: ${open}.md`}>
      <div className="tabbar">
        <div className="tablist-flat" role="tablist" aria-label="Open notes">
          {open !== undefined && (
            <button className="tab" role="tab" aria-selected="true" type="button">
              <Icon name="file-text" />
              {open}.md{" "}
              {/* biome-ignore lint/a11y/useKeyWithClickEvents: the mockup's close mark is not a control of its own; it closes the tab with the pointer */}
              <span
                className="tab-close"
                role="img"
                aria-label={`Close ${open}.md`}
                onClick={(event) => {
                  event.stopPropagation();
                  state.close();
                }}
              >
                <Icon name="x" size="sm" />
              </span>
            </button>
          )}
        </div>
        <div className="tabbar-end">
          <fieldset className="seg" aria-label="Note mode">
            <button type="button" aria-pressed="true">
              Reading
            </button>
            <button type="button" aria-pressed="false" {...unavailable("Editing a note")}>
              Editing
            </button>
          </fieldset>
        </div>
      </div>
      {parsed === undefined ? (
        <div className="pane-body map-notes">
          <p className="empty">
            {state.failure !== undefined
              ? `The note could not be read: ${state.failure}`
              : state.path !== undefined || state.loading
                ? "Loading…"
                : state.notes.length === 0
                  ? "This project has no notes yet."
                  : "Open a note from the list."}
          </p>
        </div>
      ) : (
        <>
          <div className="pane-body note-scroll">
            <article className="note">
              <p className="note-meta">
                Note
                {parsed.tags.map((tag) => (
                  <span key={tag} className="tag">
                    {tag}
                  </span>
                ))}
              </p>
              <Body text={parsed.body} notes={state.notes} onOpen={state.open} />
            </article>
          </div>
          <footer className="note-foot">
            <button
              className="note-foot-head"
              type="button"
              aria-expanded="true"
              {...unavailable("Backlinks")}
            >
              <Icon name="chevron-down" size="sm" />
              Backlinks <span className="tnum">(—)</span>
            </button>
            <ul className="backlinks">
              <li>
                <span className="kind">The backlinks index is not yet available.</span>
              </li>
            </ul>
          </footer>
        </>
      )}
    </section>
  );
}
