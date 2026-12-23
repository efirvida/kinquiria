import { settleText } from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { StdinField } from "../analysis/StdinField";
import { longText } from "../notebook/longtext";
import { Ansi, Bundle, ErrorOutput } from "../notebook/Outputs";
import { duration } from "../notebook/runrecord";
import { baseName } from "../notebook/types";
import { clock } from "../notebook/when";
import type { Entry, Output } from "./consoles";
import { failingLine } from "./failure";

const textOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : Array.isArray(value) ? value.join("") : undefined;

/** What the code printed. A figure is in Results: here is the line Python writes for it. */
function Printed({
  entry,
  output,
  path,
  lineCount,
  environment,
  onGoTo,
  onFix,
}: {
  entry: Entry;
  output: Output;
  path: string;
  lineCount: number;
  environment: string | undefined;
  onGoTo(place: { path: string; line: number }): void;
  onFix(entry: Entry): void;
}) {
  const { t } = useLingui();
  if (output.output_type === "error") {
    const place = failingLine(entry, output.traceback, path);
    const name = baseName(place?.path ?? "");
    return (
      <div className="an-error">
        <ErrorOutput
          output={output}
          line={place?.line}
          where={place === undefined ? undefined : t`at line ${place.line} of ${name}`}
          blocked={
            place?.path === path && place.line > lineCount
              ? t`The file changed since this run`
              : undefined
          }
          environment={environment}
          onGoTo={() => place !== undefined && onGoTo(place)}
          onFix={() => onFix(entry)}
        />
      </div>
    );
  }
  const stream = output.output_type === "stream";
  const text = stream ? settleText(textOf(output.text) ?? "") : textOf(output.data["text/plain"]);
  if (text !== undefined)
    return (
      <pre className={stream && output.name === "stderr" ? "nb-stderr" : undefined}>
        <Ansi text={longText(text).text.replace(/\n$/, "")} />
      </pre>
    );
  if (
    stream ||
    output.data["image/png"] !== undefined ||
    output.data["image/svg+xml"] !== undefined
  )
    return null;
  return (
    <div className="an-error">
      <Bundle data={output.data} metadata={output.metadata} cell={0} />
    </div>
  );
}

/** What ran: the file, some of its lines, or what was typed; when, and how long it took. */
function Ran({ entry }: { entry: Entry }) {
  const { t } = useLingui();
  const { from, to } = entry;
  const name = baseName(entry.path ?? "");
  const at = clock(new Date(entry.at));
  const how =
    entry.status === "running"
      ? t`running`
      : entry.status === "cancelled"
        ? t`stopped`
        : entry.seconds === undefined
          ? undefined
          : duration(entry.seconds);
  return (
    <p className="an-run">
      <Icon name={entry.kind === "typed" ? "chevron-right" : "play"} size="sm" />
      {entry.kind === "typed" ? (
        <code>{entry.source}</code>
      ) : (
        <>
          {from === undefined || to === undefined
            ? name
            : from === to
              ? t`${name}, line ${from}`
              : t`${name}, lines ${from} to ${to}`}{" "}
          <span className="meta">{how === undefined ? at : `${at} · ${how}`}</span>
        </>
      )}
    </p>
  );
}

/**
 * The console under a script (analysis.html; ADR-0073 decision 4): what ran in it and what it printed, and a line to type Python in. The
 * arrows bring back what was typed before.
 */
export function Console({
  entries,
  path,
  lineCount,
  environment,
  blocked,
  onRun,
  onClear,
  onGoTo,
  onFix,
}: {
  /** The ones shown: what was cleared is not here. */
  entries: readonly Entry[];
  /** The script on the screen, and the lines it has now. */
  path: string;
  lineCount: number;
  environment: string | undefined;
  /** Why nothing can run, in words. */
  blocked: string | undefined;
  onRun(source: string): void;
  onClear(): void;
  onGoTo(place: { path: string; line: number }): void;
  onFix(entry: Entry): void;
}) {
  const { t } = useLingui();
  const [typed, setTyped] = useState("");
  /** How far back in what was typed the arrows are; 0 is the line being written, which is kept aside. */
  const back = useRef({ at: 0, draft: "" });
  const past = [
    ...new Set(entries.flatMap((e) => (e.kind === "typed" ? [e.source ?? ""] : [])).reverse()),
  ];
  const box = useRef<HTMLDivElement>(null);
  /** The person has scrolled up to read: what is printed next does not take them away. */
  const reading = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: what is printed is the trigger
  useLayoutEffect(() => {
    const out = box.current;
    if (out !== null && !reading.current) out.scrollTop = out.scrollHeight;
  }, [entries]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (typed.trim() === "" || blocked !== undefined) return;
    back.current = { at: 0, draft: "" };
    reading.current = false;
    onRun(typed);
    setTyped("");
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const by = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0;
    const to = back.current.at + by;
    if (by === 0 || to < 0 || to > past.length) return;
    event.preventDefault();
    if (back.current.at === 0) back.current.draft = typed;
    back.current.at = to;
    setTyped(to === 0 ? back.current.draft : (past[to - 1] ?? ""));
  };
  const asking = entries.find((entry) => entry.question !== undefined);
  return (
    <section className="an-console" aria-label={t`Console`}>
      <div className="an-chead">
        <h2 className="section-label">
          <Trans>Console</Trans>
        </h2>
        <span className="grow" />
        <button className="btn btn-ghost btn-sm" type="button" onClick={onClear}>
          <Trans>Clear</Trans>
        </button>
      </div>
      <div
        className="an-out"
        ref={box}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a box that scrolls must be reachable by keyboard
        tabIndex={0}
        role="log"
        aria-label={t`Console output`}
        onScroll={(event) => {
          const out = event.currentTarget;
          reading.current = out.scrollHeight - out.scrollTop - out.clientHeight > 24;
        }}
      >
        {entries.map((entry) => (
          <div key={entry.id}>
            <Ran entry={entry} />
            {entry.outputs.map((output, at) => (
              <Printed
                // biome-ignore lint/suspicious/noArrayIndexKey: outputs have no identity of their own; they only ever append or clear
                key={at}
                entry={entry}
                output={output}
                path={path}
                lineCount={lineCount}
                environment={environment}
                onGoTo={onGoTo}
                onFix={onFix}
              />
            ))}
          </div>
        ))}
        {asking?.question !== undefined && asking.runId !== undefined && (
          <div className="an-error">
            <StdinField runId={asking.runId} asked={asking.question} />
          </div>
        )}
      </div>
      <form onSubmit={submit}>
        <label className="an-in" title={blocked}>
          <Icon name="chevron-right" size="sm" />
          <span className="sr-only">
            <Trans>Type Python and press Enter</Trans>
          </span>
          <input
            type="text"
            placeholder={t`Type Python and press Enter`}
            spellCheck={false}
            autoComplete="off"
            value={typed}
            readOnly={blocked !== undefined}
            onChange={(event) => {
              back.current.at = 0;
              setTyped(event.target.value);
            }}
            onKeyDown={onKeyDown}
          />
        </label>
      </form>
    </section>
  );
}
