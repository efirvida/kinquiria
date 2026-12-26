import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { go, goNewFile, HREF } from "../../route";
import { chooseSession } from "../../shell/useForYou";
import { NeedsModel, Reason, useAgentModel } from "../../ui/AgentModel";
import { Icon, type IconName } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { shortPath } from "../../ui/paths";
import { AttachButton, AttachedList, useAttached } from "../agent/Attach";
import { choicesOf, type Level, ModelSelect } from "../settings/models";
import { levels } from "../settings/shared";
import type { Project } from "./controller";

/** The first ones are shown for all disciplines. */
const SHOWN = 3;
const EXAMPLES: readonly {
  discipline: MessageDescriptor;
  icon: IconName;
  question: MessageDescriptor;
}[] = [
  {
    discipline: msg`Engineering`,
    icon: "search",
    question: msg`What fatigue models are used for bonded composite joints under variable-amplitude loading, and how were they validated?`,
  },
  {
    discipline: msg`Life sciences`,
    icon: "search",
    question: msg`Which biomarkers have been proposed for early detection of sepsis, and how strong is the evidence for each?`,
  },
  {
    discipline: msg`Physical and earth sciences`,
    icon: "bar-chart",
    question: msg`Fit a trend to data/sst_monthly.csv and report it with an uncertainty, accounting for seasonality.`,
  },
  {
    discipline: msg`Chemistry and materials`,
    icon: "file-text",
    question: msg`Collect the reported ionic conductivities of sulfide solid electrolytes, with the temperature and method of each measurement.`,
  },
  {
    discipline: msg`Social sciences`,
    icon: "search",
    question: msg`Find randomized trials on cash transfers and school attendance and extract their effect sizes into a table.`,
  },
  {
    discipline: msg`Engineering`,
    icon: "refresh",
    question: msg`Re-run the mesh convergence study in the attached paper and compare my numbers with Table 3.`,
  },
];
const WORK: readonly {
  href: string;
  icon: IconName;
  name: MessageDescriptor;
  about: MessageDescriptor;
}[] = [
  {
    href: HREF.discover,
    icon: "search",
    name: msg`Review the literature`,
    about: msg`Search, and decide what is relevant.`,
  },
  {
    href: HREF.import,
    icon: "file-down",
    name: msg`Import references`,
    about: msg`A .bib file, a Zotero export or a folder of PDFs.`,
  },
  {
    href: HREF.reader,
    icon: "file-text",
    name: msg`Read a paper closely`,
    about: msg`Highlight, take notes, extract tables.`,
  },
  {
    href: HREF.notebook,
    icon: "bar-chart",
    name: msg`Analyse data`,
    about: msg`A script or a notebook, in Python, R or Julia.`,
  },
  {
    href: HREF.manuscript,
    icon: "file-code",
    name: msg`Write a manuscript`,
    about: msg`A draft, an independent review, your decision.`,
  },
  {
    href: HREF.agent,
    icon: "refresh",
    name: msg`Reproduce a result`,
    about: msg`Run a published analysis and compare the numbers.`,
  },
];
const THINKING: Record<Level, MessageDescriptor> = {
  off: msg`Thinking: off`,
  minimal: msg`Thinking: minimal`,
  low: msg`Thinking: low`,
  medium: msg`Thinking: medium`,
  high: msg`Thinking: high`,
  xhigh: msg`Thinking: extra high`,
  max: msg`Thinking: maximum`,
};

/** The name of the project, and the field that gives it another: Enter or leaving it saves, Esc does not (start.html). */
function ProjectName({ name }: { name: string }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [draft, setDraft] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const button = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const writing = draft !== undefined;
  const before = useRef(writing);
  useEffect(() => {
    if (writing) field.current?.select();
    else if (before.current) button.current?.focus();
    before.current = writing;
  }, [writing]);
  const save = async () => {
    const text = draft?.trim() ?? "";
    setDraft(undefined);
    if (text === "" || text === name) return;
    setProblem(undefined);
    try {
      const { title, problem: unread } = await bridge.request("project.descriptor.get", {});
      if (unread !== undefined) throw new Error(unread);
      await bridge.request("project.descriptor.set", { field: "title", was: title, text });
    } catch (error) {
      setProblem(messageOf(error));
    }
  };
  return (
    <>
      <h1>
        {writing ? (
          <input
            ref={field}
            className="input"
            aria-label={t`Name of the project`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => void save()}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                // The button takes the keyboard next: this Enter is not for it.
                event.preventDefault();
                void save();
              }
              if (event.key === "Escape") setDraft(undefined);
            }}
          />
        ) : (
          <>
            <span id="project-name">{name}</span>
            <button
              ref={button}
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              id="rename"
              aria-label={t`Rename project`}
              title={t`Rename project`}
              onClick={() => setDraft(name)}
            >
              <Icon name="pencil" />
            </button>
          </>
        )}
      </h1>
      {problem !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {problem}
        </p>
      )}
    </>
  );
}

