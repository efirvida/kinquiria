/**
 * The `research` command (#56): check, hand off and build a record without
 * writing code. Exit codes: 0 ok, 1 the record has problems, 2 usage error or
 * not a ledger. Nothing here writes to a ledger.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  buildHandoff,
  describeDrift,
  FileLedger,
  renderHandoffMarkdown,
} from "@gentle-science/ledger";
import { buildManuscript } from "@gentle-science/writing";

export interface Io {
  out(text: string): void;
  err(text: string): void;
  readonly cwd: string;
}

const USAGE = `usage: research <command> [options]

  research check [ledger] [--json]
      Report drift and conflicts. Exit 1 when any; writes nothing.
  research handoff [ledger] [--library dir] [-o file] [--json]
      Print the handoff. Exit 1 when integrity is not ok; the handoff is still produced.
  research build <template> --out dir [--ledger dir] [--library dir] [--artifact-root dir]
      Build the manuscript into dir. Exit 1 when any placeholder cannot be resolved.

ledger defaults to the current directory. --library is the directory that holds
sources/<id>.json (handoff default: <ledger>/library). Exit 2 on a usage error
or when the directory is not a ledger.
`;

class UsageError extends Error {}

/**
 * Opens an existing ledger. Refuses before `FileLedger` is constructed, because
 * its constructor creates the ledger directories.
 */
function openLedger(dir: string): FileLedger {
  if (!existsSync(join(dir, "ledger", "journal")))
    throw new UsageError(`not a ledger: ${dir} (no ledger/journal)`);
  return new FileLedger(dir);
}

async function check(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { json: { type: "boolean" } },
  });
  if (positionals.length > 1) throw new UsageError("check takes at most one ledger");
  const root = resolve(io.cwd, positionals[0] ?? ".");
  const result = await openLedger(root).check();
  const ok = result.drift.length === 0 && result.conflicts.length === 0;
  const diffOf = (d: (typeof result.drift)[number]) =>
    d.kind === "content-hash-mismatch" && d.admittedByteHash ? describeDrift(root, d) : [];
  if (values.json) {
    const drift = result.drift.map((d) => {
      const diff = diffOf(d);
      return diff.length > 0 ? { ...d, diff } : d;
    });
    io.out(`${JSON.stringify({ ...result, drift }, null, 2)}\n`);
  } else if (ok) io.out("No drift or conflicts detected.\n");
  else {
    for (const d of result.drift) {
      io.out(`drift ${d.kind} ${d.path}${d.detail ? `: ${d.detail}` : ""}\n`);
      for (const line of diffOf(d)) io.out(`${line}\n`);
    }
    for (const c of result.conflicts) io.out(`conflict: ${c}\n`);
    io.out(`${result.drift.length} drift, ${result.conflicts.length} conflicts\n`);
  }
  return ok ? 0 : 1;
}

async function handoff(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      library: { type: "string" },
      output: { type: "string", short: "o" },
      json: { type: "boolean" },
    },
  });
  if (positionals.length > 1) throw new UsageError("handoff takes at most one ledger");
  const ledger = openLedger(resolve(io.cwd, positionals[0] ?? "."));
  const h = await buildHandoff(
    ledger,
    values.library ? { libraryRoot: resolve(io.cwd, values.library) } : {},
  );
  const text = values.json ? `${JSON.stringify(h, null, 2)}\n` : renderHandoffMarkdown(h);
  if (values.output) writeFileSync(resolve(io.cwd, values.output), text);
  else io.out(text);
  if (!h.integrity.ok) io.err("integrity not ok: resolve drift or conflicts first\n");
  return h.integrity.ok ? 0 : 1;
}

async function build(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      out: { type: "string" },
      ledger: { type: "string" },
      library: { type: "string" },
      "artifact-root": { type: "string" },
    },
  });
  if (positionals.length !== 1) throw new UsageError("build takes exactly one template");
  if (!values.out) throw new UsageError("build requires --out dir");
  const templatePath = resolve(io.cwd, positionals[0] as string);
  if (!existsSync(templatePath)) throw new UsageError(`template not found: ${templatePath}`);
  const ledger = openLedger(resolve(io.cwd, values.ledger ?? "."));
  const outDir = resolve(io.cwd, values.out);
  const r = await buildManuscript(ledger, readFileSync(templatePath, "utf8"), {
    outDir,
    ...(values.library ? { libraryRoot: resolve(io.cwd, values.library) } : {}),
    ...(values["artifact-root"] ? { artifactRoot: resolve(io.cwd, values["artifact-root"]) } : {}),
  });
  for (const p of r.problems) io.err(`${p.code} ${p.placeholder}: ${p.detail}\n`);
  io.out(`wrote ${join(outDir, "manuscript.md")} (${r.problems.length} problems)\n`);
  return r.ok ? 0 : 1;
}

const COMMANDS: Record<string, (argv: string[], io: Io) => Promise<number>> = {
  check,
  handoff,
  build,
};

export async function main(argv: readonly string[], io: Io): Promise<number> {
  const [command, ...rest] = argv;
  if (command === "--help" || command === "-h" || command === "help") {
    io.out(USAGE);
    return 0;
  }
  const run = command === undefined ? undefined : COMMANDS[command];
  try {
    if (!run) throw new UsageError(command ? `unknown command: ${command}` : "no command");
    return await run(rest, io);
  } catch (error) {
    // parseArgs reports unknown options and missing values as ERR_PARSE_ARGS_* TypeErrors.
    const code = (error as { code?: string }).code ?? "";
    if (error instanceof UsageError || code.startsWith("ERR_PARSE_ARGS")) {
      io.err(`research: ${(error as Error).message}\n\n${USAGE}`);
      return 2;
    }
    throw error;
  }
}
