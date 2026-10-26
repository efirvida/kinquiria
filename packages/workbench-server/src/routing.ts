import { type Methods, THINKING_LEVELS, WORK_KINDS } from "./methods.js";
import type { SettingsStore } from "./settings.js";

const LABELS = [
  "Conversation",
  "Literature search",
  "Extraction",
  "Writing",
  "Verification",
  "Method review",
  "Comparison of reviews",
  "Code exploration",
  "Writing and testing code",
  "Code verification",
  "Code review",
  "Independent code judgment",
];

export function createRoutingService(store: SettingsStore) {
  const get = ({
    scope = "project",
  }: Methods["routing.get"]["params"] = {}): Methods["routing.get"]["result"] => {
    const { user, project } = store.effective(scope);
    const ceiling = store.get({ scope }).values
      .thinkingCeiling as Methods["routing.get"]["result"]["ceiling"];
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
    return {
      scope,
      ceiling,
      codeCollapsed: true,
      rows: WORK_KINDS.map((kind, i) => {
        const u = user.routing[kind];
        const p = project.routing[kind];
        const model = mark(p?.model, u?.model, null, false);
        const secondModel = mark(p?.secondModel, u?.secondModel, null, false);
        const thinking = mark(p?.thinking, u?.thinking, "medium" as const);
        if (THINKING_LEVELS.indexOf(thinking.value) > THINKING_LEVELS.indexOf(ceiling.value))
          thinking.value = ceiling.value;
        const sameFamily =
          model.value &&
          secondModel.value &&
          model.value.family.toLowerCase() === secondModel.value.family.toLowerCase();
        return {
          kind,
          label: LABELS[i] ?? kind,
          group: i >= 7 ? ("Code" as const) : ("Research" as const),
          model,
          thinking,
          secondModel,
          ...(sameFamily &&
          ["verification", "method_review", "independent_code_review"].includes(kind)
            ? { warning: "Both reviewers share the same model family and may share blind spots." }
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
