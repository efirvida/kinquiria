import { nestedAnswerText, nestedCallOptions, nestedRequest, RateLimited } from "../dist/index.js";

/**
 * One call to a model that sees only what it is given: what the independent judges of a search and of a systematic
 * review are asked with. The model is the one the person chose for that kind of work, when the app names one and the
 * session can reach it; otherwise the conversation's. A hundred calls on the conversation's own model are slower and
 * can collide with the conversation's turn (a provider that serves one request at a time).
 * `spentOn` is the kind of work, whose model is used and under which the tokens are counted in Settings; `named` is how an error names the model.
 */
export function judgeModel(ctx, spentOn, mostTokens, named) {
  if (!ctx?.model || typeof ctx.modelRegistry?.streamSimple !== "function") throw new Error("a configured Pi model and host modelRegistry.streamSimple are required");
  const chosen = globalThis[Symbol.for("kinquiria.judge-model")]?.(spentOn);
  const model = (chosen && (ctx.modelRegistry.find?.(chosen.provider, chosen.id) ?? ctx.modelRegistry.getModel?.(chosen.provider, chosen.id))) || ctx.model;
  const maxTokens = Math.min(mostTokens, model.maxTokens || mostTokens);
  const complete = async (system, user, nested) => {
    let response;
    try {
      response = await ctx.modelRegistry.streamSimple(model, nestedRequest(system, user), { signal: nested, maxTokens, ...nestedCallOptions() }).result();
    } catch (error) {
      nested.throwIfAborted();
      // A rate limit is something to wait out; anything else can carry request URLs or headers: never echo it.
      if (/\b429\b|rate.?limit/i.test(String(error?.message ?? error))) throw new RateLimited();
      throw new Error(`${named} failed`);
    }
    // Without a price the cost is not told.
    const { totalTokens: tokens = 0, cost } = response.usage ?? {};
    globalThis[Symbol.for("kinquiria.spent")]?.(spentOn, { tokens, ...(cost?.total ? { cost: cost.total } : {}) });
    const text = nestedAnswerText(response);
    if (text === undefined) throw new Error(`${named} gave an incomplete answer`);
    return text;
  };
  return { complete, model };
}
