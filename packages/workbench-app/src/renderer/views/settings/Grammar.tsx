// biome-ignore-all lint/a11y: the mockup draws these controls with ARIA roles on generic elements, and the parity gate pins that markup
import { useEffect, useId, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { unavailableBecause } from "../../ui/Unavailable";
import {
  type GrammarPage,
  grammarConfirmOf,
  grammarFetchingOf,
  grammarPageOf,
  type LtexStatus,
} from "./grammar-model";
import { failureOf, type ToolTask } from "./latex-model";
import {
  ConfirmCard,
  FailedCard,
  FetchingCard,
  fetching,
  OfflineCard,
  StatusTop,
} from "./tool-fetch";

/** A release the server could not list the languages of: the select and the fact say so, they do not guess. */
const NO_LANGUAGES = unavailableBecause(
  "this installation of LTeX+ did not list the languages it checks",
);
const NO_BUILD = unavailableBecause("this release of LTeX+ has no build for this computer");

/** g=installed: the version, where it is kept, its size measured, the language of the project and the removal. */
function Installed({
  page,
  headingRef,
  language,
  onLanguage,
  onRemove,
}: {
  page: Extract<GrammarPage, { state: "installed" }>;
  headingRef: React.Ref<HTMLHeadingElement>;
  /** The project's language (a LanguageTool code) and the person's choice of another. */
  language: string;
  onLanguage(code: string): void;
  onRemove(): void;
}) {
  const lang = useId();
  const listed = page.languages.length > 0;
  return (
    <div>
      <div className="card status-card">
        <StatusTop title={page.title} headingRef={headingRef} icon="pencil">
          <p className="st is-on">
            <Icon name="check-circle" />
            Installed, works without the network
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
            <dt>Size</dt>
            <dd className="tnum">{page.size}, with its Java runtime</dd>
          </div>
          <div>
            <dt>Languages</dt>
            <dd>
              {page.languageList ?? (
                <span className="muted" aria-disabled="true" title={NO_LANGUAGES}>
                  {NO_LANGUAGES}
                </span>
              )}
            </dd>
          </div>
        </dl>
      </div>
      <div className="card set-row lx-gap">
        <div>
          <p className="row-title">
            <label htmlFor={lang}>Language of this project’s manuscripts</label>
          </p>
          <p className="meta">
            Grammar and spelling are checked in this language. Saved in this project.
          </p>
        </div>
        <div className="ctl">
          <select
            className="select"
            id={lang}
            value={language}
            onChange={(event) => onLanguage(event.target.value)}
            {...(listed ? {} : { disabled: true, "aria-disabled": true, title: NO_LANGUAGES })}
          >
            {(listed && page.languages.some(({ code }) => code === language)
              ? page.languages
              : [...page.languages, { code: language, name: language }]
            ).map(({ code, name }) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="meta lx-gap">
        Findings are underlined in the manuscript and counted in the status bar. A word you add to
        the dictionary is saved in the project.
      </p>
      <ul className="rows card lx-gap" aria-label="LTeX+ maintenance">
        <li>
          <div className="grow">
            <p className="row-title">Remove LTeX+</p>
            <p className="meta">
              Deletes LTeX+ and its Java runtime from the app data folder, and frees {page.size}.
              Manuscripts are not touched; they are no longer checked.
            </p>
          </div>
          <div className="acts">
            <button className="btn btn-sm" type="button" onClick={onRemove}>
              <Icon name="trash" />
              Remove LTeX+
            </button>
          </div>
        </li>
      </ul>
    </div>
  );
}

/** g=none: LTeX+ is not installed; the one button asks for the confirmation. */
function NotInstalled({
  page,
  headingRef,
  onSetUp,
}: {
  page: Extract<GrammarPage, { state: "none" }>;
  headingRef: React.Ref<HTMLHeadingElement>;
  onSetUp(): void;
}) {
  const { offer } = page;
  return (
    <div>
      <div className="card status-card">
        <StatusTop
          title="LTeX+ is not installed"
          headingRef={headingRef}
          icon="pencil"
          action={
            offer === undefined ? (
              <button className="btn btn-main" type="button" aria-disabled="true" title={NO_BUILD}>
                <Icon name="download" />
                Set up LTeX+…
              </button>
            ) : (
              <button className="btn btn-main" type="button" onClick={onSetUp}>
                <Icon name="download" />
                Set up LTeX+…
              </button>
            )
          }
        >
          <p className="st is-off">
            <Icon name="circle-dashed" />
            Manuscripts are not checked
          </p>
        </StatusTop>
        <p className="meta lx-gap">
          {offer !== undefined && (
            <>
              Download about <span className="tnum">{offer.download}</span> · on disk{" "}
              {offer.onDisk === undefined ? (
                <span className="tnum">not estimated</span>
              ) : (
                <>
                  about <span className="tnum">{offer.onDisk}</span>
                </>
              )}
              .{" "}
            </>
          )}
          It includes the Java runtime it needs, and it works without the network after that.
        </p>
      </div>
    </div>
  );
}

/** Grammar and spelling (settings-latex.html, `g=`): what is installed, from `manuscript.ltex.status`, and the fetch of LTeX+. */
export function Grammar() {
  const bridge = useBridge();
  const initial = useRequest("manuscript.ltex.status", {});
  const listed = useRequest("tasks.list", {});
  const stored = useRequest("settings.get", { scope: "project" });
  const [chosen, setChosen] = useState<string>();
  const [report, setReport] = useState<LtexStatus>();
  const [confirming, setConfirming] = useState(false);
  const [task, setTask] = useState<ToolTask>();
  const [failure, setFailure] = useState<string>();
  const [focusHeading, setFocusHeading] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const current = report ?? initial.data;
  const page = current === undefined ? undefined : grammarPageOf(current);

  const look = async (): Promise<void> => {
    try {
      setReport(await bridge.request("manuscript.ltex.status", {}));
      setFailure(undefined);
    } catch (error) {
      setFailure(messageOf(error));
    }
  };
  // After a button changed the state, the keyboard and the screen reader start at the new state's heading.
  useEffect(() => {
    if (!focusHeading) return;
    heading.current?.focus();
    setFocusHeading(false);
  }, [focusHeading]);

  // A download that was running when the window was opened is still the section's state.
  useEffect(() => {
    const running = (listed.data?.tasks ?? []).find(
      (t): t is ToolTask =>
        t.kind === "managed_tool" &&
        t.tool === "ltex-plus" &&
        (t.state === "queued" || t.state === "running"),
    );
    if (running !== undefined) setTask((was) => was ?? running);
  }, [listed.data]);
  useEvent("task.updated", ({ task: next }) => {
    if (next.kind !== "managed_tool" || next.tool !== "ltex-plus") return;
    setTask((was) => (was !== undefined && was.id !== next.id && fetching(was) ? was : next));
    if (next.state === "done") {
      void look().then(() => {
        setTask(undefined);
        setConfirming(false);
        setFocusHeading(true);
      });
    } else if (next.state === "cancelled") {
      setTask(undefined);
      setConfirming(false);
      setFocusHeading(true);
    } else if (next.state === "failed") setFocusHeading(true);
  });

  const go = (asking: boolean) => {
    setConfirming(asking);
    setTask(undefined);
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
      const { taskId } = await bridge.request("manuscript.ltex.download", { consent: true });
      setTask((was) =>
        was !== undefined && was.id === taskId
          ? was
          : { id: taskId, kind: "managed_tool", owner: "app", state: "queued", tool: "ltex-plus" },
      );
      setFocusHeading(true);
    });
  const stop = () =>
    act(async () => {
      if (task !== undefined) await bridge.request("manuscript.ltex.cancel", { taskId: task.id });
    });
  const remove = () =>
    act(async () => {
      await bridge.request("manuscript.ltex.remove", {});
      await look();
      go(false);
    });

  const saved = stored.data?.values["manuscript.language"]?.value;
  const language = chosen ?? (typeof saved === "string" ? saved : "en-US");
  /** The language of the project's manuscripts, saved in the project; the open manuscripts are checked in it from their next check. */
  const chooseLanguage = (code: string) =>
    act(async () => {
      setChosen(code);
      try {
        await bridge.request("settings.set", {
          scope: "project",
          key: "manuscript.language",
          value: code,
        });
      } catch (error) {
        setChosen(undefined);
        throw error;
      }
    });

  const facts = current === undefined ? undefined : grammarConfirmOf(current);
  const failed = task?.state === "failed" ? failureOf(task) : undefined;
  const none = page?.state === "none";
  const idle = none && !fetching(task) && failed === undefined;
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
      {(failure ?? initial.error) !== undefined && (
        <p className="meta" role="alert">
          {failure ?? initial.error}
        </p>
      )}
      {page?.state === "installed" && (
        <Installed
          page={page}
          headingRef={heading}
          language={language}
          onLanguage={(code) => void chooseLanguage(code)}
          onRemove={() => void remove()}
        />
      )}
      {none && fetching(task) && task !== undefined && (
        <FetchingCard
          title="Downloading LTeX+"
          label="LTeX+ download"
          view={grammarFetchingOf(task)}
          headingRef={heading}
          onCancel={() => void stop()}
        />
      )}
      {none && failed?.kind === "failed" && (
        <FailedCard
          title="LTeX+ could not be downloaded"
          reason={failed.reason}
          closing="Nothing was installed, and the part that was downloaded is deleted. Manuscripts are not checked until LTeX+ is installed."
          other="Not now"
          headingRef={heading}
          onRetry={() => void start()}
          onOther={() => go(false)}
        />
      )}
      {none && failed?.kind === "offline" && (
        <OfflineCard
          host={failed.host}
          tool="LTeX+"
          other="Not now"
          headingRef={heading}
          onRetry={() => void start()}
          onOther={() => go(false)}
        >
          <p className="meta">
            Writing is not affected: manuscripts open, edit and save as usual. They are not checked
            for grammar and spelling until LTeX+ is installed.
          </p>
        </OfflineCard>
      )}
      {idle && confirming && facts !== undefined && (
        <ConfirmCard
          title="Download and set up LTeX+?"
          facts={facts}
          headingRef={heading}
          confirmLabel="Download LTeX+"
          onCancel={() => go(false)}
          onConfirm={() => void start()}
        >
          <p className="meta lx-gap">
            The download includes the Java runtime LTeX+ needs, so you do not have to install Java.
            After it, LTeX+ runs on this computer without the network, and none of your text is sent
            anywhere. It installs without administrator rights.
          </p>
        </ConfirmCard>
      )}
      {idle && !(confirming && facts !== undefined) && page.state === "none" && (
        <NotInstalled page={page} headingRef={heading} onSetUp={() => go(true)} />
      )}
    </section>
  );
}
