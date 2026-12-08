/**
 * Moving the project's own vocabulary into its libraries (ADR-0038 decision 6), drawn by
 * docs/design/mockups/vocabulary-migration.html: a banner on the Keywords screen, the Move panel in the
 * dock, and a three-step dialog (plan, move, archive). Nothing here invents a record: the plan and the
 * run's report are the server's, and a step only advances when the server answered.
 */
import { useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { panelId, Tabs, tabId } from "../../ui/Tabs";
import { isReadOnly, type Location, nameOf } from "./types";
import {
  hasMigration,
  libraryRows,
  type MigrationReport,
  movedBanner,
  movedRows,
  splitRows,
  stayedCount,
  stayedRows,
  themeReferenceCounts,
} from "./vocabulary-migration";

const messageOf = (failure: unknown) =>
  failure instanceof Error ? failure.message : String(failure);
const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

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

const IDLE = {
  title: "This project has its own vocabulary from before",
  body: "Preferred terms, themes and review proposals now belong to the library they describe. The ones saved in this project do not show until you move them. Moving changes nothing until you confirm, and no file is deleted.",
  empty:
    "Preferred terms, themes and proposals saved in this project are not shown until they have moved into their libraries.",
  action: "Review the move…",
};

/** The banner and the empty list of the Keywords screen while the project's vocabulary still waits. */
export function VocabularyMigrationMain({
  model,
  libraries,
}: {
  model: MigrationModel;
  libraries: readonly Location[];
}) {
  const [open, setOpen] = useState<number>();
  const moved = model.moved === undefined ? undefined : movedBanner(model.moved);
  const done = model.archived !== undefined;
  const banner = done
    ? {
        title: "Old files archived",
        body: `The project's own vocabulary files are in ${model.archived?.folders.map((folder) => `${folder}/`).join(", ")}. Nothing was deleted.`,
        empty: "The moved vocabulary now shows in each library's Keywords and Taxonomy views.",
        action: undefined,
      }
    : moved === undefined
      ? IDLE
      : {
          title: moved.title,
          body: moved.body,
          empty: "The moved vocabulary now shows in each library's Keywords and Taxonomy views.",
          action: "Archive old files…",
        };
  return (
    <section className="keywords-view">
      <section
        className={`vm-banner${moved === undefined ? "" : " is-done"}`}
        id="vm-banner"
        aria-labelledby="vm-banner-title"
      >
        <Icon name={moved === undefined ? "alert" : "check-circle"} size="lg" />
        <div>
          <h2 id="vm-banner-title">{banner.title}</h2>
          <p id="vm-banner-text">{banner.body}</p>
        </div>
        {banner.action !== undefined && (
          <div className="vm-actions">
            <button
              className="btn btn-primary"
              type="button"
              id="vm-open"
              onClick={() => setOpen(moved === undefined ? 1 : 2)}
            >
              <Icon name="arrow-right" />
              {banner.action}
            </button>
          </div>
        )}
      </section>
      <div className="vm-empty" id="vm-empty">
        <p>{banner.empty}</p>
      </div>
      {open !== undefined && model.plan !== undefined && (
        <MigrationDialog
          model={model}
          libraries={libraries}
          initial={open}
          onClose={() => setOpen(undefined)}
        />
      )}
    </section>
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

const STEPS = ["Plan", "Move", "Archive"] as const;

/** Step 1 plans, step 2 reports the run, step 3 archives the old files; each step waits for the server. */
function MigrationDialog({
  model,
  libraries,
  initial,
  onClose,
}: {
  model: MigrationModel;
  libraries: readonly Location[];
  initial: number;
  onClose(): void;
}) {
  const [step, setStep] = useState(initial);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const report = model.moved ??
    model.plan ?? {
      libraries: [],
      splits: [],
      conflicts: [],
      skipped: [],
      alreadyMigrated: 0,
      themeReferences: [],
    };
  const stayed = stayedCount(model.moved ?? report);
  const nextLabel = step === 1 ? "Move now" : step === 2 ? "Archive the old files…" : "Archive";
  const note =
    step === 1
      ? "Moving twice changes nothing the second time."
      : step === 2
        ? "The old files stay where they are until you archive them."
        : "Nothing is deleted.";
  const advance = () => {
    if (busy) return;
    setFailure(undefined);
    if (step === 1) {
      setBusy(true);
      void model
        .run()
        .then(
          () => setStep(2),
          (error: unknown) => setFailure(messageOf(error)),
        )
        .finally(() => setBusy(false));
      return;
    }
    if (step === 2) {
      setStep(3);
      return;
    }
    setBusy(true);
    void model
      .archive(acknowledged)
      .then(onClose, (error: unknown) => setFailure(messageOf(error)))
      .finally(() => setBusy(false));
  };
  return (
    <Modal
      title="Move the project vocabulary into its libraries"
      className="vm-dialog"
      labelledBy="vm-title"
      onCancel={() => {
        if (!busy) onClose();
      }}
    >
      <h2 className="dialog-title" id="vm-title">
        Move the project vocabulary into its libraries
      </h2>
      <ol className="vm-steps" aria-label="Steps">
        {STEPS.map((label, at) => (
          <li
            key={label}
            id={`vm-s${at + 1}`}
            className={at + 1 < step ? "is-done" : undefined}
            {...(at + 1 === step ? { "aria-current": "step" as const } : {})}
          >
            <span className="n">{at + 1}</span>
            {label}
          </li>
        ))}
      </ol>

      <div className="vm-body">
        <div className="vm-panel" id="vm-p1" hidden={step !== 1}>
          <p className="dialog-note">This is what would move. Nothing has changed yet.</p>
          <h3>By library</h3>
          <table className="table" aria-label="What moves into each library">
            <colgroup>
              <col />
              <col style={{ width: 110 }} />
              <col style={{ width: 96 }} />
              <col style={{ width: 96 }} />
              <col style={{ width: 84 }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Library</th>
                <th scope="col" className="r">
                  Preferred terms
                </th>
                <th scope="col" className="r">
                  Proposals
                </th>
                <th scope="col" className="r">
                  Keywords
                </th>
                <th scope="col">Themes</th>
              </tr>
            </thead>
            <tbody>
              {tableRows(libraries, report).map((row) => (
                <tr key={row.key}>
                  <td>
                    <span className="cell-lead">
                      <Icon name={row.readOnly ? "lock" : "library"} />
                      <span className="cell-title">{row.name}</span>
                      {row.readOnly && <span className="chip">Read-only</span>}
                    </span>
                  </td>
                  <td className="r tnum">{row.concepts}</td>
                  <td className="r tnum">{row.proposals}</td>
                  <td className="r tnum">{row.assertions}</td>
                  <td>{row.taxonomy ? "Tree" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h3>
            Divided between libraries<span className="count">{splitRows(report).length}</span>
          </h3>
          {splitRows(report).length > 0 && (
            <ul className="vm-list">
              {splitRows(report).map((split) => (
                <li key={split.id}>
                  <span>
                    <b>{split.label}</b> <span className="meta">{split.id}</span>
                  </span>
                  <span className="why">
                    {split.parts
                      .map(
                        (part) =>
                          `${part.library} ${part.id} · ${plural(part.forms.length, "label")}`,
                      )
                      .join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <h3>
            Theme references<span className="count">{report.themeReferences.length}</span>
          </h3>
          <ul className="vm-list">
            <li>
              <span>Pointed at the id in the new library</span>
              <span className="why tnum">{themeReferenceCounts(report).rewritten}</span>
            </li>
            <li>
              <span>Replaced by keyword labels (the part went to another library)</span>
              <span className="why tnum">{themeReferenceCounts(report).replaced}</span>
            </li>
            <li>
              <span>Dropped (no library has it)</span>
              <span className="why tnum">{themeReferenceCounts(report).dropped}</span>
            </li>
          </ul>

          <h3>
            Stay in the project<span className="count">{stayedCount(report)}</span>
          </h3>
          {stayedRows(report).length > 0 && (
            <ul className="vm-list">
              {stayedRows(report).map((row) => (
                <li key={`${row.conflict ? "conflict" : "skipped"}-${row.kind}-${row.id}`}>
                  <span>
                    <b>{row.label}</b> <span className="meta">{row.id}</span>
                  </span>
                  <span className="why">
                    {row.conflict ? `Conflict: ${row.reason}` : row.reason}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="vm-panel" id="vm-p2" hidden={step !== 2}>
          <p className="dialog-note" id="vm-moved-note">
            Moved. Each library lists what it took in its own history, which is how a second run
            finds it again.
          </p>
          <ul className="vm-list" aria-label="What moved">
            {movedRows(model.moved ?? report).map((row) => (
              <li key={row.library}>
                <Icon name="check-circle" />
                <span>{row.library}</span>
                <span className="why tnum">{row.summary}</span>
              </li>
            ))}
            <li>
              <Icon name="minus-circle" />
              <span>Stayed in the project</span>
              <span className="why tnum">
                {plural(stayedCount(model.moved ?? report), "record")}
              </span>
            </li>
          </ul>
          <p className="dialog-note">Nothing was written to a read-only library.</p>
        </div>

        <div className="vm-panel" id="vm-p3" hidden={step !== 3}>
          <p className="dialog-note">
            Archiving moves the project's own vocabulary files into{" "}
            <code>vocabulary-migrated-&lt;time&gt;/</code>. Nothing is deleted, and you can move
            them back.
          </p>
          <h3>
            Left over<span className="count">{stayed}</span>
          </h3>
          <ul className="vm-list">
            <li>
              <span>
                {plural(stayed, "record")} could not move and will only exist in the archive
              </span>
              <span className="why">See “Stay in the project” in step 1</span>
            </li>
          </ul>
          <label className="vm-check">
            <input
              type="checkbox"
              id="vm-ack"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.currentTarget.checked)}
            />
            <span>
              I understand that these {plural(stayed, "record")} will only be in the archive. A list
              of them is saved there as <code>leftovers.txt</code>.
            </span>
          </label>
        </div>
      </div>

      <p className="notice is-error" role="alert" hidden={failure === undefined}>
        {failure}
      </p>
      <div className="dialog-actions">
        <span className="vm-foot-note" id="vm-foot-note">
          {note}
        </span>
        {/* Step 2: the move is done, so there is nothing to decline; the corner button leaves, never a text Close. */}
        <button
          className="btn"
          type="button"
          id="vm-cancel"
          disabled={busy}
          hidden={step === 2}
          onClick={onClose}
        >
          Cancel
        </button>
        <button
          className="btn btn-primary"
          type="button"
          id="vm-next"
          disabled={busy || (step === 3 && stayed > 0 && !acknowledged)}
          onClick={advance}
        >
          {nextLabel}
        </button>
      </div>
    </Modal>
  );
}

/** The banner after the old files were archived: the normal Keywords list shows under it (vocabulary-migration.html, step 3). */
export function VocabularyMigrationArchived({ model }: { model: MigrationModel }) {
  if (model.archived === undefined) return null;
  return (
    <section className="vm-banner is-done" id="vm-banner" aria-labelledby="vm-banner-title">
      <Icon name="check-circle" size="lg" />
      <div>
        <h2 id="vm-banner-title">Old files archived</h2>
        <p id="vm-banner-text">{`The project's own vocabulary files are in ${model.archived.folders.map((folder) => `${folder}/`).join(", ")}. Nothing was deleted.`}</p>
      </div>
    </section>
  );
}

const MOVE_WHY: readonly { readonly title: string; readonly body: string }[] = [
  {
    title: "Where each record goes",
    body: "A record goes to the library whose sources it describes. A preferred term that joins labels of two libraries is divided, one preferred term in each. Libraries are never merged.",
  },
  {
    title: "What stays in the project",
    body: "Labels that belong to no library, records that need a read-only library, and records a library already holds differently. The plan lists each with its reason.",
  },
  {
    title: "Safe to repeat",
    body: "The plan changes nothing. Running the move twice changes nothing the second time. The old files are only archived when you ask, into a folder you can restore from.",
  },
];

/** The dock while the migration state is on screen: the Move panel, and what moving does. */
export function VocabularyMigrationDock() {
  const tab = "move" as const;
  return (
    <aside className="dock keyword-dock" aria-label="Dock">
      <Tabs<"move">
        prefix="keyword-dock"
        label="Dock panels"
        tabs={[{ id: "move", label: "Move", icon: "info" }]}
        selected={tab}
        onSelect={() => undefined}
      />
      <div
        className="dock-body"
        role="tabpanel"
        id={panelId("keyword-dock", tab)}
        aria-labelledby={tabId("keyword-dock", tab)}
      >
        <div className="dock-head">
          <h2>What moving does</h2>
        </div>
        <div className="dock-scroll">
          {MOVE_WHY.map((section, index) => (
            <section className="ref-sec" key={section.title} aria-labelledby={`vm-d${index + 1}`}>
              <h3 className="ref-label" id={`vm-d${index + 1}`}>
                {section.title}
              </h3>
              <p className="dialog-note">{section.body}</p>
            </section>
          ))}
        </div>
      </div>
    </aside>
  );
}
