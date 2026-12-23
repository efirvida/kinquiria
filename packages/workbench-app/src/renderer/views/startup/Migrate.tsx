import type { MessageDescriptor } from "@lingui/core";
import { msg, plural } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import type { Migration, StartupState } from "./controller";
import type { StartupController } from "./StartupDialog";

/** What the plan of an update calls the things of a project (harness, project-migration.ts), as the interface says them. */
const WORDS: Record<string, MessageDescriptor> = {
  Notes: msg`Notes`,
  "Claims and checks": msg`Claims and checks`,
  Library: msg`Library`,
  "Settings and searches": msg`Settings and searches`,
  "Description of the project": msg`Description of the project`,
  Proposals: msg`Proposals`,
  "Keyword records": msg`Keyword records`,
  "Keyword archive": msg`Keyword archive`,
  "Library selection": msg`Library selection`,
  "Kept outputs": msg`Kept outputs`,
  "Records of kept outputs": msg`Records of kept outputs`,
  "Folders in the description": msg`Folders in the description`,
  "Folders of the libraries": msg`Folders of the libraries`,
  "Links to notes in maps": msg`Links to notes in maps`,
  "Figures in notes": msg`Figures in notes`,
};

/** The title of the question and the sentence under it, for a project of an earlier version. */
export function useMigrateHeading(migration: Migration | undefined) {
  const { t } = useLingui();
  if (migration === undefined) return undefined;
  const { name } = migration;
  return migration.resuming
    ? {
        title: t`Finish updating this project`,
        description: t`An earlier update was interrupted. Nothing was lost.`,
      }
    : {
        title: t`Update this project`,
        description: t`${name} was made by an earlier version. It is updated once, and then it opens.`,
      };
}

function Part({ title, count, children }: { title: string; count: string; children: ReactNode }) {
  return (
    <Fold className="is-folded card" label={title} end={<span className="meta">{count}</span>}>
      <ul className="migrate-list">{children}</ul>
    </Fold>
  );
}

/** What updating an earlier project does, said before it does it (welcome.html, #migrate, #warnings and #resume). */
export function MigrateConfirm({
  migration,
  controller,
}: {
  migration: Migration;
  controller: StartupController;
}) {
  const { t, i18n } = useLingui();
  const { moves, rewrites, warnings, resuming } = migration;
  const word = (label: string) => (WORDS[label] === undefined ? label : i18n._(WORDS[label]));
  const moved = moves.reduce((sum, move) => sum + move.files, 0);
  const changes = rewrites.reduce((sum, rewrite) => sum + rewrite.changes, 0);
  const files = rewrites.reduce((sum, rewrite) => sum + rewrite.files, 0);
  const inFiles = t`${plural(files, { one: "# file", other: "# files" })}`;
  return (
    <div className="migrate-view">
      <p>
        <Trans>
          What the application keeps goes into one folder, <span className="mono">.kinquiria</span>.
          Your own files and folders are not moved, renamed or changed.
        </Trans>
      </p>
      {warnings.length > 0 && (
        <div className="gap" role="status">
          <Icon name="alert" />
          <p>
            <b>
              <Plural
                value={warnings.length}
                one="# file could not be read:"
                other="# files could not be read:"
              />
            </b>{" "}
            <span className="mono">{warnings.map((warning) => warning.path).join(", ")}</span>.{" "}
            <Plural
              value={warnings.length}
              one="It stays as it is, and its links are not updated."
              other="They stay as they are, and their links are not updated."
            />
          </p>
        </div>
      )}
      <div className="migrate-folds">
        {moves.length > 0 && (
          <Part
            title={t`What moves`}
            count={t`${plural(moved, { one: "# file", other: "# files" })}`}
          >
            {moves.map((move) => (
              <li key={move.label}>
                <span className="migrate-main">
                  <span className="migrate-label">{word(move.label)}</span>
                  <span className="migrate-path mono">
                    {move.from} → {move.to}
                  </span>
                </span>
                <span className="meta">{move.files}</span>
              </li>
            ))}
          </Part>
        )}
        {rewrites.length > 0 && (
          <Part title={t`Links that are updated`} count={t`${changes} in ${inFiles}`}>
            {rewrites.map((rewrite) => (
              <li key={rewrite.label}>
                <span className="migrate-main">
                  <span className="migrate-label">{word(rewrite.label)}</span>
                </span>
                <span className="meta">{rewrite.changes}</span>
              </li>
            ))}
          </Part>
        )}
      </div>
      <p className="meta migrate-safety">
        <Trans>
          A copy of every file it changes is kept first. If something fails, everything goes back.
        </Trans>
      </p>
      <div className="card-actions">
        <button className="btn" type="button" onClick={() => void controller.cancel()}>
          <Trans>Cancel</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          data-first=""
          onClick={() => void controller.migrate()}
        >
          {resuming ? <Trans>Finish the update</Trans> : <Trans>Update project</Trans>}
        </button>
      </div>
    </div>
  );
}

/** The small card: the update running, what stopped it, or why it cannot start (welcome.html, #migrating and after). */
export function MigrateCard({
  state,
  controller,
}: {
  state: StartupState;
  controller: StartupController;
}) {
  const { t } = useLingui();
  const blockers = state.view === "migrate" ? (state.migration?.blockers ?? []) : [];
  const name = state.target?.name ?? "";
  const blocked = blockers.length > 0;
  const failed = state.error !== undefined;
  const retry = (
    <button
      className="btn btn-primary"
      type="button"
      data-first=""
      onClick={() => void controller.retry()}
    >
      <Trans>Try again</Trans>
    </button>
  );
  return (
    <div className="load-view">
      <h2 className="load-name" id="load-name">
        {name}
      </h2>
      {blocked || failed ? (
        <>
          <p role="alert" className="load-failed">
            {blocked ? (
              <Trans>This project cannot be updated</Trans>
            ) : (
              <Trans>The project could not be updated</Trans>
            )}
          </p>
          <p className="meta load-reason">
            {blocked ? (
              <>
                {blockers.map(({ path, message }) =>
                  message.startsWith(path) ? (
                    <span key={path}>
                      <span className="mono">{path}</span>
                      {message.slice(path.length)}{" "}
                    </span>
                  ) : (
                    `${message} `
                  ),
                )}
                <Trans>Nothing in the folder was changed.</Trans>
              </>
            ) : (
              state.error
            )}
          </p>
          <div className="card-actions">
            <button className="btn" type="button" onClick={() => void controller.cancel()}>
              {blocked ? <Trans>Close</Trans> : <Trans>Cancel</Trans>}
            </button>
            {!blocked && retry}
          </div>
        </>
      ) : (
        <>
          <div
            className="progress is-indeterminate"
            role="progressbar"
            aria-label={t`Updating ${name}`}
          >
            <span />
          </div>
          <p role="status" className="load-step">
            <span>
              <Trans>Updating the project</Trans>
            </span>
          </p>
        </>
      )}
    </div>
  );
}
