import { Trans, useLingui } from "@lingui/react/macro";
import { lazy, Suspense } from "react";
import { flushSync } from "react-dom";
import { languageOf } from "../../languages";
import { HREF } from "../../route";
import { ChangedOutside, NotSaved } from "../../ui/ChangedOutside";
import { Icon } from "../../ui/Icon";
import { NoteBody } from "./NoteBody";
import { bodyOf, frontOf, proseOf } from "./note-text";
import type { ClaimRow } from "./useClaims";
import type { NoteSession } from "./useNotes";

// The one text editor of the app, fetched when a note is first edited (it is a chunk of its own).
const TextEditor = lazy(() =>
  import("../../ui/TextEditor").then((m) => ({ default: m.TextEditor })),
);
const MARKDOWN = languageOf("note.md");

/** One note, open: read as a page or edited as Markdown (notes.html #note, #edit, #conflict). */
export function NotePage({
  session,
  claims,
  onMake,
  onClaim,
}: {
  session: NoteSession;
  claims: ReadonlyMap<string, ClaimRow>;
  onMake(title: string): void;
  onClaim(id: string): void;
}) {
  const { t } = useLingui();
  const { disk, conflict, failure, text } = session;
  const editing = session.mode === "editing";
  // The front matter is the app's record of the note: it stays in the file and is not written by hand here.
  const front = frontOf(disk?.text ?? "");
  return (
    <section className="note-page" aria-label={t`Note`}>
      <div className="toolbar notes-bar" role="toolbar" aria-label={t`Note`}>
        <a className="btn btn-ghost btn-sm" href={HREF.notes}>
          <Icon name="arrow-left" />
          <Trans>All notes</Trans>
        </a>
        <span className="grow" />
        {session.dirty && <NotSaved />}
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group (docs/design/mockups/notes.html) */}
        <div className="seg" role="group" aria-label={t`Note mode`}>
          <button type="button" aria-pressed={!editing} onClick={() => session.setMode("reading")}>
            <Trans>Reading</Trans>
          </button>
          <button type="button" aria-pressed={editing} onClick={() => session.setMode("editing")}>
            <Trans>Editing</Trans>
          </button>
        </div>
      </div>
      {conflict !== undefined && (
        <ChangedOutside
          title={
            conflict.revision === "absent"
              ? t`This note was deleted outside the app`
              : t`This note changed outside the app`
          }
          body={t`Your text is still here and is not saved.`}
          busy={session.saving}
          onMine={() => void session.save(conflict.revision)}
          onOther={() => {
            if (conflict.revision !== "absent") return void session.reload();
            session.close();
            window.location.hash = HREF.notes;
          }}
        />
      )}
      {failure !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {failure}
        </p>
      )}
      {disk !== undefined && !editing && (
        // biome-ignore lint/a11y/useSemanticElements: the mockup draws this region as a div (docs/design/mockups/notes.html)
        <div
          className="pane-body note-scroll"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls is reached with the keyboard
          tabIndex={0}
          role="region"
          aria-label={t`Note text`}
        >
          <article className="note-doc">
            <h1>{disk.title}</h1>
            <div data-body="">
              <NoteBody
                path={disk.path}
                text={proseOf(text, disk.title)}
                links={disk.links}
                claims={claims}
                onMake={onMake}
                onClaim={onClaim}
              />
            </div>
          </article>
        </div>
      )}
      {disk !== undefined && editing && (
        <div className="pane-body note-editor">
          <Suspense fallback={null}>
            <TextEditor
              path={disk.path}
              value={text.startsWith(front) ? text.slice(front.length) : bodyOf(text)}
              language={MARKDOWN}
              readOnly={false}
              wrap
              label={t`Note text, Markdown`}
              // Rendered before the next key: the editor compares its text with the one it is given, and a late render would hand it the one before.
              onChange={(next) => flushSync(() => session.setText(front + next))}
              onSave={() => void session.save()}
              onCursor={() => undefined}
            />
          </Suspense>
        </div>
      )}
    </section>
  );
}
