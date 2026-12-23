import { type Methods, THINKING_LEVELS, WORK_KINDS, type WorkKind } from "./methods.js";
import type { SettingsStore } from "./settings.js";

const LABELS: Record<WorkKind, string> = {
  conversation: "Conversation",
  searching: "Searching",
  reading: "Reading",
  analysis: "Analysis",
  writing: "Writing",
  reviewing: "Reviewing",
  judging: "Judging",
};
type Result = Methods["routing.get"]["result"];

export function createRoutingService(store: SettingsStore) {
  const get = ({ scope = "project" }: Methods["routing.get"]["params"] = {}): Result => {
    const { user, project } = store.effective(scope);
    const ceiling = store.get({ scope }).values.thinkingCeiling as Result["ceiling"];
    // A value is "overridden" only when this project's choice differs from the defaults it sits on.
    // With no default for a model there is nothing to differ from, so a project's own choice is just its choice.
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const mark = <T>(
      projectValue: T | undefined,
      userValue: T | undefined,
      fallback: T,
      hasDefault = true,
    ) => ({
      value: projectValue === undefined ? (userValue ?? fallback) : projectValue,
      overridden:
        projectValue !== undefined &&
        (hasDefault || userValue !== undefined) &&
        !same(projectValue, userValue ?? fallback),
    });
    type Thinking = Result["rows"][number]["thinking"]["value"];
    return {
      scope,
      ceiling,
      rows: WORK_KINDS.map((kind) => {
        const u = user.routing[kind];
        const p = project.routing[kind];
        const model = mark(p?.model, u?.model, null, false);
        const models = mark(p?.models, u?.models, [], false);
        const thinking = mark<Thinking>(
          p?.thinking,
          u?.thinking,
          kind === "conversation" ? "medium" : null,
        );
        if (
          thinking.value !== null &&
          THINKING_LEVELS.indexOf(thinking.value) > THINKING_LEVELS.indexOf(ceiling.value)
        )
          thinking.value = ceiling.value;
        const families = new Set(models.value.map(({ family }) => family.toLowerCase()));
        return {
          kind,
          label: LABELS[kind],
          model,
          thinking,
          models,
          ...(models.value.length > 1 && families.size === 1
            ? { warning: "They are from the same family and may miss the same things." }
            : {}),
        };
      }),
    };
  };
  return {
    get,
    set(params: Methods["routing.set"]["params"]) {
      store.setRoute(params);
      return get({ scope: params.scope });
    },
  };
}
