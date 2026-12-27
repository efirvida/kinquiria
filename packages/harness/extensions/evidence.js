import { toolResult, EXTRACTION_LIMITS, PDF_LIMITS, extractPdfClaims, nestedAnswerText, nestedCallOptions, nestedRequest, readPdf, readPdfWithPdfjs, checkPdfLocator } from "../dist/index.js";

// Pi accepts plain JSON Schema as well as TypeBox schemas. No second SDK/runtime is bundled.
const string = { type: "string", minLength: 1 };
const common = {
  workspace: { ...string, description: "Explicit authorized local workspace root" },
  pdfPath: { ...string, description: "Local PDF path contained in workspace" },
  pages: { type: "array", items: { type: "integer", minimum: 1 }, minItems: 1, maxItems: 10, uniqueItems: true },
  source: { type: "object", properties: { kind: { type: "string", enum: ["source"] }, id: string, revision: string }, required: ["kind", "id", "revision"], additionalProperties: false },
  requestId: { type: "string", pattern: "^[A-Za-z0-9_-]{1,64}$" },
  reader: { type: "string", enum: ["poppler", "pdfjs"], description: "Page-text reader that judges the locators and is recorded in the check procedure; default pdfjs (no binary); poppler only where Poppler is installed" },
  timeoutMs: { type: "integer", minimum: 1, maximum: EXTRACTION_LIMITS.timeoutMs },
};
function schema(properties, required) {
  return { type: "object", properties: { ...common, ...properties }, required: [...Object.keys(common).filter((k) => k !== "timeoutMs" && k !== "reader"), ...required], additionalProperties: false };
}
function bounded(params, signal, ctx, operation) {
  const timeoutMs = params.timeoutMs ?? EXTRACTION_LIMITS.timeoutMs;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > EXTRACTION_LIMITS.timeoutMs) throw new Error("invalid extraction timeout");
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(new Error("extraction timeout")), timeoutMs);
  const combined = AbortSignal.any([deadline.signal, signal, ctx.signal].filter(Boolean));
  // When this deadline fired and neither caller cancelled, report the deadline's error, not a
  // nested AbortError from whatever was running at that moment (#83).
  const callerCancelled = () => Boolean(signal?.aborted || ctx.signal?.aborted);
  return Promise.resolve()
    .then(() => { combined.throwIfAborted(); return operation(combined, timeoutMs); })
    .catch((error) => { throw deadline.signal.aborted && !callerCancelled() ? deadline.signal.reason : error; })
    .finally(() => clearTimeout(timer));
}
/** What two calls used, field by field. */
const added = (one, other) => Object.fromEntries(Object.entries({ ...one, ...other }).map(([name, value]) => [
  name, typeof value === "number" ? (one[name] ?? 0) + (other?.[name] ?? 0) : value && typeof value === "object" ? added(one[name] ?? {}, other?.[name] ?? {}) : value,
]));
function result(details, usage) {
  return { ...toolResult(details), ...(usage ? { usage } : {}) };
}

/** Host serialization is same-session only; external filesystem writers remain unsupported. */
export default function evidence(pi) {
  pi.registerTool({
    name: "evidence_extract_claims",
    label: "Extract PDF claims to drafts",
    description: "Extract claims from explicitly authorized local PDF pages using the current Pi model and host credentials. Saves draft claims with mechanical page/quote checks, never promotes or assesses semantic support. Only selected text is sent to the provider. Requires an admitted current source revision and explicit workspace, ledgerRoot, PDF, pages and requestId.",
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    parameters: schema({ ledgerRoot: string, expectedAssetId: string, restage: { type: "boolean" } }, ["ledgerRoot"]),
    async execute(_id, params, signal, _onUpdate, ctx) {
      if (!ctx.model || typeof ctx.modelRegistry?.streamSimple !== "function") throw new Error("a configured Pi model and host modelRegistry.streamSimple are required");
      const model = ctx.model;
      return bounded(params, signal, ctx, async (combined, timeoutMs) => {
        let usage;
        const maxTokens = Math.min(8192, model.maxTokens || 8192);
        const drafts = await extractPdfClaims({
          workspace: params.workspace, ledgerRoot: params.ledgerRoot, pdfPath: params.pdfPath,
          pages: params.pages, source: params.source, runId: params.requestId,
          expectedAssetId: params.expectedAssetId, restage: params.restage, reader: params.reader,
          signal: combined, timeoutMs,
          model: async (input, nestedSignal) => {
            let response;
            try {
              response = await ctx.modelRegistry.streamSimple(model, nestedRequest(
                `${input.instruction} Output UTF-8 JSON must not exceed ${input.maxOutputBytes} bytes.`,
                input.user,
              ), { signal: nestedSignal, maxTokens, ...nestedCallOptions() }).result();
            } catch {
              nestedSignal.throwIfAborted();
              // Provider errors can contain request URLs/headers; never echo credentials.
              throw new Error("Pi extraction model failed");
            }
            nestedSignal.throwIfAborted();
            usage = usage ? added(usage, response.usage) : response.usage;
            const text = nestedAnswerText(response);
            if (text === undefined) throw new Error("Pi extraction model returned an incomplete or non-text response");
            return text;
          },
        });
        // Pi persists tool details in session results. No keys, headers or endpoint config copied.
        return result({ drafts, provenance: {
          provider: model.provider, model: model.id, requestId: params.requestId,
          source: params.source, pages: params.pages, timeoutMs, maxTokens,
          maxCandidates: EXTRACTION_LIMITS.maxCandidates, maxOutputBytes: EXTRACTION_LIMITS.maxOutputBytes,
          pdfLimits: PDF_LIMITS, procedure: "pi-selected-pdf-json-v1", semanticSupport: "not_run",
        } }, usage);
      });
    },
  });
  pi.registerTool({
    name: "evidence_verify_locator",
    label: "Check local PDF locator",
    description: "Mechanically compare a supplied locator against a bounded local PDF snapshot. No model call, ledger writes, promotion or semantic verdict. Source revision is caller context only, not a current-source certification. Unsupported regions remain inconclusive; quote found nowhere is inconclusive. Supply workspace, PDF, pages, source and requestId explicitly.",
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    parameters: schema({ locator: { type: "object", properties: { assetId: string, selectors: { type: "array", items: { type: "object" } } }, required: ["assetId", "selectors"], additionalProperties: false } }, ["locator"]),
    async execute(_id, params, signal, _onUpdate, ctx) {
      return bounded(params, signal, ctx, async (combined) => {
        const reader = params.reader ?? "pdfjs";
        const pdf = await (reader === "pdfjs" ? readPdfWithPdfjs : readPdf)({ workspace: params.workspace, pdfPath: params.pdfPath, pages: params.pages, signal: combined });
        combined.throwIfAborted();
        return result({ requestId: params.requestId, source: params.source, assetId: pdf.assetId, reader, decision: checkPdfLocator(params.locator, pdf, { reader }), semanticSupport: "not_run" });
      });
    },
  });
}