/** The first page of a project that has no files yet (start.html). */
export function Start({
  project,
  name,
  home,
}: {
  project: Project;
  /** What the project is called now. */
  name: string;
  home?: string | undefined;
}) {
  const { t } = useLingui();
  const files = useRequest("files.tree", {});
  const empty = files.data === undefined || files.data.entries.length === 0;
  // A project that has files is not a Start project (the same rule App follows when it opens).
  useEffect(() => {
    if (!empty) go("library");
  }, [empty]);
  return (
    <>
      <FilesPanel project={project} onRefresh={files.reload} />
      <main className="main" aria-label={t`Start`}>
        <div className="start">
          <div className="start-col">
            <header className="start-head">
              <ProjectName name={name} />
              <p className="meta">
                <Trans>
                  Empty project · <code>{shortPath(project.path, home)}</code>
                </Trans>
              </p>
            </header>
            <Ask />
            <section aria-labelledby="wf-title">
              <h2 className="block-title" id="wf-title">
                <Trans>Or begin with</Trans>
              </h2>
              <div className="wf-grid">
                {WORK.map(({ href, icon, name, about }) => (
                  <a className="wf" href={href} key={href}>
                    <Icon name={icon} />
                    <b>{t(name)}</b>
                    <span className="meta">{t(about)}</span>
                  </a>
                ))}
              </div>
            </section>
          </div>
        </div>
      </main>
    </>
  );
}

