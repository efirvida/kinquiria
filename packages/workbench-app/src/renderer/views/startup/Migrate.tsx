import type { Migration, StartupState } from "./controller";
import type { StartupController } from "./StartupDialog";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The title and the sentence under it for a project that needs migrating. */
export function migrateHeading(migration: Migration): { title: string; description: string } {
  return migration.resuming
    ? {
        title: "Finish migrating this project",
        description: `An earlier migration of ${migration.name} was interrupted. Confirming finishes it.`,
      }
    : {
        title: "Migrate this project",
        description: `${migration.name} was made by an earlier version. Its files move once, and then it opens.`,
      };
}

/** What the migration of an earlier project does, said before it does it (startup-migrate.html, #confirm). */
export function MigrateConfirm({
  migration,
  controller,
}: {
  migration: Migration;
  controller: StartupController;
}) {
  return (
    <div className="migrate-view">
      <section aria-labelledby="migrate-moves">
        <h3 className="block-title" id="migrate-moves">
          What will move
        </h3>
        <ul className="migrate-list card" aria-label="What will move">
          {migration.moves.map((move) => (
            <li key={move.label}>
              <span className="migrate-main">
                <span className="migrate-label">{move.label}</span>
                <span className="migrate-path mono">
                  {move.from} → {move.to}
                </span>
              </span>
              <span className="chip">{plural(move.files, "file")}</span>
            </li>
          ))}
        </ul>
      </section>
      {migration.rewrites.length > 0 && (
        <section aria-labelledby="migrate-rewrites">
          <h3 className="block-title" id="migrate-rewrites">
            What will be rewritten
          </h3>
          <ul className="migrate-list card" aria-label="What will be rewritten">
            {migration.rewrites.map((rewrite) => (
              <li key={rewrite.label}>
                <span className="migrate-main">
                  <span className="migrate-label">{rewrite.label}</span>
                </span>
                <span className="chip">
                  {plural(rewrite.changes, "change")} in {plural(rewrite.files, "file")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {migration.warnings.length > 0 && (
        <section aria-labelledby="migrate-warnings">
          <h3 className="block-title" id="migrate-warnings">
            What could not be read
          </h3>
          <p className="meta">
            These files are left as they are, and their links are not rewritten:{" "}
            <span className="mono">{migration.warnings.map((w) => w.path).join(", ")}</span>.
          </p>
        </section>
      )}
      <section aria-labelledby="migrate-stays">
        <h3 className="block-title" id="migrate-stays">
          What stays where it is
        </h3>
        <p className="meta">
          Your own folders and files are not moved, renamed or edited
          {migration.untouched.length > 0 && (
            <>
              : <span className="mono">{migration.untouched.join(", ")}</span>
            </>
          )}
          .
        </p>
      </section>
      <p className="meta migrate-safety">
        Before anything moves, the migration writes a journal and a copy of every file it rewrites
        into <span className="mono">.kinquiria/migration/</span>. If it cannot finish, it puts
        everything back and nothing changes.
      </p>
      <div className="card-actions">
        <button className="btn" type="button" onClick={() => void controller.cancel()}>
          Cancel
        </button>
        <button className="btn btn-primary" type="button" onClick={() => void controller.migrate()}>
          {migration.resuming ? "Finish migration" : "Migrate project"}
        </button>
      </div>
    </div>
  );
}

/** The compact card: the migration running, what stopped it, or why it cannot start (startup-migrate.html). */
export function MigrateCard({
  state,
  controller,
}: {
  state: StartupState;
  controller: StartupController;
}) {
  const blockers = state.view === "migrate" ? (state.migration?.blockers ?? []) : [];
  const failed = state.error !== undefined;
  return (
    <div className="load-view">
      <h2 className="load-name" id="load-name">
        {state.target?.name}
      </h2>
      {blockers.length > 0 ? (
        <>
          <p role="alert" className="load-failed">
            This project cannot be migrated
          </p>
          <p className="meta load-reason">
            {blockers.map((blocker) => blocker.message).join(" ")} Nothing in the folder was
            changed.
          </p>
        </>
      ) : failed ? (
        <>
          <p role="alert" className="load-failed">
            Could not migrate this project
          </p>
          <p className="meta load-reason">{state.error}</p>
        </>
      ) : (
        <>
          <div
            className="progress is-indeterminate"
            role="progressbar"
            aria-label={`Migrating ${state.target?.name ?? ""}`}
          >
            <span />
          </div>
          <p role="status" className="load-step">
            <span>Migrating the project</span>
          </p>
        </>
      )}
      {(blockers.length > 0 || failed) && (
        <div className="card-actions">
          <button className="btn btn-ghost" type="button" onClick={() => void controller.cancel()}>
            Cancel
          </button>
          {blockers.length === 0 && (
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => void controller.retry()}
            >
              Try again
            </button>
          )}
        </div>
      )}
    </div>
  );
}
