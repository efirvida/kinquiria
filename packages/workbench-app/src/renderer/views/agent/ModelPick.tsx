import { useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/MenuButton";
import type { ModelChoice, Models, Thinking } from "./useModels";

/** How long a model thinks, in words. */
export function useThinkingWords(): (level: Thinking) => string {
  const { t } = useLingui();
  return (level) =>
    ({
      off: t`off`,
      minimal: t`minimal`,
      low: t`low`,
      medium: t`medium`,
      high: t`high`,
      xhigh: t`very high`,
      max: t`maximum`,
    })[level];
}

export const LEVELS: readonly Thinking[] = ["off", "low", "medium", "high"];

/** "Sonnet 5.5 · low": the model that answers and how long it thinks, to change for this session. */
export function ModelPick({
  models,
  disabled,
  onChoose,
}: {
  models: Models;
  /** Why it cannot be changed now. */
  disabled: string | undefined;
  onChoose(choice: ModelChoice): void;
}) {
  const { t } = useLingui();
  const words = useThinkingWords();
  const { now, all, nameOf } = models;
  const levels =
    now === undefined || LEVELS.includes(now.thinking) ? LEVELS : [...LEVELS, now.thinking];
  const label = t`Model, and how long it thinks`;
  return (
    <MenuButton
      className="btn btn-ghost btn-sm model-pick"
      labelled={false}
      label={label}
      title={label}
      disabled={disabled}
      plain
      inline
      items={[
        ...all.map((model) => ({
          label: model.label,
          mark: "radio" as const,
          on: now?.model.id === model.id && now.model.provider === model.provider,
          run: () => {
            const { provider, id, family } = model;
            onChoose({ model: { provider, id, family }, thinking: now?.thinking ?? "medium" });
          },
        })),
        ...levels.map((level, at) => {
          const how = words(level);
          return {
            label: t`Thinks: ${how}`,
            mark: "radio" as const,
            before: at === 0,
            on: now?.thinking === level,
            ...(now === undefined
              ? { blocked: t`Choose a model first.` }
              : { run: () => onChoose({ model: now.model, thinking: level }) }),
          };
        }),
      ]}
    >
      <span>
        {now === undefined
          ? t`No model chosen`
          : `${nameOf(now.model.id)} · ${words(now.thinking)}`}
      </span>
      <Icon name="chevron-down" size="sm" />
    </MenuButton>
  );
}
