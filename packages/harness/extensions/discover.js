import { fetchHttp } from "@kinquiria/discovery";
import {
  DISCOVERY_PROVIDERS, VERDICTS, discoverStatus, discoverSummary, libraryLookup,
  expandFromSeeds, getDiscover, nestedAnswerText, nestedCallOptions, nestedRequest, importDiscover, judgeDiscover,
  readWork, runDiscover, screenRun, RateLimited,
  credentialsFile,
} from "../dist/index.js";

const string = { type: "string", minLength: 1 };
const workspace = { ...string, description: "Explicit authorized local workspace root" };
const keys = { type: "array", items: string, minItems: 1, maxItems: 50, uniqueItems: true };
const caveats = " Judgments are proposals; reaching a candidate is not relevance; empty results are not evidence of absence. Nothing is imported without a person.";
function result(details) {
  return { content: [{ type: "text", text: JSON.stringify(details) }], details };
}

/**
 * The search, reading, screening and status tools are on from the start of a session: the Claude bridge builds its
 * tool list when the session opens, so a tool that `capability_describe` switches on later is never callable there.
 * Import and expansion stay lazy: they are asked for, never part of an ordinary search.
 */
const ALWAYS_ON = new Set(["discover_run", "discover_get", "discover_judge", "discover_screen", "discover_status"]);

