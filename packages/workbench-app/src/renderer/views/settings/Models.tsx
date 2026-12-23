// biome-ignore-all lint/a11y: the mockup draws these controls with ARIA roles on generic elements, and the parity gate pins that markup
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Unavailable, unavailable } from "../../ui/Unavailable";
import { ProviderRows } from "./Providers";
import { Head, levels, Section, useSettings } from "./shared";

type Row = Methods["routing.get"]["result"]["rows"][number];
type Model = NonNullable<Row["model"]["value"]>;
const descriptions: Record<Row["kind"], string> = {
  conversation: "The agent you talk to; plans, hands work off and asks before it acts.",
  searching: "Finds sources; changes nothing",
  reading: "Takes data out of papers and files; runs nothing",
  analysis: "Writes and runs calculations and scripts",
  writing: "Drafts and rewrites text",
  reviewing: "Reads claims, data or a manuscript as a specialist",
  judging: "Weighs what the reviewers still dispute",
};
const SAME = "Same as the agent";
/** As many reviewers as a panel takes (ADR-0079). */
const MOST = 5;
const modelKey = (m: Model | null) => (m ? JSON.stringify([m.provider, m.id]) : "");
export function Models({ onProvidersChanged }: { onProvidersChanged(): void }) {
  const bridge = useBridge();
  const { scope, busy: settingsBusy, set } = useSettings();
  const request = useRequest("routing.get", { scope });
  const providers = useRequest("providers.list", {});
  // Plugins finish loading after the window opens; their providers arrive as an event.
  useEvent("providers.changed", () => providers.reload());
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
  const choose = (row: Row) => {
    const field = row.model;
    const selected = field.value;
    return (
      <>
        <select
          className="select"
          aria-label={`Model for ${row.label.toLowerCase()}`}
          title={!connected ? "Not available: connect a provider to choose a model" : undefined}
          value={modelKey(selected)}
          disabled={!connected || busy || request.loading}
          onChange={(e) => {
            const found = models.find((m) => modelKey(m) === e.target.value);
            const model = found
              ? { provider: found.provider, id: found.id, family: found.family }
              : null;
            void update(row.kind, { model });
          }}
        >
          <option value="">
            {!connected
              ? "Connect a provider to use the agent"
              : row.kind === "conversation"
                ? "Choose a model"
                : SAME}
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
  /** The models that review or judge, each on its own. */
  const several = (row: Row) => {
    const chosen = row.models.value;
    const name = row.label.toLowerCase();
    const nameOf = (one: (typeof chosen)[number]) =>
      models.find((m) => modelKey(m) === modelKey(one))?.name ?? one.id;
    return (
      <details>
        <summary>
          {chosen.length === 0 ? SAME : chosen.map(nameOf).join(", ")}
          {row.models.overridden && <span className="tag tag-over">overridden</span>}
        </summary>
        <div role="group" aria-label={`Models for ${name}`}>
          {models.map((m) => {
            const on = chosen.some((one) => modelKey(one) === modelKey(m));
            const one = { provider: m.provider, id: m.id, family: m.family };
            return (
              <div key={modelKey(m)}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={busy || request.loading || (!on && chosen.length >= MOST)}
                    onChange={() =>
                      void update(row.kind, {
                        models: on
                          ? chosen.filter((other) => modelKey(other) !== modelKey(m))
                          : [...chosen, one],
                      })
                    }
                  />{" "}
                  {m.name} ({m.providerName})
                </label>
              </div>
            );
          })}
        </div>
        {row.warning !== undefined && <p className="warn-note">{row.warning}</p>}
      </details>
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
        description="What the agent uses when it hands work to a helper. Until you change them, all use the agent’s model."
      >
        <div className="tbl">
          <table className="table tall settings-routing" aria-label="Model and thinking per task">
            <colgroup>
              <col className="routing-task" />
              <col className="routing-model" />
              <col className="routing-thinking" />
              <col />
            </colgroup>
            <thead>
              <tr>
                {["Kind of work", "Model", "Thinking", "Note"].map((h) => (
                  <th scope="col" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <RoutingRow
                  key={row.kind}
                  row={row}
                  choose={["reviewing", "judging"].includes(row.kind) ? several : choose}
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
            "Searching",
            "Reading",
            "Analysis",
            "Writing",
            "Reviewing",
            "Judging",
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
  choose,
  connected,
  busy,
  ceiling,
  update,
}: {
  row: Row;
  choose(row: Row): React.ReactNode;
  connected: boolean;
  busy: boolean;
  ceiling: NonNullable<Row["thinking"]["value"]>;
  update(
    kind: Row["kind"],
    change: Omit<Methods["routing.set"]["params"], "scope" | "kind">,
  ): Promise<void>;
}) {
  const over = row.model.overridden || row.models.overridden || row.thinking.overridden;
  return (
    <tr id={`settings-${row.kind}`} className={over ? "is-over" : undefined}>
      <td>
        <span className="cell-title">{row.label}</span>
        <span className="sub">{descriptions[row.kind]}</span>
      </td>
      <td>{choose(row)}</td>
      <td>
        <select
          className="select"
          aria-label={`Thinking for ${row.label.toLowerCase()}`}
          title={
            !connected ? "Not available: connect a provider to configure task thinking" : undefined
          }
          value={row.thinking.value ?? ""}
          disabled={!connected || busy}
          onChange={(e) => {
            const value = levels.find((level) => level === e.target.value) ?? null;
            void update(row.kind, { thinking: value });
          }}
        >
          {row.kind !== "conversation" && <option value="">{SAME}</option>}
          {levels.map((l, i) => (
            <option key={l} value={l} disabled={i > levels.indexOf(ceiling)}>
              {l}
              {i > levels.indexOf(ceiling) ? " (above ceiling)" : ""}
            </option>
          ))}
        </select>
      </td>
      <td className="muted">
        {row.kind === "conversation" && "Also set per message in the composer."}
        {over && (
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
  );
}
