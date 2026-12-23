/**
 * Moving an old project's vocabulary into its libraries (ADR-0038 decision 6, ADR-0041), drawn by
 * docs/design/mockups/vocabulary-migration.js: the banner of the Keywords page and its three-step dialog. The plan and the
 * report are the server's, and a step only advances when the server answered.
 */
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { createPortal } from "react-dom";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { isReadOnly, type Location, nameOf } from "./types";
import {
  alreadyMoved,
  hasMigration,
  libraryRows,
  type MigrationReport,
  movedPhrase,
  splitRows,
  stayedCount,
  stayedRows,
  themeReferenceCounts,
} from "./vocabulary-migration";

export interface MigrationModel {
  readonly loading: boolean;
  readonly error?: string;
  /** What would move (step 1). */
  readonly plan?: MigrationReport;
  /** What the run reported (step 2); absent until the person moves. */
  readonly moved?: MigrationReport;
  /** The folders the old files went to, once archived (step 3 is done). */
  readonly archived?: { readonly folders: readonly string[]; readonly leftovers: number };
  run(): Promise<void>;
  archive(acknowledgeLeftovers: boolean): Promise<void>;
  reload(): void;
}

/** The plan is read once for the screen; a change to the vocabulary or the project asks for it again. */
export function useVocabularyMigration(enabled: boolean): MigrationModel {
  const bridge = useBridge();
  const plan = useRequest("vocabulary.migration.plan", enabled ? {} : null);
  useEvent("vocabulary.changed", plan.reload);
  useEvent("project.changed", plan.reload);
  const [moved, setMoved] = useState<MigrationReport>();
  const [archived, setArchived] = useState<{ folders: readonly string[]; leftovers: number }>();
  const run = async () => {
    setMoved(await bridge.request("vocabulary.migration.run", {}));
    plan.reload();
  };
  const archive = async (acknowledgeLeftovers: boolean) => {
    const result = await bridge.request(
      "vocabulary.migration.cleanup",
      acknowledgeLeftovers ? { acknowledgeLeftovers: true } : {},
    );
    // The server names the files it archived ('<folder>/<file>'); the banner names the folder once.
    const folders = [
      ...new Set(result.archived.map((file) => file.split(/[\\/]/).slice(0, -1).join("/") || file)),
    ];
    setArchived({ folders, leftovers: result.leftovers });
    plan.reload();
  };
  return {
    loading: plan.loading,
    ...(plan.error === undefined ? {} : { error: plan.error }),
    ...(plan.data === undefined ? {} : { plan: plan.data }),
    ...(moved === undefined ? {} : { moved }),
    ...(archived === undefined ? {} : { archived }),
    run,
    archive,
    reload: plan.reload,
  };
}

/** True when the Keywords screen shows the migration state instead of the list. */
export const migrationPending = (model: MigrationModel): boolean =>
  model.plan !== undefined && hasMigration(model.plan);

/** True until the plan has answered, either way: the Keywords list is not drawn before that. */
export const migrationUnknown = (model: MigrationModel): boolean =>
  model.plan === undefined && model.error === undefined;

