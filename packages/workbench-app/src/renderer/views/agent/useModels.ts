import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useMemo, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { sayPlain } from "../../bridge/refusal";
import type { Session } from "./types";

export type Model = NonNullable<Session["model"]>;
export type Thinking = NonNullable<Session["thinking"]>;
/** The model of a conversation and how long it thinks. */
export interface ModelChoice {
  readonly model: Model;
  readonly thinking: Thinking;
}
export interface Models {
  /** Every model of the providers that are connected. */
  readonly all: readonly (Model & { readonly name: string; readonly label: string })[];
  /** What the session uses: what was chosen in it, else what Settings says; undefined when no model is chosen. */
  readonly now: ModelChoice | undefined;
  /** What Settings says is not known yet. */
  readonly asking: boolean;
  nameOf(id: string): string;
}

type Rows = Methods["providers.list"]["result"]["providers"];
function modelsOf(providers: Rows): Models["all"] {
  const all = providers
    .filter((provider) => provider.status === "Connected")
    .flatMap((provider) =>
      provider.models.map(({ id, name, family }) => ({
        model: { provider: provider.id, id, family },
        // Its short name, as everyone calls it: "Sonnet 5.5".
        name: name.replace(/^Claude /, ""),
        from: sayPlain(provider.name),
      })),
    );
  // Two providers can offer the same model: then the name says whose it is.
  return all.map(({ model, name, from }) => ({
    ...model,
    name,
    label: all.filter((other) => other.name === name).length > 1 ? `${name} (${from})` : name,
  }));
}

export function useModels(chosen: {
  readonly model?: Model | undefined;
  readonly thinking?: Thinking | undefined;
}): Models {
  const routing = useRequest("routing.get", { scope: "project" });
  const providers = useRequest("providers.list", {});
  useEvent("providers.changed", providers.reload);
  const all = useMemo(() => modelsOf(providers.data?.providers ?? []), [providers.data]);
  const row = routing.data?.rows.find((one) => one.kind === "conversation");
  const model = chosen.model ?? routing.data?.answers ?? undefined;
  return {
    all,
    now:
      model === undefined
        ? undefined
        : { model, thinking: chosen.thinking ?? row?.thinking.value ?? "medium" },
    asking: model === undefined && routing.loading,
    nameOf: (id) => all.find((one) => one.id === id)?.name ?? id,
  };
}

/** Before its first message a dock has no session yet: the model chosen there goes with the session it starts. */
export function useFirstChoice() {
  const [choice, onChoose] = useState<ModelChoice>();
  return { choice, control: { models: useModels(choice ?? {}), onChoose } };
}
