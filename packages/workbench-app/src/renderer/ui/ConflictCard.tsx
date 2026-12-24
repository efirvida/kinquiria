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
  words?: { title: string; note: string; theirs: string; mine: string; compare: string };
}) {
  const Title = words ? "h2" : "h3";
  return (
    <section className="notice is-warn conflict" aria-labelledby="conflict-title" role="alert">
      <Icon name="alert" />
      <div className="conflict-body">
        <Title className="conflict-title" id="conflict-title">
          {words?.title ?? "The file changed outside the app"}
        </Title>
        <p className={words ? undefined : "meta"}>
          {words?.note ?? "Your text is still here and has not been saved."}
        </p>
        <div className="card-actions">
          <button className="btn btn-sm" type="button" disabled={busy} onClick={onReload}>
            {!words && <Icon name="refresh" />}
            {words?.theirs ?? "Reload theirs"}
          </button>
          <button
            className={words ? "btn btn-sm" : "btn btn-sm btn-primary"}
            type="button"
            disabled={busy}
            onClick={onOverwrite}
          >
            {words?.mine ?? "Keep mine (overwrite)"}
          </button>
          {words && onCompare && (
            <button className="btn btn-sm btn-ghost" type="button" onClick={onCompare}>
              {words.compare}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
