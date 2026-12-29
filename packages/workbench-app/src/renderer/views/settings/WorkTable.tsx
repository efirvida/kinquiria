import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { Icon } from "../../ui/Icon";
import {
  type Choice,
  KINDS,
  type Kind,
  keyOf,
  LEVELS,
  type Level,
  LevelSelect,
  type Model,
  ModelsDialog,
  type WorkRow,
} from "./models";
import { Block, Over, Row } from "./page";
import { useSettings } from "./shared";

/** Which models each kind of work that the agent hands over may use, and how much it thinks (ADR-0110). */
export function WorkTable({
  rows,
  shared,
  choices,
  ceiling,
  onRoute,
  onUndo,
  onCeiling,
}: {
  rows: readonly WorkRow[];
  /** The same rows, as they are for all projects. */
  shared: readonly WorkRow[];
  choices: readonly Choice[];
  ceiling: Level;
  onRoute(change: Omit<Methods["routing.set"]["params"], "scope">): void;
  onUndo(row: WorkRow, field: "models" | "thinking"): void;
  onCeiling(): void;
}) {
  const { t, i18n } = useLingui();
  const { values, all, set } = useSettings();
  const [picking, setPicking] = useState<Kind>();
  const picked = rows.find(({ kind }) => kind === picking);
  const levelWord = (level: Level | null | undefined) =>
    level ? t(LEVELS[level]) : t`As each task needs`;
  // Who reviews and who judges are chosen for that, and never fall to "any work".
  const modelsWord = (kind: keyof typeof KINDS, models: readonly Model[] = []) =>
    models.length > 0
      ? new Intl.ListFormat(i18n.locale).format(
          models.map(
            (model) =>
              choices.find((one) => keyOf(one) === keyOf(model))?.label ??
              t`${model.id} (not available now)`,
          ),
        )
      : kind === "any" || kind === "reviewing" || kind === "judging"
        ? t`Same as the agent`
        : t`As any work`;
  return (
    <Block
      id="kinds"
      title={t`The work it hands over`}
      note={
        <Trans>
          Mark the models that may be used for each kind of work. With several, the agent takes for
          each task the one it needs: a small one for what is easy, the best one for what is hard.
        </Trans>
      }
    >
      <div className="tbl">
        <table className="table is-wrap" aria-label={t`Models for each kind of work`}>
          <colgroup>
            <col />
            <col style={{ width: "300px" }} />
            <col style={{ width: "180px" }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                <Trans context="settings">Kind of work</Trans>
              </th>
              <th scope="col">
                <Trans>Models it may use</Trans>
              </th>
              <th scope="col">
                <Trans>Thinking</Trans>
              </th>
            </tr>
          </thead>
          <tbody>
            {(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((kind) => {
              const row = rows.find((one) => one.kind === kind);
              if (row === undefined) return null;
              const before = shared.find((one) => one.kind === kind);
              const [name, inside, does] = KINDS[kind];
              const task = t(inside);
              const models = modelsWord(kind, row.models.value);
              return (
                <tr key={kind} id={`kind-${kind}`}>
                  <td>
                    <span className="cell-title">{t(name)}</span>
                    <span className="cell-meta">{t(does)}</span>
                  </td>
                  <td>
                    <button
                      className="select models-pick"
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={t`Models for ${task}: ${models}`}
                      onClick={() => setPicking(kind)}
                    >
                      <span>{models}</span>
                      <Icon name="chevron-down" />
                    </button>
                    {row.models.overridden && (
                      <Over
                        short
                        label={t`Models for ${task}`}
                        back={modelsWord(kind, before?.models.value)}
                        onBack={() => onUndo(row, "models")}
                      />
                    )}
                  </td>
                  <td>
                    <LevelSelect
                      aria-label={t`Thinking for ${task}`}
                      value={row.thinking.value}
                      ceiling={ceiling}
                      same
                      onChoose={(thinking) => onRoute({ kind, thinking })}
                    />
                    {row.thinking.overridden && (
                      <Over
                        short
                        label={t`Thinking for ${task}`}
                        back={levelWord(before?.thinking.value)}
                        onBack={() => onUndo(row, "thinking")}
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
        <Row
          label={t`Highest thinking level`}
          labelFor="ceil"
          note={<Trans>No work goes above it, whatever its own setting says.</Trans>}
          below={
            values.thinkingCeiling?.overridden && (
              <Over
                label={t`Highest thinking level`}
                back={levelWord(all.thinkingCeiling?.value as Level | undefined)}
                onBack={() => void set("thinkingCeiling").then(onCeiling)}
              />
            )
          }
        >
          <LevelSelect
            id="ceil"
            value={ceiling}
            ceiling="max"
            onChoose={(level) => void set("thinkingCeiling", level ?? "high").then(onCeiling)}
          />
        </Row>
      </div>
      {picked !== undefined && (
        <ModelsDialog
          row={picked}
          choices={choices}
          onSave={(models) => onRoute({ kind: picked.kind, models })}
          onClose={() => setPicking(undefined)}
        />
      )}
    </Block>
  );
}
