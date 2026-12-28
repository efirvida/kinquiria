import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF, useSettingsPlace } from "../../route";
import { Icon } from "../../ui/Icon";
import { Memory } from "./Memory";
import {
  choicesOf,
  DIFFICULTIES,
  KINDS,
  type Kind,
  keyOf,
  LEVELS,
  type Level,
  LevelSelect,
  type Model,
  ModelSelect,
  SeveralDialog,
  type WorkRow,
} from "./models";
import { ProviderDialog, providerName } from "./ProviderDialog";
import { ProviderPlugins } from "./ProviderPlugins";
import { Advanced, Block, More, Over, PageHead, Row, Say, Subject } from "./page";
import { type Provider, useSettings } from "./shared";
import { Usage } from "./Usage";
import { useWork } from "./useWork";

function ProviderRow({
  provider,
  onEdit,
  onChanged,
}: {
  provider: Provider;
  onEdit(): void;
  onChanged(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean }>();
  const name = providerName(provider, t`on this computer`);
  const { modelCount, credential, authMethod, reason, baseUrl } = provider;
  const act = async (
    method: "providers.test" | "providers.refreshModels" | "providers.disconnect",
  ) => {
    setBusy(true);
    setSaid(undefined);
    try {
      const answer = await bridge.request(method, { id: provider.id });
      const count = answer.provider.modelCount;
      const good =
        method === "providers.refreshModels"
          ? plural(count, {
              one: "Refreshed now: # model.",
              other: "Refreshed now: # models.",
            })
          : t`Tested now: it works.`;
      setSaid(
        answer.status === "ok"
          ? { text: good, bad: false }
          : { text: answer.reason ?? t`The provider did not answer.`, bad: true },
      );
    } catch (error) {
      setSaid({ text: messageOf(error), bad: true });
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  const how =
    authMethod === "subscription"
      ? t`Signed in with your account`
      : credential.source === "environment"
        ? t`Key in ${credential.environment}`
        : credential.set
          ? t`Key saved`
          : baseUrl;
  const failed = provider.status === "Error";
  const models = plural(modelCount, { one: "# model", other: "# models" });
  return (
    <li>
      <div className="grow">
        <p className="row-title">{name}</p>
        <p className="meta">
          {failed ? (
            <span className="warn-line">
              <Icon name="alert" />
              <span>
                {authMethod === "local" && baseUrl ? (
                  <Trans>It does not answer at {baseUrl.replace(/^https?:\/\/|\/$/g, "")}.</Trans>
                ) : (
                  (reason ?? <Trans>It does not answer.</Trans>)
                )}{" "}
                {modelCount > 0 &&
                  plural(modelCount, {
                    one: "Its model cannot be used now.",
                    other: "Its # models cannot be used now.",
                  })}
              </span>
            </span>
          ) : provider.status === "Checking" ? (
            <Trans>Asking the provider…</Trans>
          ) : (
            [how, models].filter(Boolean).join(" · ")
          )}
        </p>
        {!(failed && said?.bad) && <Say bad={said?.bad ?? false}>{said?.text}</Say>}
      </div>
      <div className="acts">
        {failed && (
          <button
            className="btn btn-sm"
            type="button"
            disabled={busy}
            onClick={() => void act("providers.refreshModels")}
          >
            <Trans>Try again</Trans>
          </button>
        )}
        <More
          name={name}
          rows={() => [
            { label: t`Test the connection`, icon: "plug", run: () => void act("providers.test") },
            {
              label: t`Refresh the list of models`,
              icon: "refresh",
              run: () => void act("providers.refreshModels"),
            },
            { label: t`Edit…`, icon: "pencil", run: onEdit },
            "-",
            { label: t`Disconnect`, icon: "link-off", run: () => void act("providers.disconnect") },
          ]}
        />
      </div>
    </li>
  );
}

/** A program on this computer that can lend its account: Claude Code. */
function FoundRow({
  found,
  onChanged,
}: {
  found: Methods["plugins.detect"]["result"]["detected"][number];
  onChanged(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { busy, problem, run } = useWork();
  return (
    <li>
      <div className="grow">
        <p className="row-title">
          {found.name}{" "}
          <span className="tag">
            <Trans>Found on this computer</Trans>
          </span>
        </p>
        <p className="meta">
          <Trans>
            Uses the account you are signed in with there. Check that its terms allow your use.
          </Trans>
        </p>
        <Say bad>{problem}</Say>
      </div>
      <div className="acts">
        <button
          className="btn btn-sm"
          type="button"
          aria-label={t`Connect ${found.name}`}
          disabled={busy}
          onClick={() =>
            void run(() => bridge.request("plugins.install", { name: found.package })).then(
              onChanged,
            )
          }
        >
          <Trans>Connect</Trans>
        </button>
      </div>
    </li>
  );
}

/** Settings › Agent and models (settings-models.html). */
export function Agent() {
  const { t, i18n } = useLingui();
  const bridge = useBridge();
  const { scope, values, all, set } = useSettings();
  const place = useSettingsPlace();
  const providers = useRequest("providers.list", {});
  const detected = useRequest("plugins.detect", {});
  const plugins = useRequest("plugins.list", {});
  const routing = useRequest("routing.get", { scope });
  const shared = useRequest("routing.get", { scope: "user" });
  // Plugins finish loading after the window opens; their providers arrive as an event.
  useEvent("providers.changed", providers.reload);
  const [connecting, setConnecting] = useState<Provider | "new" | undefined>(
    place === "connect" ? "new" : undefined,
  );
  const [several, setSeveral] = useState<Kind>();
  const { problem, run } = useWork();

  const list = providers.data?.providers ?? [];
  const shown = list.filter(({ status }) => status !== "Not connected");
  const found = detected.data?.detected ?? [];
  const connected = list.some(({ status }) => status === "Connected");
  const choices = choicesOf(list);
  const rows = routing.data?.scope === scope ? routing.data.rows : [];
  const ceiling: Level = routing.data?.ceiling.value ?? "high";
  const rowOf = (kind: Kind) => rows.find((row) => row.kind === kind);
  const sharedOf = (kind: Kind) => shared.data?.rows.find((row) => row.kind === kind);
  const main = rowOf("conversation");
  const byDifficulty = rows.filter(({ kind }) => kind === "light" || kind === "hard");
  const work = rows.filter((row) => row.kind !== "conversation" && !byDifficulty.includes(row));
  const changed = [...work, ...byDifficulty]
    .flatMap(({ model, models, thinking }) => [model, models, thinking])
    .filter(({ overridden }) => overridden).length;

  const refresh = () => {
    providers.reload();
    detected.reload();
    plugins.reload();
  };
  const route = (changes: Omit<Methods["routing.set"]["params"], "scope">[]) =>
    run(async () => {
      for (const change of changes) await bridge.request("routing.set", { scope, ...change });
    }).then(() => {
      routing.reload();
      shared.reload();
    });
  /** Takes back one value of a kind of work; the others this project changed stay. */
  const undo = (row: WorkRow, field: "model" | "models" | "thinking") =>
    void route([
      { kind: row.kind, reset: true },
      ...(["model", "models", "thinking"] as const)
        .filter((other) => other !== field && row[other].overridden)
        .map((other) => ({ kind: row.kind, [other]: row[other].value })),
    ]);
  const same = t`Same as the agent`;
  const byTask = t`As each task needs`;
  const modelWord = (model: Model | null | undefined, none: string) =>
    model ? (choices.find((one) => keyOf(one) === keyOf(model))?.label ?? model.id) : none;
  const modelsWord = (models: readonly Model[] = []) =>
    models.length === 0
      ? same
      : new Intl.ListFormat(i18n.locale === "es" ? "es" : "en").format(
          models.map((model) => modelWord(model, "")),
        );
  const levelWord = (level: Level | null | undefined) =>
    level ? t(LEVELS[level]) : t`As each task needs`;
  const loaded = plugins.data?.plugins ?? [];
  const broken = loaded.filter(({ error }) => error !== undefined).length;
  const working = loaded.length - broken;

  return (
    <>
      <PageHead title={t`Agent and models`}>
        <Trans>
          Which services the agent uses, and which model does what. Changes apply to new work.
        </Trans>
      </PageHead>
      <div className="callout" role="status" hidden={providers.data === undefined || connected}>
        <Icon name="plug" />
        <div className="grow">
          <p>
            <strong>
              <Trans>Connect a provider to use the agent.</Trans>
            </strong>
          </p>
          <p className="meta">
            <Trans>
              Everything else works without one: library, files, notes, notebooks and claims.
            </Trans>
          </p>
        </div>
        <button
          className="btn btn-sm btn-primary"
          type="button"
          onClick={() => setConnecting("new")}
        >
          <Trans>Connect a provider…</Trans>
        </button>
      </div>
      <Say bad>{problem ?? providers.error ?? routing.error}</Say>
      {(shown.length > 0 || found.length > 0) && (
        <Block
          id="providers"
          title={t`Model providers`}
          shared
          action={
            connected && (
              <button className="btn btn-sm" type="button" onClick={() => setConnecting("new")}>
                <Icon name="plus" />
                <Trans>Connect a provider…</Trans>
              </button>
            )
          }
        >
          <ul className="rows card" aria-label={t`Model providers`}>
            {shown.map((provider) => (
              <ProviderRow
                key={provider.id}
                provider={provider}
                onEdit={() => setConnecting(provider)}
                onChanged={refresh}
              />
            ))}
            {found.map((one) => (
              <FoundRow key={one.id} found={one} onChanged={refresh} />
            ))}
          </ul>
        </Block>
      )}
      {connected && main !== undefined && (
        <Block id="model" title={t`The agent`}>
          <div className="card rows">
            <Row
              label={t`Model`}
              labelFor="model-main"
              note={
                <Trans>
                  For the conversation. Each kind of delegated work has its own, in{" "}
                  <em>Advanced</em>.
                </Trans>
              }
              below={
                main.model.overridden && (
                  <Over
                    label={t`Model`}
                    back={modelWord(sharedOf("conversation")?.model.value, t`Choose a model`)}
                    onBack={() => undo(main, "model")}
                  />
                )
              }
            >
              <ModelSelect
                id="model-main"
                value={main.model.value}
                choices={choices}
                empty={t`Choose a model`}
                onChoose={(model) => void route([{ kind: "conversation", model }])}
              />
            </Row>
            <Row
              label={t`Thinking`}
              labelFor="think-main"
              note={
                <Trans>
                  More thinking is slower and costs more. You can change it for one message where
                  you write it.
                </Trans>
              }
              below={
                main.thinking.overridden && (
                  <Over
                    label={t`Thinking`}
                    back={levelWord(sharedOf("conversation")?.thinking.value)}
                    onBack={() => undo(main, "thinking")}
                  />
                )
              }
            >
              <LevelSelect
                id="think-main"
                value={main.thinking.value}
                ceiling={ceiling}
                onChoose={(thinking) => void route([{ kind: "conversation", thinking }])}
              />
            </Row>
          </div>
        </Block>
      )}
      {connected && <Usage />}
      <Advanced
        page="models"
        hint={t`Models for each kind of work, plugins, memory`}
        names={["thinkingCeiling"]}
        changed={changed}
      >
        <Subject
          id="kinds"
          label={t`Models for each kind of work`}
          names={["thinkingCeiling"]}
          changed={changed}
        >
          <p className="meta">
            <Trans>
              What the agent uses when it hands work to a helper. It says how hard each task is: a
              light one thinks little, a hard one more. What you choose for a kind of work goes
              first.
            </Trans>
          </p>
          <div className="tbl">
            <table className="table is-wrap" aria-label={t`Model for each kind of work`}>
              <colgroup>
                <col />
                <col style={{ width: "250px" }} />
                <col style={{ width: "170px" }} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">
                    <Trans context="settings">Kind of work</Trans>
                  </th>
                  <th scope="col">
                    <Trans>Model</Trans>
                  </th>
                  <th scope="col">
                    <Trans>Thinking</Trans>
                  </th>
                </tr>
              </thead>
              <tbody>
                {work.map((row) => {
                  const kind = row.kind as keyof typeof KINDS;
                  const [name, inside, does] = KINDS[kind];
                  const many = kind === "reviewing" || kind === "judging";
                  const task = t(inside);
                  const models =
                    kind === "judging" ? row.models.value.slice(0, 1) : row.models.value;
                  return (
                    <tr key={kind} id={kind === "reviewing" ? "reviewers" : undefined}>
                      <td>
                        <span className="cell-title">{t(name)}</span>
                        <span className="cell-meta">{t(does)}</span>
                      </td>
                      <td>
                        {many ? (
                          <>
                            <span className="cell-meta">{modelsWord(models)}</span>
                            {models.length > 1 && row.warning !== undefined && (
                              <span className="warn-line">
                                <Icon name="alert" />
                                <Trans>
                                  They are from the same family and may miss the same things.
                                </Trans>
                              </span>
                            )}
                            <button
                              className="btn btn-sm"
                              type="button"
                              aria-label={t`Change the models for ${task}`}
                              disabled={!connected}
                              onClick={() => setSeveral(kind)}
                            >
                              <Trans>Change…</Trans>
                            </button>
                          </>
                        ) : (
                          <ModelSelect
                            aria-label={t`Model for ${task}`}
                            value={row.model.value}
                            choices={choices}
                            empty={byTask}
                            disabled={!connected}
                            onChoose={(model) => void route([{ kind, model }])}
                          />
                        )}
                        {(many ? row.models : row.model).overridden && (
                          <Over
                            short
                            label={t`Model for ${task}`}
                            back={
                              many
                                ? modelsWord(sharedOf(kind)?.models.value)
                                : modelWord(sharedOf(kind)?.model.value, byTask)
                            }
                            onBack={() => undo(row, many ? "models" : "model")}
                          />
                        )}
                      </td>
                      <td>
                        <LevelSelect
                          aria-label={t`Thinking for ${task}`}
                          value={row.thinking.value}
                          ceiling={ceiling}
                          same
                          disabled={!connected}
                          onChoose={(thinking) => void route([{ kind, thinking }])}
                        />
                        {row.thinking.overridden && (
                          <Over
                            short
                            label={t`Thinking for ${task}`}
                            back={levelWord(sharedOf(kind)?.thinking.value)}
                            onBack={() => undo(row, "thinking")}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="card rows" id="ceiling">
            {byDifficulty.map((row) => {
              const kind = row.kind as keyof typeof DIFFICULTIES;
              const [label, note] = DIFFICULTIES[kind];
              return (
                <Row
                  key={kind}
                  label={t(label)}
                  labelFor={`model-${kind}`}
                  note={t(note)}
                  below={
                    row.model.overridden && (
                      <Over
                        label={t(label)}
                        back={modelWord(sharedOf(kind)?.model.value, same)}
                        onBack={() => undo(row, "model")}
                      />
                    )
                  }
                >
                  <ModelSelect
                    id={`model-${kind}`}
                    value={row.model.value}
                    choices={choices}
                    empty={same}
                    disabled={!connected}
                    onChoose={(model) => void route([{ kind, model }])}
                  />
                </Row>
              );
            })}
            <Row
              label={t`Highest thinking level`}
              labelFor="ceil"
              note={<Trans>No work goes above it, whatever its own setting says.</Trans>}
              below={
                values.thinkingCeiling?.overridden && (
                  <Over
                    label={t`Highest thinking level`}
                    back={levelWord(all.thinkingCeiling?.value as Level | undefined)}
                    onBack={() => void set("thinkingCeiling").then(routing.reload)}
                  />
                )
              }
            >
              <LevelSelect
                id="ceil"
                value={ceiling}
                ceiling="max"
                onChoose={(level) =>
                  void set("thinkingCeiling", level ?? "high").then(routing.reload)
                }
              />
            </Row>
          </div>
        </Subject>
        <Subject
          id="plugins"
          label={t`Provider plugins`}
          hint={
            loaded.length === 0
              ? t`none`
              : broken === 0
                ? t`${working} installed`
                : t`${working} installed, ${broken} with an error`
          }
        >
          <ProviderPlugins plugins={loaded} onChanged={refresh} />
        </Subject>
        <Memory />
      </Advanced>
      {connecting !== undefined && list.length > 0 && (
        <ProviderDialog
          providers={list}
          edited={connecting === "new" ? undefined : connecting}
          onClose={() => {
            setConnecting(undefined);
            if (place === "connect") window.history.replaceState(null, "", HREF["settings-models"]);
          }}
          onChanged={refresh}
        />
      )}
      {several !== undefined && rowOf(several) !== undefined && (
        <SeveralDialog
          row={rowOf(several) as WorkRow}
          choices={choices}
          onSave={(models) => void route([{ kind: several, models }])}
          onClose={() => setSeveral(undefined)}
        />
      )}
    </>
  );
}
