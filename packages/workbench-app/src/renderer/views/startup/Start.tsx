import { useEffect, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { go } from "../../route";
import { Icon, type IconName } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import type { Project } from "./controller";

const questions: { discipline: string; question: string; kind: string; icon: IconName }[] = [
  {
    discipline: "Engineering",
    question:
      "What fatigue models are used for bonded composite joints under variable-amplitude loading, and how were they validated?",
    kind: "Literature review",
    icon: "search",
  },
  {
    discipline: "Life sciences",
    question:
      "Which biomarkers have been proposed for early detection of sepsis, and how strong is the evidence for each?",
    kind: "Literature review",
    icon: "search",
  },
  {
    discipline: "Chemistry & materials",
    question:
      "Collect the reported ionic conductivities of sulfide solid electrolytes, with the temperature and method of each measurement.",
    kind: "Read papers",
    icon: "file-text",
  },
  {
    discipline: "Physical & earth sciences",
    question:
      "Fit a trend to data/sst_monthly.csv and report it with an uncertainty, accounting for seasonality.",
    kind: "Analyze data",
    icon: "notebook",
  },
  {
    discipline: "Social sciences",
    question:
      "Find randomized trials on cash transfers and school attendance and extract their effect sizes into a table.",
    kind: "Literature review",
    icon: "search",
  },
  {
    discipline: "Engineering",
    question:
      "Re-run the mesh convergence study in the attached paper and compare my numbers with Table 3.",
    kind: "Reproduce",
    icon: "refresh",
  },
];
const workflows: { icon: IconName; title: string; description: string; action: string }[] = [
  {
    icon: "search",
    title: "Review the literature",
    description: "Search, screen and import sources, with the reasons for each decision.",
    action: "Start a review",
  },
  {
    icon: "file-down",
    title: "Import references",
    description: "Bring in a .bib file, a Zotero export or a folder of PDFs.",
    action: "Import…",
  },
  {
    icon: "file-text",
    title: "Read a paper closely",
    description: "Extract claims, tables and equations with their exact location.",
    action: "Open a PDF…",
  },
  {
    icon: "notebook",
    title: "Analyze data",
    description: "A Python, R or Julia notebook whose results become tracked runs.",
    action: "New notebook",
  },
  {
    icon: "file-code",
    title: "Write a manuscript",
    description: "Start from a journal template; citations and values stay linked.",
    action: "Choose a template…",
  },
  {
    icon: "refresh",
    title: "Reproduce a result",
    description: "Re-run a published analysis and compare it with the reported numbers.",
    action: "Start",
  },
];

export function Start({ project }: { project: Project }) {
  const [prompt, setPrompt] = useState("");
  const [filter, setFilter] = useState("All");
  const files = useRequest("files.tree", {});
  const empty = files.data?.entries.every((entry) => entry.path === "project.yaml") ?? true;
  // A project that has files is not a Start project (the same rule App follows when it opens).
  useEffect(() => {
    if (!empty) go("library");
  }, [empty]);
  return (
    <>
      <aside className="sidepanel" aria-label="Files side panel">
        <div className="panel-head">
          <h2 className="panel-title">Files</h2>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="New file"
            {...unavailable("New file")}
          >
            <Icon name="file-plus" />
          </button>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="Refresh file tree"
            title="Refresh file tree"
            aria-busy={files.loading}
            onClick={files.reload}
          >
            <Icon name="refresh" />
          </button>
        </div>
        <div className="panel-body">
          {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws the file tree as a ul with role="tree". */}
          <ul className="tree" role="tree" aria-label="Project files">
            {/* biome-ignore lint/a11y/useFocusableInteractive: the mockup's tree row is a li with role="treeitem", not focusable. */}
            <li className="tree-row" role="treeitem" aria-level={1} aria-expanded="true">
              <Icon name="chevron-down" className="twisty" />
              <Icon name="folder-open" />
              <span className="label">{project.path.split(/[\\/]/).at(-1)}</span>
              <span className="trail">
                <span className="badge-count">empty</span>
              </span>
            </li>
          </ul>
          {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the drop zone as a div with role="group". */}
          <div
            className="dropzone"
            role="group"
            aria-label="Drop zone"
            {...unavailable("Copying dropped files into the project")}
          >
            <Icon name="upload" />
            <p>Drop PDFs, data or a .bib file here</p>
            <p className="meta">They are copied into the project folder.</p>
          </div>
          <div className="links">
            <button className="link-btn" type="button" {...unavailable("New file")}>
              <Icon name="file-plus" />
              New file
            </button>
            <button className="link-btn" type="button" onClick={() => go("discover")}>
              <Icon name="file-down" />
              Import references
            </button>
            <button
              className="link-btn"
              type="button"
              {...unavailable("Opening folders in the system file manager")}
            >
              <Icon name="folder-open" />
              Open folder in system file manager
            </button>
          </div>
        </div>
      </aside>
      <main className="main" aria-label="Start">
        <div className="tabbar" role="tablist" aria-label="Open views">
          <button className="tab" role="tab" aria-selected="true" type="button">
            <Icon name="sparkle" />
            Start
          </button>
        </div>
        <div className="start">
          <div className="start-col">
            <header className="start-head">
              <h1>
                <span id="project-name">{project.name}</span>
                <button
                  className="btn btn-ghost btn-icon btn-sm"
                  type="button"
                  aria-label="Rename project"
                  {...unavailable("Project metadata rename API")}
                >
                  <Icon name="pencil" />
                </button>
              </h1>
              <p className="meta">
                Empty project · <code>{project.path}</code>
              </p>
            </header>
            <section aria-label="Ask the agent">
              <div className="ask">
                <div className="ask-label">
                  <Icon name="sparkle" />
                  Ask the agent
                </div>
                <label className="sr-only" htmlFor="prompt">
                  What do you want to find out?
                </label>
                <textarea
                  className="textarea"
                  id="prompt"
                  rows={3}
                  placeholder="What do you want to find out?"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                />
                <div className="ask-bar">
                  <button
                    className="btn btn-ghost btn-icon"
                    type="button"
                    aria-label="Attach a file"
                    {...unavailable("Attach a file")}
                  >
                    <Icon name="paperclip" />
                  </button>
                  <label className="sr-only" htmlFor="model">
                    Model
                  </label>
                  <select
                    className="select"
                    id="model"
                    {...unavailable("Model selection")}
                    disabled
                  >
                    <option>No model configured</option>
                  </select>
                  <label className="sr-only" htmlFor="thinking">
                    Thinking level
                  </label>
                  <select
                    className="select"
                    id="thinking"
                    {...unavailable("Thinking level")}
                    disabled
                  >
                    <option>Thinking: medium</option>
                  </select>
                  <button
                    className="btn btn-primary btn-icon send"
                    type="button"
                    aria-label="Send message"
                    {...unavailable("Sending from Start; open Agent to start a session")}
                  >
                    <Icon name="arrow-up" />
                  </button>
                </div>
              </div>
              <p className="promise">
                The agent plans first and asks before it imports, edits or runs anything.
              </p>
            </section>
            <section aria-labelledby="examples-title">
              <h2 className="block-title" id="examples-title">
                Try a question
              </h2>
              <p className="block-sub">
                Pick one to fill the box, then change it to fit your work.
              </p>
              {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the filter chips as a div with role="group". */}
              <div className="filters" role="group" aria-label="Discipline">
                {["All", ...new Set(questions.map((q) => q.discipline))].map((discipline) => (
                  <button
                    key={discipline}
                    className={`chip${discipline === filter ? " chip-selected" : ""}`}
                    type="button"
                    aria-pressed={discipline === filter}
                    onClick={() => setFilter(discipline)}
                  >
                    {discipline}
                  </button>
                ))}
              </div>
              <div className="suggest-grid">
                {questions.map((q) => (
                  <button
                    className="suggest"
                    key={q.question}
                    type="button"
                    hidden={filter !== "All" && filter !== q.discipline}
                    onClick={() => {
                      setPrompt(q.question);
                      document.getElementById("prompt")?.focus();
                    }}
                  >
                    <span className="q">{q.question}</span>
                    <span className="foot">
                      <span className="chip">
                        <Icon name={q.icon} />
                        {q.kind}
                      </span>
                      <span className="disc">{q.discipline}</span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
            <section aria-labelledby="wf-title">
              <h2 className="block-title" id="wf-title">
                Or start from a workflow
              </h2>
              <div className="wf-grid">
                {workflows.map((wf) => (
                  <article className="wf" key={wf.title}>
                    <span className="wf-ico">
                      <Icon name={wf.icon} />
                    </span>
                    <h3>{wf.title}</h3>
                    <p>{wf.description}</p>
                    <button
                      className="btn btn-ghost btn-sm"
                      type="button"
                      {...unavailable(`${wf.title} workflow`)}
                    >
                      {wf.action}
                      <Icon name="arrow-right" />
                    </button>
                  </article>
                ))}
              </div>
            </section>
          </div>
        </div>
      </main>
    </>
  );
}
