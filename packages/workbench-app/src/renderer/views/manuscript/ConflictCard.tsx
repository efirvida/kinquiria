import { Icon } from "../../ui/Icon";

/** The file changed under the person's unsaved text. Their text stays; they choose which side wins. */
export function ConflictCard({
  busy,
  onReload,
  onOverwrite,
}: {
  busy: boolean;
  onReload(): void;
  onOverwrite(): void;
}) {
  return (
    <section className="notice is-warn conflict" aria-labelledby="conflict-title" role="alert">
      <Icon name="alert" />
      <div className="conflict-body">
        <h3 className="conflict-title" id="conflict-title">
          The file changed outside the app
        </h3>
        <p className="meta">Your text is still here and has not been saved.</p>
        <div className="card-actions">
          <button className="btn btn-sm" type="button" disabled={busy} onClick={onReload}>
            <Icon name="refresh" />
            Reload theirs
          </button>
          <button
            className="btn btn-sm btn-primary"
            type="button"
            disabled={busy}
            onClick={onOverwrite}
          >
            Keep mine (overwrite)
          </button>
        </div>
      </div>
    </section>
  );
}
