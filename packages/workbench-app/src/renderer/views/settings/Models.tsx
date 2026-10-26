// biome-ignore-all lint/a11y: the mockup draws these controls with ARIA roles on generic elements, and the parity gate pins that markup
import type { Methods } from "@gentle-science/workbench-server/protocol";
import { useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Unavailable, unavailable } from "../../ui/Unavailable";
import { ProviderRows } from "./Providers";
import { Head, levels, Section, useSettings } from "./shared";

type Row = Methods["routing.get"]["result"]["rows"][number];
type Model = NonNullable<Row["model"]["value"]>;
const descriptions = [
  "The agent you talk to; plans, hands work off and asks before it acts.",
  "Read-only search of the literature, the library and the ledger; returns pointers.",
  "Bounded extraction or computation on declared files; no verdict.",
  "Drafts synthesis from the ledger without adding new claims.",
  "Adversarial check of claims against sources, per dimension and revision.",
  "Read-only methodological assessment under a declared domain profile.",
  "Compares the independent reviews; maps agreements and disagreements, no verdict.",
  "Reads the code and the project to answer questions; changes nothing.",
  "Edits files and runs the tests in the sandbox, then fixes what fails.",
  "Checks the change against its task and the test results.",
  "Reads the change from several angles; reports findings and edits nothing.",
  "Two reviewers who do not see each other judge the change; their opinions are compared.",
];
const modelKey = (m: Model | null) => (m ? JSON.stringify([m.provider, m.id]) : "");
export function Models({ onProvidersChanged }: { onProvidersChanged(): void }) {
  const bridge = useBridge();
  const { scope, busy: settingsBusy, set } = useSettings();
  const request = useRequest("routing.get", { scope });
  const providers = useRequest("providers.list", {});
  // Plugins finish loading after the window opens; their providers arrive as an event.
  useEvent("providers.changed", () => providers.reload());
  const [code, setCode] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const connected = providers.data?.providers.some((p) => p.status === "Connected") === true;
  const models = (providers.data?.providers ?? [])
    .filter((p) => p.status === "Connected")
    .flatMap((p) => p.models.map((m) => ({ ...m, provider: p.id, providerName: p.name })));
  const providerNames = new Map((providers.data?.providers ?? []).map((p) => [p.id, p.name]));
  const rows = request.data?.scope === scope ? request.data.rows : [];
  const ceiling = request.data?.ceiling.value ?? "high";
  const update = async (
    kind: Row["kind"],
    change: Omit<Methods["routing.set"]["params"], "scope" | "kind">,
  ) => {
    setBusy(true);
    try {
      await bridge.request("routing.set", { scope, kind, ...change });
      setError(undefined);
      request.reload();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const choose = (row: Row, second = false) => {
    const field = second ? row.secondModel : row.model;
    const selected = field.value;
    return (
      <>
        <select
          className="select"
          aria-label={`${second ? "Second reviewer model" : "Model"} for ${row.label.toLowerCase()}`}
          title={!connected ? "Not available: connect a provider to choose a model" : undefined}
          value={modelKey(selected)}
          disabled={!connected || busy || request.loading}
          onChange={(e) => {
            const found = models.find((m) => modelKey(m) === e.target.value);
            const model = found
              ? { provider: found.provider, id: found.id, family: found.family }
              : null;
            void update(row.kind, second ? { secondModel: model } : { model });
          }}
        >
          <option value="">
            {connected ? "Choose a model" : "Connect a provider to use the agent"}
          </option>
          {selected && !models.some((m) => modelKey(m) === modelKey(selected)) && (
            <option value={modelKey(selected)}>
              {selected.id} ({providerNames.get(selected.provider) ?? selected.provider}; not
              currently listed)
            </option>
          )}
          {models.map((m) => (
            <option key={modelKey(m)} value={modelKey(m)}>
              {m.name} ({m.providerName})
            </option>
          ))}
        </select>
        {field.overridden && (
          <span className="val-tag">
            <span className="tag tag-over">overridden</span>
          </span>
        )}
      </>
    );
  };
  return (
    <>
      <Head title="Models" locked>
        Which model each kind of work uses, how much it may think, and what that costs. Changes
        apply to new runs.
      </Head>
      {!connected && providers.data && (
        <div className="callout is-tight" role="status">
          <Icon name="plug" />
          <div className="grow">
            <p>
              <strong>Connect a provider to use the agent</strong>
            </p>
            <p className="meta">
              Everything else in the app still works: the library, files, manuscripts, notes,
              notebooks and the ledger. Only the agent needs a model.
            </p>
          </div>
          <a className="btn btn-primary btn-sm" href={HREF["settings-providers"]}>
            Connect a provider…
          </a>
        </div>
      )}
      <Section
        title="Providers"
        description="Where models come from. A key is typed by you and stored in an owner-only file; the agent never sees it. Models are read once when a provider is connected; testing a connection and refreshing models again run only when you press them."
        action={
          connected ? (
            <a className="btn btn-sm" href={HREF["settings-providers"]}>
              <Icon name="plus" />
              Connect a provider…
            </a>
          ) : undefined
        }
      >
        <ProviderRows
          providers={providers.data?.providers ?? []}
          onChanged={() => {
            providers.reload();
            onProvidersChanged();
          }}
        />
      </Section>
      {(error ?? request.error ?? providers.error) && (
        <p role="alert" className="notice is-error">
          {error ?? request.error ?? providers.error}
        </p>
      )}
      <Section
        title="Tasks"
        description="The agent hands each kind of work to the model you choose here. “May raise” says whether a task can raise its own thinking for one run, with a reason that is recorded."
      >
        <div className="tbl">
          <table className="table tall settings-routing" aria-label="Model and thinking per task">
            <colgroup>
              <col className="routing-task" />
              <col className="routing-model" />
              <col className="routing-thinking" />
              <col className="routing-raise" />
              <col className="routing-panel" />
              <col />
            </colgroup>
            <thead>
              <tr>
                {["Task", "Model", "Default thinking", "May raise", "Panel size", "Note"].map(
                  (h) => (
                    <th scope="col" key={h}>
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <RoutingRow
                  key={row.kind}
                  row={row}
                  index={i}
                  code={code}
                  setCode={setCode}
                  choose={choose}
                  connected={connected}
                  busy={busy || request.loading}
                  ceiling={ceiling}
                  update={update}
                />
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="Thinking ceiling">
        <div className="card">
          <div className="seg level-seg" role="group" aria-label="Thinking ceiling">
            {levels.map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={ceiling === l}
                disabled={settingsBusy || busy}
                onClick={async () => {
                  await set("thinkingCeiling", l);
                  request.reload();
                }}
              >
                {l}
              </button>
            ))}
          </div>
          <div className="card-body">
            <p className="meta note">
              No task can think above this level, whatever its own setting says. A task may raise
              its thinking for one run, with a reason that is recorded, but never above the ceiling
              and never below where it started. Levels above the ceiling are disabled in the table.{" "}
              <code className="mono">GS_MAX_THINKING</code>
            </p>
          </div>
        </div>
      </Section>
      <Section
        title="Blind panels"
        description="Verification, method review and independent code judgment can run as a panel whose members review without seeing each other. Members from different model families make different mistakes, so that is what we recommend."
      >
        <div className="card panel-rows">
          {rows
            .filter((r) =>
              ["verification", "method_review", "independent_code_review"].includes(r.kind),
            )
            .map((row) => (
              <div className="panel-row" key={row.kind}>
                <p className="row-title">{row.label} panel</p>
                <div>
                  <div className="members">
                    <span className="chip">{row.model.value?.id ?? "Not selected"}</span>
                    <span className="plus" aria-hidden="true">
                      +
                    </span>
                    <span className="chip">{row.secondModel.value?.id ?? "Not selected"}</span>
                  </div>
                  <p className="fam">
                    {row.model.value && row.secondModel.value
                      ? `${row.model.value.family === row.secondModel.value.family ? "1 model family" : "2 model families"}`
                      : "No panel configured"}
                  </p>
                </div>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  {...unavailable("The panel member editor has not been implemented")}
                >
                  Change members…
                </button>
                {row.warning && (
                  <p className="warn-note">
                    <Icon name="alert" />
                    <span>{row.warning}</span>
                  </p>
                )}
              </div>
            ))}
        </div>
      </Section>
      <Section title="Usage this month">
        <div className="card usage" role="table" aria-label="Tokens and cost per task">
          <div className="usage-row usage-head" role="row">
            <span role="columnheader">Task</span>
            <span className="bar" role="columnheader">
              <span className="sr-only">Share of tokens</span>
            </span>
            <span className="n" role="columnheader">
              Tokens
            </span>
            <span className="c" role="columnheader">
              Cost
            </span>
          </div>
          {[
            "Conversation",
            "Literature search",
            "Extraction",
            "Writing",
            "Verification (panel)",
            "Method review (panel)",
            "Comparison of reviews",
            "Code (all kinds)",
            "Total",
          ].map((label) => (
            <div className="usage-row" role="row" key={label}>
              <span role="cell">{label}</span>
              <span className="bar" role="cell" />
              <span className="n" role="cell">
                —
              </span>
              <span className="c" role="cell">
                —
              </span>
            </div>
          ))}
          <Unavailable title="Usage metering">
            No token counts or cost estimates have been recorded.
          </Unavailable>
        </div>
      </Section>
    </>
  );
}
function RoutingRow({
  row,
  index,
  code,
  setCode,
  choose,
  connected,
  busy,
  ceiling,
  update,
}: {
  row: Row;
  index: number;
  code: boolean;
  setCode(value: boolean): void;
  choose(row: Row, second?: boolean): React.ReactNode;
  connected: boolean;
  busy: boolean;
  ceiling: Row["thinking"]["value"];
  update(
    kind: Row["kind"],
    change: Omit<Methods["routing.set"]["params"], "scope" | "kind">,
  ): Promise<void>;
}) {
  return (
    <>
      {index === 7 && (
        <tr className="tool-group">
          <td colSpan={6} className="grp">
            <button
              className="group-toggle"
              type="button"
              aria-expanded={code}
              aria-controls="settings-code-exploration settings-code-writing settings-code-verification settings-code-review settings-independent-code-review"
              onClick={() => setCode(!code)}
            >
              <Icon name="chevron-down" size="sm" />
              Code
              <span className="meta">
                5 kinds of work, used by code sessions. Collapsed by default; open here.
              </span>
            </button>
          </td>
        </tr>
      )}
      <tr
        id={`settings-${row.kind.replaceAll("_", "-")}`}
        hidden={row.group === "Code" && !code}
        className={row.model.overridden || row.thinking.overridden ? "is-over" : undefined}
      >
        <td>
          <span className="cell-title">{row.label}</span>
          <span className="sub">{descriptions[index]}</span>
        </td>
        <td>{choose(row)}</td>
        <td>
          <select
            className="select"
            aria-label={`Thinking for ${row.label.toLowerCase()}`}
            title={
              !connected
                ? "Not available: connect a provider to configure task thinking"
                : undefined
            }
            value={row.thinking.value}
            disabled={!connected || busy}
            onChange={(e) =>
              void update(row.kind, { thinking: e.target.value as Row["thinking"]["value"] })
            }
          >
            {levels.map((l, i) => (
              <option key={l} value={l} disabled={i > levels.indexOf(ceiling)}>
                {l}
                {i > levels.indexOf(ceiling) ? " (above ceiling)" : ""}
              </option>
            ))}
          </select>
        </td>
        <td>
          {index === 0 ? (
            "—"
          ) : (
            <span className={[1, 6, 7].includes(index) ? "no-text" : "ok-text"}>
              <Icon name={[1, 6, 7].includes(index) ? "minus-circle" : "check"} />
              {[1, 6, 7].includes(index) ? "No" : "Yes"}
            </span>
          )}
        </td>
        <td>
          {[4, 5].includes(index) ? (
            <select
              className="select"
              aria-label={`Panel size for ${row.label.toLowerCase()}`}
              defaultValue="2"
              {...unavailable("Panel-size configuration has no server method")}
              disabled
            >
              <option value="1">1 (no panel)</option>
              <option value="2">panel of 2</option>
              <option value="3">panel of 3</option>
            </select>
          ) : index === 11 ? (
            "panel of 2"
          ) : (
            "—"
          )}
        </td>
        <td className="muted note">
          {
            [
              "Also set per message in the composer.",
              "No thinking raise: it only points.",
              "Runs shell commands in the sandbox.",
              "Default: Claude Sonnet 5.5, medium.",
              "Blind panel; members on the panel line below.",
              "Blind panel; members on the panel line below.",
              "Reads only the panel files.",
              "No thinking raise: it only reads.",
              "Runs commands in the sandbox.",
              "Default: Claude Sonnet 5.5.",
              "Findings only.",
              "Second reviewer on the panel line below.",
            ][index]
          }
          {(row.model.overridden || row.thinking.overridden) && (
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              onClick={() => void update(row.kind, { reset: true })}
            >
              Reset
            </button>
          )}
        </td>
      </tr>
    </>
  );
}
