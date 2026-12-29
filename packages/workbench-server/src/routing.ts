import { byDifficulty } from "@kinquiria/harness";
import {
  type Methods,
  ROUTE_KINDS,
  type RouteKind,
  THINKING_LEVELS,
  type WorkKind,
} from "./methods.js";
import type { SettingsStore } from "./settings.js";

export const WORK_LABELS: Record<RouteKind, string> = {
  conversation: "Conversation",
  searching: "Searching",
  reading: "Reading",
  analysis: "Analysis",
  writing: "Writing",
  reviewing: "Reviewing",
  judging: "Judging",
  any: "Any work",
};
type Result = Methods["routing.get"]["result"];
export type Rows = Result["rows"];
type Chosen = Rows[number]["models"]["value"][number];

export const chosenOf = (row: Rows[number]) =>
  row.models.value.length > 0
    ? row.models.value
    : row.model.value === null
      ? []
      : [row.model.value];

/** Who reviews never takes the models of any work, which can be there to spend less (ADR-0100 decision 5). */
export const reviews = (work: string): boolean => work === "reviewing" || work === "judging";

/** The row whose models do this work: its own, that of any work, or the conversation's. */
export function routeOf(rows: Rows, work: WorkKind = "conversation"): Rows[number] {
  const order = [work, ...(reviews(work) ? [] : ["any"]), "conversation"];
  const found = order.flatMap((kind) => rows.filter((row) => row.kind === kind));
  return found.find((row) => chosenOf(row).length > 0) ?? (found.at(-1) as Rows[number]);
}

/**
 * `price`: what a model costs by the list prices, to tell the able ones from the small ones. `reached`: whether it can be used
 * now; one that cannot is passed over while another of its list can (ADR-0110 decision 6).
 */
export function createRoutingService(
  store: SettingsStore,
  price: (model: Chosen) => number | undefined = () => undefined,
  reached: (model: Chosen) => boolean = () => true,
) {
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
          ...(kind === "reviewing" && models.value.length > 1 && families.size === 1
            ? { warning: "They are from the same family and may miss the same things." }
            : {}),
        };
      }),
    };
  };
  return {
    get,
    /** What does one question of this work that nobody said how hard it is: the model of the middle, if several may. */
    usual(work: WorkKind): { readonly route: Rows[number]; readonly model: Chosen | undefined } {
      const route = routeOf(get({ scope: "project" }).rows, work);
      const chosen = chosenOf(route);
      const near = chosen.filter(reached);
      return { route, model: byDifficulty(near.length > 0 ? near : chosen, "usual", price) };
    },
    set(params: Methods["routing.set"]["params"]) {
      store.setRoute(params);
      return get({ scope: params.scope });
    },
  };
}
