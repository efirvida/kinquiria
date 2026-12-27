import { proposeWorks, readProposedWorks, recordRun } from "../../../packages/harness/dist/index.js";
import { ingestProviderJson } from "../../../packages/library/dist/index.js";
import { layoutRelative } from "@kinquiria/workbench-server";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AgentScript, LibraryApp } from "./library-app.ts";

type Step = AgentScript["steps"][number];
type Change = { type: "create"; content: string } | { type: "replace"; quote: string; prefix: string; suffix: string; replacement: string };

/** A file of the project, with its folders. */
export function writeProjectFile(app: LibraryApp, path: string, text: string): void {
  const file = join(app.fixture.projectDir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** A suggestion the agent already recorded, under an id that a script can name. `text`: what the file holds now. */
export function seedSuggestion(app: LibraryApp, id: string, target: string, change: Change, rationale?: string, text?: string, card?: object, quotes?: object): void {
  if (text !== undefined) writeProjectFile(app, target, text);
  const revision = text === undefined ? "absent" : `sha256:${createHash("sha256").update(text).digest("hex")}`;
  writeProjectFile(
    app,
    join(app.fixture.proposalsRoot, "proposals", `${id}.json`),
    JSON.stringify({ schemaVersion: 1, kind: "proposal", id, ts: "2026-10-25T10:00:00.000Z", author: { id: "agent:harness", kind: "agent" }, target: { path: target }, change, reads: [{ path: target, revision }], ...(rationale === undefined ? {} : { rationale }), ...(card === undefined ? {} : { card }), ...(quotes === undefined ? {} : { quotes }) }),
  );
}

/** The call that offered it, as the conversation hears it. */
export const offered = (proposalId: string): Step[] =>
  [
    { action: "event", event: { type: "tool_start", id: proposalId, name: "file_suggest", input: {} } },
    { action: "event", event: { type: "tool_end", id: proposalId, name: "file_suggest", result: { content: [{ type: "text", text: "It waits for the person." }], details: { status: "waiting", proposalId } }, isError: false } },
  ] as Step[];

export const FIT_FILE = `"""Basquin S–N fit for the GFRP laminate."""
import numpy as np

def basquin_life(stress_amp, sigma_f=548.0, b=-0.092):
    """Cycles to failure N_f for a stress amplitude in MPa.

    sigma_a = sigma_f' * (2 * N_f) ** b
    Source: Okonkwo et al. 2019, §4.1, eq. (7); Table 3, p. 7.
    No fatigue limit: not found in the project's sources.
    """
    return 0.5 * (np.asarray(stress_amp) / sigma_f) ** (1.0 / b)
`;
export const noteText = (title: string, body: string, tags: string[]): string =>
  `---\nid: R-1a2b3c4d\ntype: note\ncreated: 2026-10-25T10:00:00.000Z\norigin: ${JSON.stringify({ by: "agent", actor: { id: "agent:harness", session: "s1" }, project: "p", from: "agent" })}\ntitle: ${JSON.stringify(title)}\ntags: ${JSON.stringify(tags)}\nanchor: {}\n---\n\n# ${title}\n\n${body}\n`;

export const PROPOSED = "W-000000a1";
const GAP = "a fatigue limit of glass laminates at 10⁷ cycles.";
export const WORKS = [
  { doi: "10.5555/limit.1", title: "Endurance limit of glass/epoxy laminates under tension–tension fatigue", authors: ["R. Haddad", "M. Sørensen"], year: 2021, venue: "Int. J. Fatigue", reason: "Gives the limit for three laminates at R = 0.1.", packet: "with_abstract" },
  { doi: "10.5555/limit.2", title: "Run-out criteria for GFRP coupons at 10⁷ cycles", authors: ["L. Brandt"], year: 2018, venue: "Compos. Struct.", reason: "Its title names the same number of cycles.", packet: "titles_only" },
] as const;
/** The works that agent.html proposes, found by an earlier search. */
export function seedProposed(app: LibraryApp): void {
  const parsed = ingestProviderJson(
    JSON.stringify({ results: WORKS.map(({ doi, title, authors, year, venue }, i) => ({ id: `https://openalex.org/W90${i}`, doi: `https://doi.org/${doi}`, title, publication_year: year, primary_location: { source: { display_name: venue } }, authorships: authors.map((name) => ({ author: { display_name: name } })) })) }),
    { provider: "openalex" },
  );
  const works = parsed.entries.map((entry) => ({ ...entry.fields, provider: "openalex", entry, format: parsed.format, adapterVersion: parsed.adapterVersion, payloadHash: parsed.payloadHash }));
  const run = recordRun(app.fixture.projectDir, { ts: new Date().toISOString(), origin: "agent", queries: [{ query: "fatigue limit", providers: ["openalex"], coverage: [], works }] } as never);
  const proposed = proposeWorks({ workspace: app.fixture.projectDir, gap: GAP, works: WORKS.map(({ reason, packet }, i) => ({ key: run.keys[i]!, reason, packet })) }, {}) as { proposalId: string };
  // The script names it, so its name is known before.
  writeProjectFile(app, `${layoutRelative("discover")}/proposed/${PROPOSED}.json`, JSON.stringify({ ...readProposedWorks(app.fixture.projectDir, proposed.proposalId), id: PROPOSED }));
}
