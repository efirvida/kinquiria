import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF, useSettingsPlace } from "../../route";
import { Memory } from "./Memory";
import {
  choicesOf,
  type Kind,
  keyOf,
  LEVELS,
  type Level,
  LevelSelect,
  type Model,
  ModelSelect,
  type WorkRow,
} from "./models";
import { Outside } from "./Outside";
import { type Asked, Providers } from "./Providers";
import { Advanced, Block, Over, PageHead, Row, Say } from "./page";
import { useSettings } from "./shared";
import { Usage } from "./Usage";
import { useWork } from "./useWork";
import { WorkTable } from "./WorkTable";

/** Settings › Agent and models (settings-models.html). */
export function Agent() {
  const { t, i18n } = useLingui();
  const bridge = useBridge();
  const { scope } = useSettings();
  const place = useSettingsPlace();
  const providers = useRequest("providers.list", {});
  const detected = useRequest("plugins.detect", {});
  const plugins = useRequest("plugins.list", {});
  const routing = useRequest("routing.get", { scope });
  const shared = useRequest("routing.get", { scope: "user" });
  // Plugins finish loading after the window opens; their providers arrive as an event.
  useEvent("providers.changed", providers.reload);
  const [asked, setAsked] = useState<Asked>();
  // The address of a dialog opens it, and the address goes back to that of the page when it is closed.
  useEffect(() => {
    if (place === "connect") setAsked({});
    if (place === "plugins") setAsked("find");
  }, [place]);
  const { problem, run } = useWork();

  const list = providers.data?.providers ?? [];
  const connected = list.some(({ status }) => status === "Connected");
  const choices = choicesOf(list);
  const rows = routing.data?.scope === scope ? routing.data.rows : [];
  const ceiling: Level = routing.data?.ceiling.value ?? "high";
  const rowOf = (kind: Kind) => rows.find((row) => row.kind === kind);
  const sharedOf = (kind: Kind) => shared.data?.rows.find((row) => row.kind === kind);
  const main = rowOf("conversation");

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
  const modelWord = (model: Model | null | undefined, none: string) =>
    model ? (choices.find((one) => keyOf(one) === keyOf(model))?.label ?? model.id) : none;
  const levelWord = (level: Level | null | undefined) =>
    level ? t(LEVELS[level]) : t`As each task needs`;

  return (
    <>
      <PageHead title={t`Agent and models`}>
        <Trans>
          Which services the agent uses, and which model does what. Changes apply to new work.
        </Trans>
      </PageHead>
      <Say bad>{problem ?? providers.error ?? routing.error}</Say>
      <Providers
        providers={list}
        detected={detected.data?.detected ?? []}
        plugins={plugins.data?.plugins ?? []}
        asked={asked}
        onAsk={(next) => {
          setAsked(next);
          if (next === undefined && place !== undefined)
            window.location.replace(HREF["settings-models"]);
        }}
        onChanged={refresh}
      />
      {connected && main !== undefined && (
        <Block id="model" title={t`The agent`}>
          <div className="card rows">
            <Row
              label={t`Model`}
              labelFor="model-main"
              note={<Trans>It talks with you, plans, and hands work over to helpers.</Trans>}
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
      {connected && rows.length > 0 && (
        <WorkTable
          rows={rows}
          shared={shared.data?.rows ?? []}
          choices={choices}
          ceiling={ceiling}
          onRoute={(change) => void route([change])}
          onUndo={undo}
          onCeiling={routing.reload}
        />
      )}
      {connected && <Usage />}
      <Outside />
      <Advanced page="models" hint={t`Memory`}>
        <Memory />
      </Advanced>
    </>
  );
}