/** The side panel of an empty project: a new file, or files of the computer copied into the project folder. */
function FilesPanel({ project, onRefresh }: { project: Project; onRefresh(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const here = isDesktop();
  const why = t`Only the desktop application can copy files into the project.`;
  const add = async (dropped?: readonly File[]) => {
    setBusy(true);
    setProblem(undefined);
    try {
      const answer = await desktop(bridge).request(
        "files.add",
        dropped === undefined ? {} : { files: dropped },
      );
      if (answer === null) return;
      if (answer.refused.length === 0 && answer.added.length > 0) go("files");
      else if (answer.refused.length > 0) {
        const names = answer.refused.join(", ");
        setProblem(t`Not copied: ${names}. Folders and files that cannot be read stay out.`);
      }
    } catch (failure) {
      setProblem(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <aside className="sidepanel" aria-label={t`Files side panel`}>
      <div className="panel-head">
        <h2 className="panel-title">
          <Trans>Files</Trans>
        </h2>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label={t`New file`}
          title={t`New file`}
          onClick={goNewFile}
        >
          <Icon name="file-plus" />
        </button>
        <MenuButton
          label={t`More`}
          rows={[
            { label: t`Refresh`, icon: "refresh", run: onRefresh },
            {
              label: t`Open in the file manager`,
              icon: "folder-open",
              ...(here
                ? {
                    run: () =>
                      void desktop(bridge).request("shell.showFolder", { path: project.path }),
                  }
                : { reason: t`only the desktop application can` }),
            },
          ]}
        />
      </div>
      <div className="panel-body">
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the drop zone as a div with role="group". */}
        <div
          className="dropzone"
          role="group"
          aria-label={t`Drop zone`}
          onDragOver={(event) => {
            if (!here) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }}
          onDrop={(event) => {
            if (!here) return;
            event.preventDefault();
            const dropped = [...event.dataTransfer.files];
            if (dropped.length > 0 && !busy) void add(dropped);
          }}
        >
          <Icon name="upload" />
          <p>
            <Trans>Drop PDFs, data or a .bib file here</Trans>
          </p>
          <p className="meta">
            <Trans>They are copied into the project folder.</Trans>
          </p>
          <button
            className="btn btn-sm"
            type="button"
            disabled={busy}
            {...(here
              ? { onClick: () => void add() }
              : { "aria-disabled": true as const, title: why })}
          >
            <Trans>Choose files…</Trans>
          </button>
          {problem !== undefined && (
            <p className="field-error" role="alert">
              <Reason text={problem} />
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}

/** The question to the agent and the examples; with no model, the way to set one up. */
function Ask() {
  const { t } = useLingui();
  const bridge = useBridge();
  const agent = useAgentModel();
  const cannot = agent.state === "blocked" ? agent.why : undefined;
  const providers = useRequest("providers.list", {});
  const routing = useRequest("routing.get", { scope: "project" });
  const [text, setText] = useState("");
  const [discipline, setDiscipline] = useState("");
  const [problem, setProblem] = useState<string>();
  const attached = useAttached();
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const main = routing.data?.rows.find(({ kind }) => kind === "conversation");
  const ceiling: Level = routing.data?.ceiling.value ?? "high";
  const offered = levels.slice(0, levels.indexOf(ceiling) + 1);
  const ready = text.trim() !== "" && !sending && cannot === undefined;
  const disciplines = [...new Set(EXAMPLES.map((one) => t(one.discipline)))].sort((a, b) =>
    a.localeCompare(b),
  );

  /** What is chosen here is this project's, as in Settings › Agent and models. */
  const choose = async (change: {
    model?: { provider: string; id: string; family: string } | null;
    thinking?: Level;
  }) => {
    try {
      await bridge.request("routing.set", { scope: "project", kind: "conversation", ...change });
      setProblem(undefined);
    } catch (failure) {
      setProblem(messageOf(failure));
    }
    routing.reload();
  };
  const send = async () => {
    if (!ready) return;
    setSending(true);
    try {
      const { sessionId } = await bridge.request("agent.session.create", { kind: "research" });
      await bridge.request("agent.prompt", {
        sessionId,
        text,
        ...(attached.files.length === 0 ? {} : { files: [...attached.files] }),
      });
      chooseSession(sessionId);
      go("agent");
    } catch (failure) {
      setProblem(messageOf(failure));
      setSending(false);
    }
  };

  if (agent.state === "unknown") return null;
  if (agent.state === "none")
    return (
      <section aria-label={t`Ask the agent`}>
        <NeedsModel>
          <Trans>Everything below works without one.</Trans>
        </NeedsModel>
      </section>
    );
  return (
    <>
      <section aria-label={t`Ask the agent`}>
        <div className="ask" id="ask">
          <div className="ask-label">
            <Icon name="sparkle" />
            <Trans>Ask the agent</Trans>
          </div>
          <label className="sr-only" htmlFor="prompt">
            <Trans>What do you want to find out?</Trans>
          </label>
          <textarea
            className="textarea"
            id="prompt"
            ref={box}
            rows={2}
            placeholder={t`What do you want to find out?`}
            value={text}
            disabled={cannot !== undefined}
            onChange={({ target }) => setText(target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void send();
            }}
          />
          <AttachedList files={attached.files} onRemove={attached.remove} />
          <div className="ask-bar">
            <AttachButton attached={attached} className="btn btn-ghost btn-icon" />
            <label className="sr-only" htmlFor="model">
              <Trans>Model</Trans>
            </label>
            <ModelSelect
              id="model"
              value={main?.model.value ?? null}
              choices={choicesOf(providers.data?.providers ?? [])}
              empty={t`Choose a model`}
              onChoose={(model) => void choose({ model })}
            />
            <label className="sr-only" htmlFor="thinking">
              <Trans>Thinking level</Trans>
            </label>
            <select
              className="select"
              id="thinking"
              value={main?.thinking.value ?? "off"}
              onChange={({ target }) => {
                const thinking = levels.find((level) => level === target.value);
                if (thinking !== undefined) void choose({ thinking });
              }}
            >
              {offered.map((level) => (
                <option key={level} value={level}>
                  {t(THINKING[level])}
                </option>
              ))}
            </select>
            <button
              className="btn btn-primary btn-icon send"
              type="button"
              id="send"
              disabled={!ready}
              aria-label={t`Send message`}
              title={cannot ?? (ready ? t`Send (Enter)` : t`Write a question first`)}
              onClick={() => void send()}
            >
              <Icon name="arrow-up" />
            </button>
          </div>
        </div>
        {problem !== undefined && (
          <p className="field-error" role="alert">
            <Reason text={problem} />
          </p>
        )}
        <p className="promise" role={cannot === undefined ? undefined : "status"}>
          {cannot ?? (
            <Trans>The agent plans first and asks before it imports, edits or runs anything.</Trans>
          )}
        </p>
      </section>
      <section aria-labelledby="examples-title" id="try">
        <div className="ex-head">
          <h2 className="block-title" id="examples-title">
            <Trans>Or try one of these</Trans>
          </h2>
          <select
            className="select"
            id="discipline"
            aria-label={t`Discipline of the examples`}
            value={discipline}
            onChange={({ target }) => setDiscipline(target.value)}
          >
            <option value="">{t`All disciplines`}</option>
            {disciplines.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </div>
        <ul className="card examples">
          {EXAMPLES.map((one, at) => (
            <li
              key={one.question.id}
              hidden={discipline === "" ? at >= SHOWN : t(one.discipline) !== discipline}
            >
              <button
                className="suggest"
                type="button"
                onClick={() => {
                  setText(t(one.question));
                  box.current?.focus();
                }}
              >
                <Icon name={one.icon} />
                <span className="q">{t(one.question)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
