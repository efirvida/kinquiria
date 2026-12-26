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