/** Injectable transport/environment for offline hosts and tests; the default uses ordinary provider settings. */
export function createDiscoverExtension(services = {}) {
  return function discover(pi) {
    function register(name, label, description, properties, required, readOnly, network, execute) {
      pi.registerTool({
        name, label, description: description + caveats,
        executionMode: "sequential", defaultActive: ALWAYS_ON.has(name),
        annotations: { readOnlyHint: readOnly, destructiveHint: false, idempotentHint: readOnly, openWorldHint: network },
        parameters: { type: "object", properties: { workspace, ...properties }, required: ["workspace", ...required], additionalProperties: false },
        async execute(_id, params, signal, _onUpdate, ctx) {
          signal?.throwIfAborted();
          return result(await execute(params, signal, ctx));
        },
      });
    }
    const context = (signal, ctx) => {
      const env = services.env ?? process.env;
      const client = services.http ?? fetchHttp({ userAgent: "kinquiria research harness" });
      return {
        env, credentialsPath: services.credentialsPath ?? credentialsFile(env),
        http: { get: (url, init) => client.get(url, { ...init, ...(signal ? { signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal } : {}) }) },
        ...(signal ? { signal } : {}),
        ...(services.now ? { now: services.now } : {}),
        ...(ctx?.model?.id ? { model: ctx.model.id } : {}),
      };
    };
    register("discover_run", "Run a literature search", "Run 1–5 typed queries with one shared request budget (1–50), retain one agent run and provider coverage, ask each provider for `limit` records (default 25, at most 500: every hit costs screening, so this is not the 100 a person's search asks by default), keep all of them, record per provider what was requested, returned, kept, omitted and the total the provider states, and return at most 100 work summaries, never abstracts. Check DOI existence against the DOI registry for OpenAlex works only; a matching Crossref hit proves registration without a registry request. Other providers are not checked by default. Hide only registry-confirmed missing DOIs; keep unverified works. Return hiddenDoiNotFound and doiUnverified counts. When the person set constraints for this session (years, providers) they replace what a query says and the result lists them under `constraints`; a summary with `inLibrary` is already in a library of the project (library id and source id). This checks registration, not landing-page availability or paper relevance. Up to 200 DOI checks outside the provider request budget (doiChecks reports requested, cached, checked, skipped and unverified; a work whose check was skipped is kept as unverified); cached valid answers last 90 days, missing answers 3 days.", {
      sessionId: { ...string, pattern: "^s\\d+$", description: "App session label supplied in the task, for display only; grants no authority" },
      question: string,
      queries: { type: "array", minItems: 1, maxItems: 5, items: {
        type: "object", properties: {
          query: string, providers: { type: "array", items: { type: "string", enum: DISCOVERY_PROVIDERS }, uniqueItems: true },
          yearFrom: { type: "integer", minimum: 1500, maximum: 2200 }, yearTo: { type: "integer", minimum: 1500, maximum: 2200 },
        }, required: ["query"], additionalProperties: false,
      } },
      requestBudget: { type: "integer", minimum: 1, maximum: 50 }, limit: { type: "integer", minimum: 1, maximum: 500, default: 25 },
    }, ["question", "queries", "requestBudget"], false, true, (params, signal, ctx) => runDiscover(params, context(signal, ctx)));
    register("discover_get", "Read works for screening", "Read up to 25 stored works from keys, a run or an expansion, with current person judgments and agent proposals. Abstracts are truncated to 1500 characters and keywords are listed. verdict keeps only the works judged that way (for example `relevant`). offset and limit page the packet; raw provider entries are never returned.", {
      keys, runId: string, expansionId: string, verdict: { type: "string", enum: [...VERDICTS] },
      offset: { type: "integer", minimum: 0 }, limit: { type: "integer", minimum: 1, maximum: 25 },
    }, [], true, false, params => getDiscover(params));
    register("discover_judge", "Propose relevance judgments", "Write only AGENT proposals for up to 50 works, each with a required one-line reason (at most 300 characters) and the screening packet seen. Never writes a person's judgment and nothing is imported.", {
      judgments: { type: "array", minItems: 1, maxItems: 50, items: {
        type: "object", properties: {
          key: string, verdict: { type: "string", enum: [...VERDICTS] }, reason: { ...string, maxLength: 300 },
          packet: { type: "string", enum: ["titles_only", "with_abstract"] },
        }, required: ["key", "verdict", "reason", "packet"], additionalProperties: false,
      } },
    }, ["judgments"], false, false, (params, _signal, ctx) => judgeDiscover(params, {
      ...(services.now ? { now: services.now } : {}), ...(ctx?.model?.id ? { model: ctx.model.id } : {}),
    }));
    register("discover_screen", "Screen a run with independent judges", "Judge every work of a run (runId) or every candidate of an expansion (expansionId; give exactly one), each by its own independent and blind model call: the judge sees only the research question and that one work (title, venue, year, abstract when there is one), never another work and never any verdict, so judges cannot influence each other. Records agent proposals with the packet actually sent (titles_only without an abstract). A person's judgment is never replaced; works an agent already judged are skipped unless redo is true. limit caps how many works are judged in this call (omit it to judge all); concurrency 1–8 judges at once. Use this instead of reading abstracts yourself and proposing with discover_judge. With sessionId, the person's inclusion and exclusion criteria are given to every judge and the session's screen limit cannot be exceeded (the result lists sessionLimit). A run of a session judges only works no earlier run of that session found; the others are counted in seenEarlier and cost none of the screen limit. Returns counts, not the judgments.", {
      sessionId: { ...string, pattern: "^s\\d+$", description: "App session label supplied in the task; the person's criteria and screen limit for that session apply. A label, not authorization" },
      runId: { ...string, description: "The run to screen. Give exactly one of runId or expansionId" },
      expansionId: { ...string, pattern: "^E-\\d{4,}$", description: "The expansion whose candidates to screen. Give exactly one of runId or expansionId" },
      question: { ...string, maxLength: 2000 },
      limit: { type: "integer", minimum: 0, maximum: 5000 }, concurrency: { type: "integer", minimum: 1, maximum: 8 }, redo: { type: "boolean" },
    }, ["question"], false, true, (params, signal, ctx) => {
      if ((params.runId === undefined) === (params.expansionId === undefined)) throw new Error("give exactly one of runId or expansionId");
      if (!ctx?.model || typeof ctx.modelRegistry?.streamSimple !== "function") throw new Error("a configured Pi model and host modelRegistry.streamSimple are required");
      // The model the person chose for literature work, when the app names one and the session can reach it;
      // otherwise the conversation's. Screening a hundred works on the conversation's own model is slower
      // and can collide with the conversation's turn (a provider that serves one request at a time).
      const chosen = globalThis[Symbol.for("kinquiria.screening-model")]?.();
      const model = (chosen && (ctx.modelRegistry.find?.(chosen.provider, chosen.id) ?? ctx.modelRegistry.getModel?.(chosen.provider, chosen.id))) || ctx.model;
      const maxTokens = Math.min(400, model.maxTokens || 400);
      const complete = async (system, user, nested) => {
        let response;
        try {
          response = await ctx.modelRegistry.streamSimple(model, nestedRequest(system, user), { signal: nested, maxTokens, ...nestedCallOptions() }).result();
        } catch (error) {
          nested.throwIfAborted();
          // A rate limit is something to wait out; anything else can carry request URLs or headers: never echo it.
          if (/\b429\b|rate.?limit/i.test(String(error?.message ?? error))) throw new RateLimited();
          throw new Error("the screening model failed");
        }
        // Counted with the rest of the work of searching (Settings); without a price the cost is not told.
        const { totalTokens: tokens = 0, cost } = response.usage ?? {};
        globalThis[Symbol.for("kinquiria.spent")]?.("searching", { tokens, ...(cost?.total ? { cost: cost.total } : {}) });
        const text = nestedAnswerText(response);
        if (text === undefined) throw new Error("the screening model gave an incomplete answer");
        return text;
      };
      return screenRun(params, { complete, model: model.id, signal, ...(services.now ? { now: services.now } : {}) });
    });
    register("discover_import", "Ask to import selected works", "Ask a person to confirm the selected titles before ordinary library admission. Refuses without interactive UI. Skips effective not_relevant judgments unless the key is explicitly in includeNotRelevant. Pending identities stay unimported; attribution is agent:harness.", {
      libraryRoot: string, keys, includeNotRelevant: { ...keys, minItems: 0 },
    }, ["libraryRoot", "keys"], false, false, (params, signal, ctx) => importDiscover(params, {
      ui: { hasUI: Boolean(ctx?.hasUI), confirm: (title, message) => ctx.ui.confirm(title, message, { signal }) },
      ...(services.now ? { now: services.now } : {}),
    }));
    register("discover_expand", "Expand from library seeds", "Walk OpenAlex references, citations or both from up to 200 DOI-bearing library seeds, depth 1–3, under one shared request budget (1–500). Persist ranked candidates and interruption status; return the top 25 titles, years and link counts, never abstracts.", {
      libraryRoot: string, direction: { type: "string", enum: ["references", "citations", "both"] },
      depth: { type: "integer", minimum: 1, maximum: 3 }, requestBudget: { type: "integer", minimum: 1, maximum: 500 },
    }, ["libraryRoot", "direction", "depth", "requestBudget"], false, true, async (params, signal, ctx) => {
      const { requestBudget, ...request } = params;
      const inLibrary = libraryLookup(params.workspace);
      const expansion = await expandFromSeeds({ ...request, budget: requestBudget, ...context(signal, ctx) });
      return {
        expansionId: expansion.id, seeds: expansion.seeds, candidates: expansion.candidates.length,
        used: expansion.used, budget: expansion.budget, stoppedBy: expansion.stoppedBy,
        ...(expansion.detail ? { detail: expansion.detail } : {}),
        works: expansion.candidates.slice(0, 25).flatMap(candidate => {
          const work = readWork(params.workspace, candidate.key);
          return work ? [{ ...discoverSummary(work, inLibrary(work)), links: { citedBy: candidate.citedBy, cites: candidate.cites }, depth: candidate.depth }] : [];
        }),
      };
    });
    register("discover_status", "Discovery status", "Read recent search runs (questions and hit/unique counts) and effective relevance counts, separating person judgments from agent proposals. With sessionId: only that session's runs, for each run how many works were new, how many an earlier run of the session had already found and how many new ones are judged relevant (novelty), and the session's screening budget (session: screenLimit, screened, left) when the person set one. No writes or network.", {
      sessionId: { ...string, pattern: "^s\\d+$", description: "App session label supplied in the task; display and filter only" },
    }, [], true, false, params => discoverStatus(params));
  };
}

export default createDiscoverExtension();
