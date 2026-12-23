import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (...parts) => readFileSync(join(root, ...parts), "utf8");

function frontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  assert.ok(match, "file must start with frontmatter");
  const fields = {};
  for (const line of match[1].split("\n")) {
    const m = /^([a-zA-Z-]+):\s*(.*)$/.exec(line);
    if (m) fields[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return { fields, body: match[2] };
}

const AGENTS = readdirSync(join(root, "agents")).filter((n) => n.endsWith(".md"));
const WRITE_TOOLS = ["edit", "write", "bash", "powershell", "ledger_promote_draft", "ledger_retract_source", "library_import_run", "discovery_acquire_fulltext", "discovery_credentials", "evidence_extract_claims"];

test("the package ships the scout and verifier agents, and no README the subagent loader could read as an agent", () => {
  assert.deepEqual(AGENTS.sort(), ["analyst.md", "critic.md", "judge.md", "reader.md", "scout.md", "verifier.md", "writer.md"]);
});

test("each agent has a name equal to its file, a routing description, and a declared tool list", () => {
  for (const file of AGENTS) {
    const { fields } = frontmatter(read("agents", file));
    assert.equal(fields.name, file.replace(/\.md$/, ""));
    assert.ok(fields.description.length >= 40, `${file}: description must say what it does and when`);
    assert.ok(fields.tools.split(",").every((t) => t.trim() !== ""), `${file}: tools`);
  }
});

test("scout and verifier cannot write: no edit, shell, ledger or library write tool is granted", () => {
  for (const file of ["scout.md", "verifier.md", "critic.md", "judge.md"]) {
    const tools = frontmatter(read("agents", file)).fields.tools.split(",").map((t) => t.trim());
    for (const tool of tools) assert.ok(!WRITE_TOOLS.includes(tool), `${file} grants ${tool}`);
  }
});

test("the helper that reads whole papers has no shell; only the analyst has one (ADR-0078)", () => {
  const shell = AGENTS.filter((file) => frontmatter(read("agents", file)).fields.tools.split(",").some((t) => t.trim() === "bash"));
  assert.deepEqual(shell, ["analyst.md"]);
});

test("the scout asks for the scout report and a path:line on every finding; it never returns content", () => {
  const { body } = frontmatter(read("agents", "scout.md"));
  for (const word of ["findings", "ref", "path:line", "blockedReason", "ok"]) assert.match(body, new RegExp(word));
  assert.match(body, /2k tokens|8000 bytes/);
});

test("the verifier judges per dimension and revision, declares its separation, and never says 'verified'", () => {
  const { body } = frontmatter(read("agents", "verifier.md"));
  for (const word of ["judgements", "separation", "sameModelFamily", "unknown", "locator-validity", "semantic-support", "revision"]) {
    assert.match(body, new RegExp(word));
  }
  assert.match(body, /never (write|use|say|report)[^.]*verified/i);
  assert.match(body, /do(es)? not write/i);
});

test("postures have isolated context, default thinking and explicit child-only extensions; none delegates", () => {
  for (const file of AGENTS) {
    const { fields, body } = frontmatter(read("agents", file));
    assert.match(fields.thinking, /low|medium/);
    assert.equal(fields.defaultContext, "fresh");
    assert.equal(fields.inheritProjectContext, "false");
    assert.ok(!fields.tools.split(",").map(t => t.trim()).includes("subagent"));
    const raises = /reader|analyst|writer|verifier|critic/.test(fields.name);
    assert.equal(fields.tools.includes("raise_thinking"), raises);
    assert.ok(body.includes("blockedReason"));
  }
  const writer = frontmatter(read("agents", "writer.md"));
  assert.ok(writer.fields.tools.includes("writing_build"));
  for (const tool of ["write", "edit", "bash"]) assert.ok(!writer.fields.tools.split(",").map(t => t.trim()).includes(tool));
  for (const word of ["usedClaimIds", "introducedNoNewClaims", "ungrounded"]) assert.ok(writer.body.includes(word));
  const judge = frontmatter(read("agents", "judge.md"));
  for (const word of ["agreements", "disagreements", "reviewer", "possibleCorrelatedError", "limitations", "no verdict"]) assert.ok(judge.body.includes(word));
});

test("writing and claim prompts use blind panels, judge, then the person", () => {
  for (const file of ["draft.md", "audit-claim.md"]) {
    const { body } = frontmatter(read("prompts", file));
    for (const word of ["review_panel", "judge", "person", "revision", "rationale"]) assert.ok(body.includes(word));
  }
  assert.match(read("prompts", "lit-review.md"), /delegate/);
  assert.match(read("prompts", "audit-claim.md"), /ledger_record_checks/);
});

test("the literature-review skill is a path, not a state: the ledger records no chain position", () => {
  const { fields, body } = frontmatter(read("skills/literature-review/SKILL.md"));
  assert.equal(fields.name, "literature-review");
  assert.ok(fields.description.length >= 80 && fields.description.length <= 1024);
  assert.match(body, /no (chain )?position|does not record|never record/i);
  for (const tool of ["discovery_search", "library_import_run", "discovery_acquire_fulltext", "evidence_extract_claims", "ledger_promote_draft"]) {
    assert.match(body, new RegExp(tool));
  }
});

test("the prompt template names its arguments and starts the skill", () => {
  const files = readdirSync(join(root, "prompts")).filter((n) => n.endsWith(".md"));
  assert.deepEqual(files.sort(), ["audit-claim.md", "draft.md", "lit-review.md"]);
  const { fields, body } = frontmatter(read("prompts", "lit-review.md"));
  assert.ok(fields.description);
  assert.match(fields["argument-hint"], /</);
  assert.match(body, /literature-review/);
  assert.match(body, /\$1|\$ARGUMENTS|\$@/);
});
