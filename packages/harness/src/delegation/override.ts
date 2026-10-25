/**
 * The model can set any tool parameter, so a relaunch override is only honoured when a person
 * confirms it in the UI. Without a UI, or on refusal, the duplicate-launch guard stays in force.
 */
export interface OverrideContext {
  readonly hasUI: boolean;
  readonly ui?: { confirm(title: string, message: string): Promise<boolean> };
}

export async function personOverride(
  requested: boolean | undefined,
  ctx: OverrideContext,
  posture: string,
  brief: string,
): Promise<boolean> {
  if (requested !== true || !ctx.hasUI || ctx.ui === undefined) return false;
  const preview = brief.length > 300 ? `${brief.slice(0, 300)}…` : brief;
  return ctx.ui.confirm(
    "Relaunch an identical task?",
    `The ${posture} task below already ran in this session. Relaunching costs another run.\n\n${preview}`,
  );
}

/** The parent session's model as `provider/id`, the default when a delegation names none. */
export function parentModel(ctx: {
  readonly model?: { readonly provider?: string; readonly id?: string };
}): string | undefined {
  const { provider, id } = ctx.model ?? {};
  return provider && id ? `${provider}/${id}` : undefined;
}
