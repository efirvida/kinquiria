import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { formatDuration, parseDuration } from "./notebook-settings";
import { Section, type SettingValue, useSettings } from "./shared";

const rows = [
  [
    "notebook.idleSeconds",
    "kern-idle",
    "Stop an idle kernel after",
    "From 1 min to 6 h. The notebook says so when it stops, and the next run starts a fresh namespace.",
    "min",
  ],
  [
    "notebook.cellSeconds",
    "kern-cell",
    "Time limit for a cell",
    "From 10 s to 24 h. The cell is interrupted first; what it printed is kept.",
    "min",
  ],
  [
    "notebook.jobDeadlineSeconds",
    "kern-job",
    "Default deadline for a job",
    "Up to 72 h. Each job can set its own when it starts.",
    "h",
  ],
  [
    "notebook.jobGraceSeconds",
    "kern-grace",
    "Grace before a job is stopped",
    "Time a job has to finish and keep its outputs.",
    "s",
  ],
] as const;

/** Stored by `settings.set`; the server refuses a value outside its range and says the range. Applying them is a later slice. */
export function NotebookKernel() {
  const bridge = useBridge();
  const { scope, values } = useSettings();
  const [written, setWritten] = useState<{
    scope: string;
    values: typeof values;
  }>();
  const [problems, setProblems] = useState<Record<string, string>>({});
  const current = written?.scope === scope ? { ...values, ...written.values } : values;
  const problem = (key: string, text: string | undefined) =>
    setProblems((all) => {
      const { [key]: _gone, ...rest } = all;
      return text === undefined ? rest : { ...rest, [key]: text };
    });
  const commit = async (
    key: string,
    unit: "s" | "min" | "h",
    text: string,
    stored: SettingValue | undefined,
  ) => {
    const parsed = parseDuration(text, unit);
    if ("problem" in parsed) return problem(key, parsed.problem);
    if (parsed.seconds === stored) return problem(key, undefined);
    try {
      const result = await bridge.request("settings.set", { scope, key, value: parsed.seconds });
      setWritten({ scope, values: result.values });
      problem(key, undefined);
    } catch (error) {
      problem(key, messageOf(error));
    }
  };
  return (
    <Section
      title="Notebook kernel"
      description="A value outside its range is refused with the reason, never changed silently. These apply to this project."
    >
      <ul className="rows card" aria-label="Notebook kernel">
        {rows.map(([key, id, title, description, unit]) => {
          const stored = current[key]?.value;
          const shown =
            typeof stored === "number" ? formatDuration(stored, unit) : { text: "", unit };
          return (
            <li key={key}>
              <span className="tile">
                <Icon name="clock" />
              </span>
              <div className="grow">
                <p className="row-title">
                  {title}
                  {current[key]?.overridden && <span className="tag tag-over">overridden</span>}
                </p>
                <p className="meta">{description}</p>
                {problems[key] !== undefined && (
                  <p className="meta" id={`${id}-problem`} role="alert">
                    {problems[key]}
                  </p>
                )}
              </div>
              <div className="ctl">
                <label className="sr-only" htmlFor={id}>
                  {title}
                </label>
                <input
                  className="input input-num"
                  style={{ width: 72, textAlign: "right", fontVariantNumeric: "tabular-nums" }}
                  id={id}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  key={`${scope}:${key}:${stored}`}
                  defaultValue={shown.text}
                  disabled={stored === undefined}
                  aria-invalid={problems[key] !== undefined}
                  aria-describedby={problems[key] !== undefined ? `${id}-problem` : undefined}
                  onChange={() => problems[key] !== undefined && problem(key, undefined)}
                  onBlur={(event) => void commit(key, shown.unit, event.target.value, stored)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                />{" "}
                <span className="meta">{shown.unit}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
