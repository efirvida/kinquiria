import { Icon } from "./Icon";

/**
 * The file changed under the person's unsaved text. Their text stays; they choose which side wins. Files words it as its
 * new pages do (`words`); Notebooks and Maps keep the words of theirs until they move.
 */
export function ConflictCard({
  busy,
  onReload,
  onOverwrite,
  onCompare,
  words,
}: {
  busy: boolean;
  onReload(): void;
  onOverwrite(): void;
  /** Shows what differs; absent while it is shown. */
  onCompare?: (() => void) | undefined;
  words: { title: string; note: string; theirs: string; mine: string; compare: string };
}) {
  return (
    <section className="notice is-warn conflict" aria-labelledby="conflict-title" role="alert">
      <Icon name="alert" />
      <div className="conflict-body">
        <h2 className="conflict-title" id="conflict-title">
          {words.title}
        </h2>
        <p>{words.note}</p>
        <div className="card-actions">
          <button className="btn btn-sm" type="button" disabled={busy} onClick={onReload}>
            {words.theirs}
          </button>
          <button className="btn btn-sm" type="button" disabled={busy} onClick={onOverwrite}>
            {words.mine}
          </button>
          {onCompare && (
            <button className="btn btn-sm btn-ghost" type="button" onClick={onCompare}>
              {words.compare}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
