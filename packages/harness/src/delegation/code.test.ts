import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { PROJECT_SCHEMA, writeProject } from "../project.js";
import { codeDelegate } from "./code.js";
import { GROUNDING_BRIEF } from "./grounding.js";

let root: string;
let repo: string;
let research: string;
const saved = process.env.KINQUIRIA_GENTLE_PI;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "code-delegate-"));
  repo = join(root, "repo");
  research = join(root, "research");
  mkdirSync(repo);
  mkdirSync(research);
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  if (saved === undefined) delete process.env.KINQUIRIA_GENTLE_PI;
  else process.env.KINQUIRIA_GENTLE_PI = saved;
});

/** Runs code_delegate with a fake git and a fake `pi`, and answers the arguments `pi` received. */
async function argsOf(brief: string): Promise<string[]> {
  let seen: string[] = [];
  await codeDelegate(
    { repo, researchDir: research, brief, gentlePi: join(root, "gentle-pi") },
    {
      async git(_cwd, args) {
        if (args[0] === "rev-parse" && args[1] === "--is-inside-work-tree") return "true\n";
        if (args[0] === "rev-parse" && args[1] === "--show-toplevel") return `${repo}\n`;
        return "";
      },
      async run(_command, args) {
        seen = args;
        return { exitCode: 0, timedOut: false };
      },
    },
  );
  return seen;
}

const messageOf = (args: string[]) => args[args.length - 1] ?? "";

describe("code_delegate grounding (ADR-0026, corrections 2026-12-10)", () => {
  it("puts the grounding brief and the project's brief in the task message, before the task, and keeps the system prompt copy", async () => {
    writeProject(research, {
      schema: PROJECT_SCHEMA,
      project: { id: "p", title: "Fatigue of welds" },
    });
    const args = await argsOf("Fix the parser.");
    const message = messageOf(args);
    assert.ok(message.startsWith(GROUNDING_BRIEF));
    assert.match(message, /Project: Fatigue of welds/);
    assert.ok(message.indexOf("Project: Fatigue of welds") < message.indexOf("Fix the parser."));
    const system = args[args.indexOf("--append-system-prompt") + 1] ?? "";
    assert.ok(system.startsWith(GROUNDING_BRIEF));
    assert.match(system, /Project: Fatigue of welds/);
  });

  it("says in both places that project.yaml could not be read, and still runs", async () => {
    const file = layoutPath(research, "projectFile");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "project: [unclosed");
    const args = await argsOf("Fix the parser.");
    const message = messageOf(args);
    assert.ok(message.startsWith(GROUNDING_BRIEF));
    assert.match(message, /project\.yaml could not be read/);
    assert.ok(message.indexOf("could not be read") < message.indexOf("Fix the parser."));
    assert.match(args[args.indexOf("--append-system-prompt") + 1] ?? "", /could not be read/);
  });

  it("limits the person's task text to 16000 characters, not the grounding that is added to it", async () => {
    writeProject(research, { schema: PROJECT_SCHEMA, project: { id: "p", title: "T" } });
    const args = await argsOf("x".repeat(16000));
    assert.ok(messageOf(args).length > 16000);
    await assert.rejects(argsOf("x".repeat(16001)), /1–16000 characters/);
  });
});
