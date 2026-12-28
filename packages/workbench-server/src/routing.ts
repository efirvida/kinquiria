import { type Methods, ROUTE_KINDS, type RouteKind, THINKING_LEVELS } from "./methods.js";
import type { SettingsStore } from "./settings.js";

export const WORK_LABELS: Record<RouteKind, string> = {
  conversation: "Conversation",
  searching: "Searching",
  reading: "Reading",
  analysis: "Analysis",
  writing: "Writing",
  reviewing: "Reviewing",
  judging: "Judging",
  light: "Light tasks",
  hard: "Hard tasks",
};
type Result = Methods["routing.get"]["result"];

export function createRoutingService(store: SettingsStore) {
  const get = ({ scope = "project" }: Methods["routing.get"]["params"] = {}): Result => {
    const { user, project } = store.effective(scope);
    const ceiling = store.get({ scope }).values.thinkingCeiling as Result["ceiling"];
    // A value is "overridden" only when this project's choice differs from the defaults it sits on.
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
      rows: ROUTE_KINDS.map((kind) => {
        const u = user.routing[kind];
        const p = project.routing[kind];
        // A kind of work with no model of its own takes the agent's; only the agent itself has nothing to go back to.
        const work = kind !== "conversation";
        const model = mark(p?.model, u?.model, null, work);
        const models = mark(p?.models, u?.models, [], work);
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
          label: WORK_LABELS[kind],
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
