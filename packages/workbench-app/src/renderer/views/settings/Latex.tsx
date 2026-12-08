// biome-ignore-all lint/a11y: the mockup draws these controls with ARIA roles on generic elements, and the parity gate pins that markup
import { useEffect, useId, useRef, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { unavailableBecause } from "../../ui/Unavailable";
import {
  type Engine,
  type LatexPage,
  latexPageOf,
  lookedAgain,
  type Toolchain,
} from "./latex-model";
import { Head } from "./shared";

/** What the server cannot do yet: it fetches and installs nothing, and has no checker. */
const NO_INSTALL = unavailableBecause(
  "the application cannot download or install a LaTeX environment yet, and nothing is downloaded without your confirmation",
);
const NO_CHECKER = unavailableBecause(
  "the application has no grammar and spelling checker (LTeX+) to install yet",
);

/** The first card of every state: the hammer, the heading and what it says of the state. */
function StatusTop({
  title,
  headingRef,
  children,
}: {
  title: string;
  headingRef?: React.Ref<HTMLHeadingElement>;
  children: React.ReactNode;
}) {
  return (
    <div className="status-top">
      <span className="status-ico">
        <Icon name="hammer" size="lg" />
      </span>
      <div className="grow">
        <h3 className="row-title" tabIndex={-1} ref={headingRef}>
          {title}
        </h3>
        {children}
      </div>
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
  action,
}: {
  icon: "download" | "external";
  title: string;
  tag?: string;
  children: React.ReactNode;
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
      </div>
      <div className="acts">{action}</div>
    </li>
  );
}

function None({
  headingRef,
  onSteps,
}: {
  headingRef: React.Ref<HTMLHeadingElement>;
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
            <button
              className="btn btn-sm btn-main"
              type="button"
              aria-disabled="true"
              title={NO_INSTALL}
            >
              <Icon name="download" />
              Set up Tectonic…
            </button>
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

/** Editor and LaTeX (settings-latex.html): what LaTeX this computer has, from `manuscript.toolchain`, and the grammar checker. */
export function Latex() {
  const bridge = useBridge();
  const initial = useRequest("manuscript.toolchain", {});
  const [report, setReport] = useState<Toolchain>();
  const [steps, setSteps] = useState(false);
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

  const show = (next: boolean) => {
    setSteps(next);
    setMessage("");
    setFocusHeading(true);
  };
  const inSteps = steps && page?.state === "none";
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
          {!inSteps && (
            <button className="btn btn-sm" type="button" onClick={() => void look(true)}>
              <Icon name="refresh" />
              Look again
            </button>
          )}
        </div>
        <p className="meta" id="lx-look" role="status">
          {message}
        </p>
        {(failure ?? initial.error) !== undefined && (
          <p className="meta" role="alert">
            {failure ?? initial.error}
          </p>
        )}
        {page?.state === "found" && <Found page={page} headingRef={heading} />}
        {page?.state === "none" && !inSteps && (
          <None headingRef={heading} onSteps={() => show(true)} />
        )}
        {page?.state === "none" && inSteps && (
          <Steps
            headingRef={heading}
            onLook={() => {
              void look(false).then((after) => {
                if (after?.state === "none") show(false);
              });
            }}
            onBack={() => show(false)}
          />
        )}
      </section>
      <Grammar />
    </>
  );
}
