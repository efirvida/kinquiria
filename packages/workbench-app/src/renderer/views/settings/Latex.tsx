// biome-ignore-all lint/a11y: the mockup draws these controls with ARIA roles on generic elements, and the parity gate pins that markup
import { useEffect, useId, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { unavailableBecause } from "../../ui/Unavailable";
import {
  confirmOf,
  type Engine,
  failureOf,
  fetchingOf,
  type LatexPage,
  latexPageOf,
  lookedAgain,
  type Toolchain,
  type ToolTask,
} from "./latex-model";
import { Head } from "./shared";

/** What the server cannot do yet: it installs only Tectonic, and has no checker. */
const NO_INSTALL = unavailableBecause(
  "the application cannot download or install this LaTeX environment yet, and nothing is downloaded without your confirmation",
);
const NO_CHECKER = unavailableBecause(
  "the application has no grammar and spelling checker (LTeX+) to install yet",
);

/** The first card of every state: the hammer, the heading and what it says of the state. */
function StatusTop({
  title,
  headingRef,
  icon = "hammer",
  action,
  children,
}: {
  title: string;
  headingRef?: React.Ref<HTMLHeadingElement>;
  icon?: "hammer" | "download" | "link-off";
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="status-top">
      <span className="status-ico">
        <Icon name={icon} size="lg" />
      </span>
      <div className="grow">
        <h3 className="row-title" tabIndex={-1} ref={headingRef}>
          {title}
        </h3>
        {children}
      </div>
      {action}
    </div>
  );
}

function Found({
  page,
  headingRef,
}: {
  page: Extract<LatexPage, { state: "found" }>;
  headingRef: React.Ref<HTMLHeadingElement>;
}) {
  const bridge = useBridge();
  const stored = useRequest("settings.get", { scope: "project" });
  const [failure, setFailure] = useState<string>();
  const [chosen, setChosen] = useState<Engine>();
  const engineId = useId();
  const provides = useId();
  const saved = stored.data?.values["manuscript.engine"]?.value;
  const engine = chosen ?? (typeof saved === "string" ? (saved as Engine) : "pdflatex");
  const choose = async (value: Engine) => {
    setChosen(value);
    try {
      await bridge.request("settings.set", { scope: "project", key: "manuscript.engine", value });
      setFailure(undefined);
    } catch (error) {
      setChosen(undefined);
      setFailure(messageOf(error));
    }
  };
  return (
    <div>
      <div className="card status-card">
        <StatusTop title={page.title} headingRef={headingRef}>
          <p className="st is-on">
            <Icon name="check-circle" />
            In use for builds
          </p>
        </StatusTop>
        <dl className="facts">
          <div>
            <dt>Environment</dt>
            <dd>{page.environment}</dd>
          </div>
          <div>
            <dt>Found at</dt>
            <dd>
              <span className="mono">{page.foundAt}</span>
            </dd>
          </div>
          <div>
            <dt>Installed by</dt>
            <dd>{page.installedBy}</dd>
          </div>
          <div>
            <dt>Used for builds</dt>
            <dd>{page.usedForBuilds}</dd>
          </div>
        </dl>
      </div>
      <h3 className="row-title lx-gap" id={provides}>
        What it provides
      </h3>
      <div className="tbl">
        <table className="table is-wrap" aria-labelledby={provides}>
          <colgroup>
            <col style={{ width: "180px" }} />
            <col />
            <col style={{ width: "150px" }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Tool</th>
              <th scope="col">What it does</th>
              <th scope="col">State</th>
            </tr>
          </thead>
          <tbody>
            {page.rows.map((row) => (
              <tr key={row.name}>
                <td>
                  <span className="cell-title">{row.name}</span>
                </td>
                <td>{row.does}</td>
                <td>
                  <span className={`st ${row.found ? "is-on" : "is-off"}`}>
                    <Icon name={row.found ? "check-circle" : "minus-circle"} />
                    {row.found ? "Found" : "Not found"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {page.note !== undefined && <p className="meta lx-gap">{page.note}</p>}
      <div className="card set-row lx-gap">
        <div>
          <p className="row-title">
            <label htmlFor={engineId}>Engine for builds</label>
          </p>
          <p className="meta">
            The engine that compiles the manuscripts of this project. Saved in this project.
          </p>
          {failure !== undefined && (
            <p className="meta" role="alert">
              {failure}
            </p>
          )}
        </div>
        <div className="ctl">
          <select
            className="select"
            id={engineId}
            value={engine}
            onChange={(event) => void choose(event.target.value as Engine)}
          >
            {page.engines.map((option) => (
              <option key={option.value} value={option.value} disabled={!option.found}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <aside className="callout is-tight" aria-label="Who looks after this environment">
        <Icon name="info" size="lg" />
        <div>
          <p>
            This environment belongs to your system. The application does not install, update or
            change it. To use another one, install it and press Look again.
          </p>
        </div>
      </aside>
    </div>
  );
}

/** One environment the person could set up: the application's own two are drawn unavailable, the system's two show their steps. */
function Choice({
  icon,
  title,
  tag,
  children,
  more,
  action,
}: {
  icon: "download" | "external";
  title: string;
  tag?: string;
  children: React.ReactNode;
  more?: React.ReactNode;
  action: React.ReactNode;
}) {
  return (
    <li>
      <span className="tile">
        <Icon name={icon} />
      </span>
      <div className="grow">
        <p className="row-title">
          {title}
          {tag !== undefined && (
            <>
              {" "}
              <span className="tag">{tag}</span>
            </>
          )}
        </p>
        <p className="meta">{children}</p>
        {more}
      </div>
      <div className="acts">{action}</div>
    </li>
  );
}

function None({
  headingRef,
  offer,
  onSetUp,
  onSteps,
}: {
  headingRef: React.Ref<HTMLHeadingElement>;
  offer: Extract<LatexPage, { state: "none" }>["tectonic"];
  onSetUp(): void;
  onSteps(): void;
}) {
  return (
    <div>
      <div className="card status-card">
        <StatusTop title="No LaTeX environment found" headingRef={headingRef}>
          <p className="st is-off">
            <Icon name="circle-dashed" />A PDF cannot be built yet
          </p>
        </StatusTop>
        <p className="meta lx-gap">
          Choose one to set up. Tectonic is the default: it is small, and it fetches the packages a
          document needs when it builds, so the first builds need the network.
        </p>
      </div>
      <ul className="rows card lx-gap" aria-label="LaTeX environments you can set up">
        <Choice
          icon="download"
          title="Tectonic"
          tag="Default"
          action={
            offer === undefined ? (
              <button
                className="btn btn-sm btn-main"
                type="button"
                aria-disabled="true"
                title={unavailableBecause(
                  "this release of Tectonic has no build for this computer",
                )}
              >
                <Icon name="download" />
                Set up Tectonic…
              </button>
            ) : (
              <button className="btn btn-sm btn-main" type="button" onClick={onSetUp}>
                <Icon name="download" />
                Set up Tectonic…
              </button>
            )
          }
          more={
            offer === undefined ? undefined : (
              <p className="meta">
                Download about <span className="tnum">{offer.download}</span> · on disk{" "}
                {offer.onDisk === undefined ? (
                  <span className="tnum">not estimated</span>
                ) : (
                  <>
                    about <span className="tnum">{offer.onDisk}</span>
                  </>
                )}
              </p>
            )
          }
        >
          A small, self-contained engine. The application installs and keeps it, without
          administrator rights.
        </Choice>
        <Choice
          icon="download"
          title="TinyTeX"
          action={
            <button className="btn btn-sm" type="button" aria-disabled="true" title={NO_INSTALL}>
              <Icon name="download" />
              Set up TinyTeX…
            </button>
          }
        >
          A small TeX Live kept in the application’s folder, with latexmk and the packages most
          documents need. The application installs it, without administrator rights.
        </Choice>
        <Choice
          icon="external"
          title="TeX Live, the full distribution"
          action={
            <button className="btn btn-sm" type="button" onClick={onSteps}>
              Show the steps…
            </button>
          }
        >
          Everything TeX Live has, for documents that need shell escape or minted. Your system’s
          installer sets it up and needs administrator rights; the application shows the steps and
          then looks for the result.
        </Choice>
        <Choice
          icon="external"
          title="MiKTeX"
          action={
            <button className="btn btn-sm" type="button" onClick={onSteps}>
              Show the steps…
            </button>
          }
        >
          A distribution that adds missing packages as documents need them. Its own installer sets
          it up; the application shows the steps and then looks for the result.
        </Choice>
      </ul>
    </div>
  );
}

function Steps({
  headingRef,
  onLook,
  onBack,
}: {
  headingRef: React.Ref<HTMLHeadingElement>;
  onLook(): void;
  onBack(): void;
}) {
  const title = useId();
  return (
    <div>
      <section className="card status-card" aria-labelledby={title}>
        <h3 className="row-title" id={title} tabIndex={-1} ref={headingRef}>
          Install TeX Live or MiKTeX with your system
        </h3>
        <p className="meta lx-gap">
          These steps need administrator rights. The application does not run them and does not ask
          for your password.
        </p>
        <ol className="lx-steps">
          <li>
            <p>Install TeX Live with your system’s package manager. For example:</p>
            <code className="lx-cmd">sudo dnf install texlive-scheme-full</code>
            <code className="lx-cmd">sudo apt install texlive-full</code>
            <p>
              For MiKTeX, follow the instructions on{" "}
              <a href="https://miktex.org/download" target="_blank" rel="noopener noreferrer">
                miktex.org/download
              </a>
              .
            </p>
          </li>
          <li>
            <p>
              Come back to this window. The application looks again when the window gets the focus,
              or you can press Look again.
            </p>
          </li>
          <li>
            <p>If it finds LaTeX, it says which one it found and uses it.</p>
          </li>
        </ol>
        <div className="card-actions">
          <button className="btn btn-main" type="button" onClick={onLook}>
            <Icon name="refresh" />
            Look again
          </button>
          <button className="btn" type="button" onClick={onBack}>
            Back to the choices
          </button>
        </div>
      </section>
    </div>
  );
}

/** #confirm: what will be fetched, from where, how large, where it is kept. Nothing is fetched before the button. */
function Confirm({
  facts,
  headingRef,
  onCancel,
  onConfirm,
}: {
  facts: NonNullable<ReturnType<typeof confirmOf>>;
  headingRef: React.Ref<HTMLHeadingElement>;
  onCancel(): void;
  onConfirm(): void;
}) {
  const title = useId();
  return (
    <div>
      <section className="dialog is-inline" role="group" aria-labelledby={title}>
        <div className="dialog-head">
          <Icon name="download" size="lg" />
          <div>
            <h3 className="dialog-title" id={title} tabIndex={-1} ref={headingRef}>
              Download and set up Tectonic?
            </h3>
            <p className="dialog-note">Nothing is downloaded until you confirm.</p>
          </div>
        </div>
        <dl className="facts">
          <div>
            <dt>From</dt>
            <dd>
              <span className="mono">{facts.from}</span>
            </dd>
          </div>
          <div>
            <dt>Download</dt>
            <dd className="tnum">{facts.download}</dd>
          </div>
          <div>
            <dt>On disk</dt>
            <dd className="tnum">{facts.onDisk}</dd>
          </div>
          <div>
            <dt>Kept in</dt>
            <dd>
              The app data folder, in <span className="mono">{facts.keptIn}</span>
            </dd>
          </div>
        </dl>
        <p className="meta lx-gap">
          Tectonic downloads the LaTeX packages a document needs while it builds. The first builds,
          and any build that uses a new package, need the network. Without it, only documents whose
          packages are already kept can be built, and the build says so.
        </p>
        <p className="meta">
          It installs without administrator rights, and you can remove it on this page.
        </p>
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn btn-main" type="button" onClick={onConfirm}>
            <Icon name="download" />
            Download Tectonic
          </button>
        </div>
      </section>
    </div>
  );
}

/** #fetching: the bytes the server counted, and a way to stop. */
function Fetching({
  task,
  headingRef,
  onCancel,
}: {
  task: ToolTask;
  headingRef: React.Ref<HTMLHeadingElement>;
  onCancel(): void;
}) {
  const view = fetchingOf(task);
  return (
    <div>
      <div className="card status-card">
        <StatusTop
          title="Downloading Tectonic"
          headingRef={headingRef}
          icon="download"
          action={
            <button className="btn btn-main" type="button" onClick={onCancel}>
              Cancel download
            </button>
          }
        >
          <p className="st is-on">
            <Icon name="loader" className="spin" />
            Downloading
          </p>
        </StatusTop>
        <div className="tool-prog lx-gap">
          <span
            className="progress"
            role="progressbar"
            aria-label="Tectonic download"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={view.percent}
            aria-valuetext={view.valueText}
          >
            <span style={{ width: `${view.percent}%` }} />
          </span>
          <span className="tnum">{view.percent}%</span>
        </div>
        <p className="meta lx-gap" role="status">
          {view.text}
        </p>
      </div>
    </div>
  );
}

/** #failed: the reason the server gave; nothing half-installed is used. */
function Failed({
  reason,
  headingRef,
  onRetry,
  onOther,
}: {
  reason: string;
  headingRef: React.Ref<HTMLHeadingElement>;
  onRetry(): void;
  onOther(): void;
}) {
  return (
    <div>
      <div className="card status-card">
        <StatusTop title="Tectonic could not be downloaded" headingRef={headingRef} icon="download">
          <p className="st is-error" role="alert">
            <Icon name="alert" />
            Download failed
          </p>
        </StatusTop>
        <p className="lx-gap">{reason}</p>
        <p className="meta">
          Nothing was installed, and the part that was downloaded is deleted. Builds stay
          unavailable until a LaTeX environment is set up.
        </p>
        <div className="card-actions">
          <button className="btn btn-main" type="button" onClick={onRetry}>
            <Icon name="refresh" />
            Try again
          </button>
          <button className="btn" type="button" onClick={onOther}>
            Choose another environment
          </button>
        </div>
      </div>
    </div>
  );
}

/** #offline: the host could not be reached at all. */
function Offline({
  host,
  headingRef,
  onRetry,
  onOther,
}: {
  host: string;
  headingRef: React.Ref<HTMLHeadingElement>;
  onRetry(): void;
  onOther(): void;
}) {
  const works = useId();
  return (
    <div>
      <div className="card status-card">
        <StatusTop title="No network connection" headingRef={headingRef} icon="link-off">
          <p className="st is-off" role="status">
            <Icon name="link-off" />
            Offline
          </p>
        </StatusTop>
        <p className="lx-gap">
          The application cannot reach {host}, so it cannot download Tectonic now. Nothing was
          started.
        </p>
        <p className="row-title lx-gap" id={works}>
          What still works
        </p>
        <ul className="lx-list" aria-labelledby={works}>
          <li>Editing and saving manuscripts, notes and notebooks.</li>
          <li>Reading the library and the ledger.</li>
          <li>Grammar and spelling, if LTeX+ is already installed.</li>
        </ul>
        <p className="meta lx-gap">
          Building a PDF waits: it needs a LaTeX environment, and none is set up yet.
        </p>
        <div className="card-actions">
          <button className="btn btn-main" type="button" onClick={onRetry}>
            <Icon name="refresh" />
            Try again
          </button>
          <button className="btn" type="button" onClick={onOther}>
            Choose another environment
          </button>
        </div>
      </div>
    </div>
  );
}

/** #managed: the Tectonic the application keeps, in use for builds. Each action says what it does before it is pressed. */
function Managed({
  page,
  headingRef,
  failure,
  onClear,
  onRemove,
}: {
  page: Extract<LatexPage, { state: "managed" }>;
  headingRef: React.Ref<HTMLHeadingElement>;
  failure: string | undefined;
  onClear(): void;
  onRemove(): void;
}) {
  return (
    <div>
      <div className="card status-card">
        <StatusTop title={page.title} headingRef={headingRef}>
          <p className="st is-on">
            <Icon name="check-circle" />
            Installed by the application, in use for builds
          </p>
        </StatusTop>
        <dl className="facts">
          <div>
            <dt>Version</dt>
            <dd className="tnum">{page.version}</dd>
          </div>
          <div>
            <dt>Kept in</dt>
            <dd>
              The app data folder, in <span className="mono">{page.keptIn}</span>
            </dd>
          </div>
          <div>
            <dt>Program</dt>
            <dd className="tnum">{page.program}</dd>
          </div>
          <div>
            <dt>Package cache</dt>
            <dd className="tnum">{page.cache}</dd>
          </div>
        </dl>
      </div>
      <div className="card set-row lx-gap">
        <div>
          <p className="row-title">Engine for builds</p>
          <p className="meta">Tectonic compiles with XeTeX only, so there is nothing to choose.</p>
        </div>
        <div className="ctl">
          <span className="row-title">XeTeX</span>
        </div>
      </div>
      <ul className="rows card lx-gap" aria-label="Tectonic maintenance">
        <li>
          <div className="grow">
            <p className="row-title">Package cache</p>
            <p className="meta">
              The LaTeX packages Tectonic downloaded for your documents. Clearing the cache frees{" "}
              {page.cache}; the next build downloads what it needs again.
            </p>
          </div>
          <div className="acts">
            <button className="btn btn-sm" type="button" onClick={onClear}>
              <Icon name="trash" />
              Clear package cache
            </button>
          </div>
        </li>
        <li>
          <div className="grow">
            <p className="row-title">Remove Tectonic</p>
            <p className="meta">
              Deletes Tectonic and its package cache from the app data folder. Your manuscripts and
              PDFs are not touched. Builds are unavailable until a LaTeX environment is set up.
            </p>
          </div>
          <div className="acts">
            <button className="btn btn-sm" type="button" onClick={onRemove}>
              <Icon name="trash" />
              Remove Tectonic
            </button>
          </div>
        </li>
      </ul>
      {failure !== undefined && (
        <p className="meta lx-gap" role="alert">
          {failure}
        </p>
      )}
      <p className="meta lx-gap">
        Builds fetch missing LaTeX packages from the network. Without it, only documents whose
        packages are already in the cache can be built, and the build says so.
      </p>
    </div>
  );
}

/** Grammar and spelling: the application has no checker, so what it can say is the mockup's `g=none`, with its actions unavailable. */
function Grammar() {
  return (
    <section className="set-section" id="gr-sec" aria-labelledby="gr-title">
      <div className="sec-head">
        <div className="grow">
          <h2 className="sec-title" id="gr-title">
            Grammar and spelling
          </h2>
          <p className="meta">
            LTeX+ checks the grammar and spelling of a manuscript as you type. It runs on this
            computer, and no text leaves it.
          </p>
        </div>
      </div>
      <div>
        <div className="card status-card">
          <div className="status-top">
            <span className="status-ico">
              <Icon name="pencil" size="lg" />
            </span>
            <div className="grow">
              <h3 className="row-title" tabIndex={-1}>
                LTeX+ is not installed
              </h3>
              <p className="st is-off">
                <Icon name="circle-dashed" />
                Manuscripts are not checked
              </p>
            </div>
            <button className="btn btn-main" type="button" aria-disabled="true" title={NO_CHECKER}>
              <Icon name="download" />
              Set up LTeX+…
            </button>
          </div>
          <p className="meta lx-gap">
            It includes the Java runtime it needs, and it works without the network after that.
          </p>
        </div>
      </div>
    </section>
  );
}

const active = (task: ToolTask | undefined) =>
  task !== undefined && (task.state === "queued" || task.state === "running");

/** Editor and LaTeX (settings-latex.html): what LaTeX this computer has, from `manuscript.toolchain`, and the grammar checker. */
export function Latex() {
  const bridge = useBridge();
  const initial = useRequest("manuscript.toolchain", {});
  const listed = useRequest("tasks.list", {});
  const [report, setReport] = useState<Toolchain>();
  // Which of the choices' screens is open while there is nothing to use: the list, the system installer's steps, or the confirmation.
  const [flow, setFlow] = useState<"none" | "steps" | "confirm">("none");
  const [task, setTask] = useState<ToolTask>();
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState<string>();
  const [focusHeading, setFocusHeading] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const current = report ?? initial.data;
  const page = current === undefined ? undefined : latexPageOf(current);
  const pageRef = useRef<LatexPage | undefined>(undefined);
  pageRef.current = page;

  /** Looks at the computer again; `say` is whether the answer is spoken in the status line. */
  const look = async (say: boolean): Promise<LatexPage | undefined> => {
    try {
      const next = await bridge.request("manuscript.toolchain", { refresh: true });
      const after = latexPageOf(next);
      if (say) setMessage(lookedAgain(pageRef.current, after));
      setFailure(undefined);
      setReport(next);
      return after;
    } catch (error) {
      setFailure(messageOf(error));
      return undefined;
    }
  };
  // "The application looks again when the window gets the focus", while there is nothing to use yet.
  const lookRef = useRef(look);
  lookRef.current = look;
  useEffect(() => {
    if (page?.state !== "none") return;
    const onFocus = () => void lookRef.current(false);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [page?.state]);
  // After a button changed the state, the keyboard and the screen reader start at the new state's heading.
  useEffect(() => {
    if (!focusHeading) return;
    heading.current?.focus();
    setFocusHeading(false);
  }, [focusHeading]);

  // A download that was running when the window was opened is still the page's state.
  useEffect(() => {
    const running = (listed.data?.tasks ?? []).find(
      (t): t is ToolTask =>
        t.kind === "managed_tool" && (t.state === "queued" || t.state === "running"),
    );
    if (running !== undefined) setTask((was) => was ?? running);
  }, [listed.data]);
  useEvent("task.updated", ({ task: next }) => {
    if (next.kind !== "managed_tool") return;
    setTask((was) => (was !== undefined && was.id !== next.id && active(was) ? was : next));
    setMessage("");
    if (next.state === "done") {
      void look(false).then(() => {
        setTask(undefined);
        setFlow("none");
        setFocusHeading(true);
      });
    } else if (next.state === "cancelled") {
      setTask(undefined);
      setFlow("none");
      setFocusHeading(true);
    } else if (next.state === "failed") setFocusHeading(true);
  });

  const go = (next: "none" | "steps" | "confirm") => {
    setFlow(next);
    setTask(undefined);
    setMessage("");
    setFocusHeading(true);
  };
  const act = async (run: () => Promise<unknown>) => {
    try {
      await run();
      setFailure(undefined);
    } catch (error) {
      setFailure(messageOf(error));
    }
  };
  /** The person confirmed (or pressed Try again on what they had already confirmed): the one place that fetches. */
  const start = () =>
    act(async () => {
      const { taskId } = await bridge.request("manuscript.tectonic.download", { consent: true });
      setTask((was) =>
        was !== undefined && was.id === taskId
          ? was
          : { id: taskId, kind: "managed_tool", owner: "app", state: "queued", tool: "tectonic" },
      );
      setMessage("");
      setFocusHeading(true);
    });
  const stop = () =>
    act(async () => {
      if (task !== undefined)
        await bridge.request("manuscript.tectonic.cancel", { taskId: task.id });
    });
  const clear = () =>
    act(async () => {
      await bridge.request("manuscript.tectonic.clearCache", {});
      await look(false);
    });
  const remove = () =>
    act(async () => {
      await bridge.request("manuscript.tectonic.remove", {});
      await look(false);
      go("none");
    });

  const confirm = current === undefined ? undefined : confirmOf(current);
  const failed = task?.state === "failed" ? failureOf(task) : undefined;
  const none = page?.state === "none";
  // The mockup draws Look again in found, none, offline and failed, and nowhere else.
  const showLook =
    page?.state === "found" ||
    (none && !active(task) && flow !== "steps" && !(flow === "confirm" && failed === undefined));
  return (
    <>
      <Head title="Editor and LaTeX" locked>
        How manuscripts become a PDF and how their grammar and spelling are checked. The LaTeX
        environment and the checker are kept for this computer. The engine and the language are
        saved in the project.
      </Head>
      <section className="set-section" id="lx-sec" aria-labelledby="lx-title">
        <div className="sec-head">
          <div className="grow">
            <h2 className="sec-title" id="lx-title">
              LaTeX environment
            </h2>
            <p className="meta">
              The application looks for LaTeX on this computer at setup and when you press Look
              again. It downloads nothing until you confirm.
            </p>
          </div>
          {showLook && (
            <button className="btn btn-sm" type="button" onClick={() => void look(true)}>
              <Icon name="refresh" />
              Look again
            </button>
          )}
        </div>
        <p className="meta" id="lx-look" role="status">
          {message}
        </p>
        {(failure ?? initial.error) !== undefined && page?.state !== "managed" && (
          <p className="meta" role="alert">
            {failure ?? initial.error}
          </p>
        )}
        {page?.state === "found" && <Found page={page} headingRef={heading} />}
        {page?.state === "managed" && (
          <Managed
            page={page}
            headingRef={heading}
            failure={failure}
            onClear={() => void clear()}
            onRemove={() => void remove()}
          />
        )}
        {none && active(task) && task !== undefined && (
          <Fetching task={task} headingRef={heading} onCancel={() => void stop()} />
        )}
        {none && failed?.kind === "failed" && (
          <Failed
            reason={failed.reason}
            headingRef={heading}
            onRetry={() => void start()}
            onOther={() => go("none")}
          />
        )}
        {none && failed?.kind === "offline" && (
          <Offline
            host={failed.host}
            headingRef={heading}
            onRetry={() => void start()}
            onOther={() => go("none")}
          />
        )}
        {none &&
          !active(task) &&
          failed === undefined &&
          flow === "confirm" &&
          confirm !== undefined && (
            <Confirm
              facts={confirm}
              headingRef={heading}
              onCancel={() => go("none")}
              onConfirm={() => void start()}
            />
          )}
        {none && !active(task) && failed === undefined && flow === "none" && (
          <None
            headingRef={heading}
            offer={page.tectonic}
            onSetUp={() => go("confirm")}
            onSteps={() => go("steps")}
          />
        )}
        {none && !active(task) && failed === undefined && flow === "steps" && (
          <Steps
            headingRef={heading}
            onLook={() => {
              void look(false).then((after) => {
                if (after?.state === "none") go("none");
              });
            }}
            onBack={() => go("none")}
          />
        )}
      </section>
      <Grammar />
    </>
  );
}
