import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { Command } from "../../ui/Command";
import { Icon } from "../../ui/Icon";
import { panelId, Tabs, tabId } from "../../ui/Tabs";
import {
  type Build,
  logOf,
  type Part,
  type Problem,
  problemsBefore,
  problemsOf,
  remedyOf,
  stateOf,
} from "./build";
import type { BeforeBuild } from "./LacksNotice";

export type PanelTab = "build" | "writing" | "log";

/** What is wrong with the writing, one line per finding: where, the words, and what to write instead. */
export interface WritingRow {
  readonly key: string;
  readonly where: string;
  readonly line: number;
  readonly words: string;
  /** The replacement the checker offers first; without one, what it says is shown. */
  readonly fix?: string | undefined;
  readonly message: string;
}

const Parts = ({ parts }: { parts: readonly Part[] }) =>
  parts.map((part, at) =>
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one sentence never move.
    typeof part === "string" ? <span key={at}>{part}</span> : <code key={at}>{part.code}</code>,
  );

const LOOK = { "x-circle": "is-bad", alert: "is-warn", info: "is-quiet" } as const;

/** The panel under the text: the problems of the build, those of the writing, and the end of the log (files-manuscript.html #failed). */
export function ProblemsPanel({
  tab,
  build,
  before,
  root,
  conflict,
  pages,
  writing,
  onTab,
  onAgain,
  onClose,
  onGo,
  onLine,
}: {
  tab: PanelTab;
  build: Build;
  /** What is known to stop a build before one is made. */
  before?: BeforeBuild | undefined;
  root: string;
  conflict?: string | undefined;
  pages?: number | undefined;
  writing: readonly WritingRow[];
  onTab(tab: PanelTab): void;
  onAgain(): void;
  onClose(): void;
  /** Goes to the place of a problem of the build, which may be in another file. */
  onGo(place: NonNullable<Problem["place"]>): void;
  onLine(line: number): void;
}) {
  const { t } = useLingui();
  const body = useRef<HTMLDivElement>(null);
  const [whole, setWhole] = useState(false);
  const { result } = build;
  // biome-ignore lint/correctness/useExhaustiveDependencies: another log starts at its end.
  useEffect(() => setWhole(false), [result]);
  const problems = [
    ...(before === undefined ? [] : problemsBefore(result, root, before)),
    ...problemsOf(result, root),
  ];
  const remedy = remedyOf(result, before);
  const log = logOf(result);
  const said = stateOf(build, {
    ...(conflict === undefined ? {} : { conflict }),
    ...(pages === undefined ? {} : { pages }),
  }).said;
  const names = { build: t`Build`, writing: t`Writing`, log: t`Log` };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape is heard from whatever has the focus in the panel.
    <section
      className="fx-panel"
      aria-label={t`Problems`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="tabbar">
        <Tabs<PanelTab>
          prefix="problems"
          label={t`Problems`}
          look="flat"
          selected={tab}
          onSelect={onTab}
          tabs={[
            {
              id: "build",
              label: names.build,
              count: problems.filter(({ icon }) => icon !== "info").length,
            },
            { id: "writing", label: names.writing, count: writing.length },
            { id: "log", label: names.log },
          ]}
        />
        <div className="tabbar-end">
          {tab !== "writing" && (
            <button className="btn btn-sm btn-ghost" type="button" onClick={onAgain}>
              <Icon name="hammer" />
              <Trans>Build again</Trans>
            </button>
          )}
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label={t`Close the panel`}
            title={t`Close`}
            onClick={onClose}
          >
            <Icon name="x" />
          </button>
        </div>
      </div>
      <div
        className="fx-panel-body"
        role="tabpanel"
        id={panelId("problems", tab)}
        aria-labelledby={tabId("problems", tab)}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a long list scrolls, so the keyboard has to reach it.
        tabIndex={0}
        ref={body}
      >
        {tab === "log" ? (
          log === undefined ? (
            <p>
              <Trans>No build has run in this session, so there is no log.</Trans>
            </p>
          ) : (
            <>
              <p className="meta">
                {whole ? (
                  log.cut ? (
                    <Trans>The last 256 KiB of the log. What came before was not kept.</Trans>
                  ) : (
                    <Trans>The whole log.</Trans>
                  )
                ) : (
                  <Trans>The end of the log.</Trans>
                )}{" "}
                {!whole && log.tail !== log.text && (
                  <button
                    className="btn btn-ghost btn-sm"
                    type="button"
                    onClick={() => {
                      setWhole(true);
                      body.current?.focus();
                    }}
                  >
                    <Trans>Open the whole log</Trans>
                  </button>
                )}
              </p>
              <pre>{whole ? log.text : log.tail}</pre>
            </>
          )
        ) : tab === "writing" ? (
          writing.length === 0 ? (
            <p>
              <Trans>No problems found.</Trans>
            </p>
          ) : (
            <ul>
              {writing.map(({ key, where, line, words, fix, message }) => (
                <li key={key}>
                  <button className="fx-row" type="button" onClick={() => onLine(line)}>
                    <Icon name="alert" className="is-warn" />
                    <span className="where">{where}</span>
                    <span title={message}>
                      {fix === undefined ? (
                        <>
                          “{words}”: {message}
                        </>
                      ) : (
                        <Trans>
                          “{words}”: write <mark>{fix}</mark>
                        </Trans>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : (
          <>
            <p className="meta">{said}</p>
            {problems.length > 0 ? (
              <ul>
                {problems.map(({ icon, place, where, parts }, at) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a log may say the same thing twice, and the list is replaced whole.
                  <li key={at}>
                    <button
                      className="fx-row"
                      type="button"
                      onClick={() => (place === undefined ? onTab("log") : onGo(place))}
                    >
                      <Icon name={icon} className={LOOK[icon]} />
                      <span className="where">{where}</span>
                      <span>
                        <Parts parts={parts} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : result.state === "failed" && build.phase !== "building" ? (
              <p>
                <Trans>
                  No line of the text was named. The end of the log says where it stopped.
                </Trans>
              </p>
            ) : (
              result.state === "built" && (
                <p>
                  <Trans>No problems found.</Trans>
                </p>
              )
            )}
            {remedy !== undefined && (
              <>
                <p className="meta">{remedy.text}</p>
                <Command line={remedy.line} />
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