/** The banner over the list of keywords while old files wait, and once after they were put away. */
export function VocabularyMigrationBanner({
  model,
  libraries,
}: {
  model: MigrationModel;
  libraries: readonly Location[];
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState<number>();
  const { plan, moved, archived } = model;
  if (archived === undefined && !migrationPending(model)) return null;
  const report = moved ?? plan;
  const earlier = moved === undefined && plan !== undefined && alreadyMoved(plan);
  const done = archived !== undefined || moved !== undefined || earlier;
  const stayed = report === undefined ? 0 : stayedCount(report);
  const took = moved?.libraries.length ?? 0;
  const [title, text] =
    archived !== undefined
      ? [
          t`Old files put away`,
          t`They are in ${archived.folders.map((folder) => `${folder}/`).join(", ")}. Nothing was deleted.`,
        ]
      : done
        ? [
            took > 0
              ? t`Moved into ${plural(took, { one: "# library", other: "# libraries" })}`
              : t`Already moved`,
            stayed > 0
              ? t`${plural(stayed, { one: "# term stays in the project until you solve it or put the old files away.", other: "# terms stay in the project until you solve them or put the old files away." })}`
              : t`The old files stay where they are until you put them away.`,
          ]
        : [
            t`This project has a vocabulary of its own from an earlier version`,
            t`Terms and themes now live in the library they describe. The old ones do not show until you move them. No file is deleted.`,
          ];
  return (
    <>
      <section
        className={`vm-banner${done ? " is-done" : ""}`}
        id="vm-banner"
        aria-labelledby="vm-banner-title"
      >
        <Icon name={done ? "check-circle" : "alert"} size="lg" />
        <div>
          <h2 id="vm-banner-title">{title}</h2>
          <p id="vm-banner-text">{text}</p>
        </div>
        {archived === undefined && (
          <div className="vm-actions">
            <button
              className="btn btn-primary"
              type="button"
              id="vm-open"
              aria-haspopup="dialog"
              onClick={() => setOpen(done ? 3 : 1)}
            >
              {done ? t`Put the old files away…` : t`Review the move…`}
            </button>
          </div>
        )}
      </section>
      {open !== undefined && report !== undefined && (
        <MigrationDialog
          model={model}
          report={report}
          libraries={libraries}
          initial={open}
          onClose={() => setOpen(undefined)}
        />
      )}
    </>
  );
}

/**
 * Every library in the path is a row, as the mockup draws it. The report lists only libraries with something to
 * take, so a path library it leaves out takes nothing: its counts are zero.
 */
function tableRows(libraries: readonly Location[], report: MigrationReport) {
  const planned = new Map(libraryRows(report).map((row) => [row.library, row]));
  const inPath = libraries.map((location) => {
    const row = planned.get(location.id);
    return {
      key: location.id,
      name: nameOf(location),
      readOnly: isReadOnly(location),
      concepts: row?.concepts ?? 0,
      proposals: row?.proposals ?? 0,
      assertions: row?.assertions ?? 0,
      taxonomy: row?.taxonomy ?? false,
    };
  });
  const known = new Set(libraries.map((location) => location.id));
  const elsewhere = libraryRows(report)
    .filter((row) => !known.has(row.library))
    .map((row) => ({
      key: row.library,
      name: row.library,
      readOnly: false,
      concepts: row.concepts,
      proposals: row.proposals,
      assertions: row.assertions,
      taxonomy: row.taxonomy,
    }));
  return [...inPath, ...elsewhere];
}

/** Step 1 shows the plan, step 2 what moved, step 3 puts the old files away; each step waits for the server. */
function MigrationDialog({
  model,
  report,
  libraries,
  initial,
  onClose,
}: {
  model: MigrationModel;
  report: MigrationReport;
  libraries: readonly Location[];
  initial: number;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [step, setStep] = useState(initial);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const stayed = stayedCount(report);
  const splits = splitRows(report);
  const themes = themeReferenceCounts(report);
  const name = (id: string) => {
    const location = libraries.find((item) => item.id === id);
    return location === undefined ? id : nameOf(location);
  };
  const steps = [t`Check the plan`, t`Move`, t`Put the old files away`];
  const next = step === 1 ? t`Move now` : step === 2 ? t`Put the old files away…` : t`Put away`;
  const note =
    step === 1
      ? t`You can run this again; it moves nothing twice.`
      : step === 2
        ? t`The old files stay where they are until then.`
        : "";
  const advance = async () => {
    if (step === 2) return setStep(3);
    setFailure(undefined);
    setBusy(true);
    try {
      if (step === 1) {
        await model.run();
        setStep(2);
      } else {
        await model.archive(acknowledged);
        onClose();
      }
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  const count = (n: number) => <span className="meta tnum">{n}</span>;
  return createPortal(
    <Modal
      title={t`Move the vocabulary into its libraries`}
      className="vm-dialog"
      labelledBy="vm-title"
      onCancel={() => {
        if (!busy) onClose();
      }}
    >
      <h2 className="dialog-title" id="vm-title">
        <Trans>Move the vocabulary into its libraries</Trans>
      </h2>
      <ol className="vm-steps" aria-label={t`Steps`}>
        {steps.map((label, at) => (
          <li
            key={label}
            className={at + 1 < step ? "is-done" : undefined}
            aria-current={at + 1 === step ? "step" : undefined}
          >
            <span className="n">{at + 1}</span>
            {label}
          </li>
        ))}
      </ol>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region (docs/design/mockups/vocabulary-migration.js) */}
      <div
        className="vm-body"
        role="region"
        aria-label={t`Step`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
        tabIndex={0}
      >
        {step === 1 && (
          <div className="vm-panel" id="vm-p1">
            <p className="dialog-note">
              <Trans>
                Each term goes to the library whose references use it. Nothing has changed yet.
              </Trans>
            </p>
            <table className="table" aria-label={t`What moves into each library`}>
              <colgroup>
                <col />
                <col style={{ width: 120 }} />
                <col style={{ width: 110 }} />
                <col style={{ width: 90 }} />
                <col style={{ width: 80 }} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">
                    <Trans>Library</Trans>
                  </th>
                  <th scope="col" className="r">
                    <Trans>Preferred terms</Trans>
                  </th>
                  <th scope="col" className="r">
                    <Trans>To review</Trans>
                  </th>
                  <th scope="col" className="r">
                    <Trans>Keywords</Trans>
                  </th>
                  <th scope="col">
                    <Trans>Themes</Trans>
                  </th>
                </tr>
              </thead>
              <tbody>
                {tableRows(libraries, report).map((row) => (
                  <tr key={row.key}>
                    <td>
                      <span className="cell-lead">
                        <Icon name={row.readOnly ? "lock" : "library"} />
                        <span className="cell-title">{row.name}</span>
                      </span>
                    </td>
                    <td className="r tnum">{row.concepts}</td>
                    <td className="r tnum">{row.proposals}</td>
                    <td className="r tnum">{row.assertions}</td>
                    <td>{row.taxonomy ? t`All` : t`None`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="vm-folds">
              {stayed > 0 && (
                <Fold label={t`Cannot move`} end={count(stayed)} opened>
                  <ul className="vm-list">
                    {stayedRows(report).map((row) => (
                      <li key={`${row.kind}-${row.id}-${row.reason}`}>
                        <span>
                          <b>{row.kind === "taxonomy" ? t`The themes` : row.label}</b>
                        </span>
                        <span className="why">{row.reason}</span>
                      </li>
                    ))}
                  </ul>
                </Fold>
              )}
              {splits.length > 0 && (
                <Fold label={t`Divided between two libraries`} end={count(splits.length)}>
                  <ul className="vm-list">
                    {splits.map((split) => (
                      <li key={split.id}>
                        <span>
                          <b>{split.label}</b>
                        </span>
                        <span className="why tnum">
                          {split.parts
                            .map(
                              (part) =>
                                t`${name(part.library)}: ${plural(part.forms.length, { one: "# variant", other: "# variants" })}`,
                            )
                            .join(" · ")}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Fold>
              )}
              {report.themeReferences.length > 0 && (
                <Fold label={t`Keywords of the themes`} end={count(report.themeReferences.length)}>
                  <ul className="vm-list">
                    <li>
                      <span>
                        <Trans>Kept</Trans>
                      </span>
                      <span className="why tnum">{themes.rewritten}</span>
                    </li>
                    <li>
                      <span>
                        <Trans>
                          Kept as plain keywords, because their term goes to another library
                        </Trans>
                      </span>
                      <span className="why tnum">{themes.replaced}</span>
                    </li>
                    <li>
                      <span>
                        <Trans>Left out, because no library has them</Trans>
                      </span>
                      <span className="why tnum">{themes.dropped}</span>
                    </li>
                  </ul>
                </Fold>
              )}
            </div>
          </div>
        )}
        {step === 2 && (
          <div className="vm-panel" id="vm-p2">
            <p className="dialog-note">
              <Trans>Moved. Nothing was written to a read-only library.</Trans>
            </p>
            <ul className="vm-list" aria-label={t`What moved`}>
              {libraryRows(report).map((row) => (
                <li key={row.library}>
                  <Icon name="check-circle" />
                  <span>{name(row.library)}</span>
                  <span className="why tnum">{movedPhrase(row)}</span>
                </li>
              ))}
              <li>
                <Icon name="minus-circle" />
                <span>
                  <Trans>Stayed in the project</Trans>
                </span>
                <span className="why tnum">{stayed}</span>
              </li>
            </ul>
          </div>
        )}
        {step === 3 && (
          <div className="vm-panel" id="vm-p3">
            <p className="dialog-note">
              <Trans>
                The old files go to a folder <code>vocabulary-migrated-…/</code> of the project,
                named with the date. Nothing is deleted, and you can move them back.
              </Trans>
            </p>
            {stayed > 0 && (
              <label className="vm-check">
                <input
                  type="checkbox"
                  id="vm-ack"
                  data-autofocus
                  checked={acknowledged}
                  onChange={(event) => setAcknowledged(event.currentTarget.checked)}
                />
                <span>
                  {stayed === 1 ? (
                    <Trans>
                      The one that could not move will only be there. It is saved as{" "}
                      <code>leftovers.txt</code>.
                    </Trans>
                  ) : (
                    <Trans>
                      The {stayed} that could not move will only be there. A list of them is saved
                      as <code>leftovers.txt</code>.
                    </Trans>
                  )}
                </span>
              </label>
            )}
          </div>
        )}
      </div>
      {failure !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {failure}
        </p>
      )}
      <div className="dialog-actions">
        <span className="vm-foot-note" id="vm-foot-note">
          {note}
        </span>
        {/* Step 2: the move is done, so there is nothing to decline; the corner button leaves. */}
        {step !== 2 && (
          <button className="btn" type="button" id="vm-cancel" disabled={busy} onClick={onClose}>
            <Trans>Cancel</Trans>
          </button>
        )}
        <button
          className="btn btn-primary"
          type="button"
          id="vm-next"
          data-autofocus={step === 1 ? true : undefined}
          disabled={busy || (step === 3 && stayed > 0 && !acknowledged)}
          onClick={() => void advance()}
        >
          {next}
        </button>
      </div>
    </Modal>,
    document.body,
  );
}
