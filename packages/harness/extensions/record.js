import { HANDOFF_TEXT_LIMIT, buildRecordHandoff, buildRecordManuscript, checkScoutFindings } from "../dist/index.js";

const string = { type: "string", minLength: 1 };
const workspace = { ...string, description: "Explicit authorized local workspace root" };
const ledgerRoot = { ...string, description: "Existing ledger directory inside the workspace" };
const result = (details) => ({ content: [{ type: "text", text: JSON.stringify(details) }], details });

/** The record's resumable state, and the manuscript built from it. */
export default function record(pi) {
  pi.registerTool({
    name: "ledger_handoff",
    label: "Research handoff",
    description: `Get the resumable state of a research record as text: integrity findings first, then questions, claims with their recorded links and checks, sources, the check dimensions never run, and runs. Derived from recorded links and checks; it is not a verdict. At most ${HANDOFF_TEXT_LIMIT} characters are returned and truncation is stated. Rebuilds the ledger's disposable index; changes nothing else.`,
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: { workspace, ledgerRoot, libraryRoot: { ...string, description: "Library directory that holds sources/<id>.json, to name sources" }, maxChars: { type: "integer", minimum: 200, maximum: HANDOFF_TEXT_LIMIT } },
      required: ["workspace", "ledgerRoot"],
      additionalProperties: false,
    },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      return result(await buildRecordHandoff(params));
    },
  });
  pi.registerTool({
    name: "writing_build",
    label: "Build a manuscript from the ledger",
    description:
      "Fill a Markdown template from the ledger (figures and tables as {{figure:ID}} / {{table:ID}}, values as {{value:ID#field}}, citations from the library) and write manuscript.md, build-manifest.json and refs.bib into an output directory inside the workspace. Fails closed: a placeholder that cannot be resolved, or whose artifact drifted from its recorded hash, stays visible in the text and is reported, and ok is false. Does not convert to PDF or docx.",
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: {
        workspace,
        ledgerRoot,
        templatePath: { ...string, description: "Markdown template inside the workspace (at most 1 MiB)" },
        outDir: { ...string, description: "Output directory inside the workspace" },
        libraryRoot: { ...string, description: "Library directory for citations" },
        artifactRoot: { ...string, description: "Where artifact file paths resolve from; defaults to the ledger root" },
      },
      required: ["workspace", "ledgerRoot", "templatePath", "outDir"],
      additionalProperties: false,
    },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      return result(await buildRecordManuscript(params));
    },
  });
  pi.registerTool({
    name: "scout_check_refs",
    label: "Check a scout report's references",
    description:
      "Mechanically check the path:line references of a scout report against the files under a workspace: a finding is confirmed only if the cited lines contain the finding's symbol; a wrong line is a mismatch, a finding with no symbol is unchecked, a path outside the workspace is refused. Read-only. Use it before relying on what a scout cited.",
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    exposure: "deferred", // read-only: callable through capability_call without being declared
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: { workspace, report: { type: "object", description: "The scout report, as returned" } },
      required: ["workspace", "report"],
      additionalProperties: false,
    },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      return result(checkScoutFindings(params.report, params.workspace));
    },
  });
}
