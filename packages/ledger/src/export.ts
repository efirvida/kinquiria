/** The portable copy of a ledger: its files, its history, what its checks point to, and how to read them with no program. */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, normalize, sep } from "node:path";
import { type FileLedger, sha256Hex } from "./engine.js";

const writeDurable = (path: string, text: string) => writeFileSync(path, text, { flush: true });

/** Status of one check's evidence pointer in an export. */
export interface ExportedEvidence {
  readonly check: string;
  readonly path: string;
  readonly status: "copied" | "absent" | "refused" | "unresolved";
  readonly sha256?: string;
}

/**
 * Export a portable, self-describing package readable without any tool or
 * session (§11.3 portable copy, §12.2 readable output): current entity
 * files, the append-only event log, retained revisions, the journal and a
 * README + hashed manifest. The export is itself a working ledger: a fresh
 * FileLedger can reopen and reindex it.
 */
export async function exportReadable(
  ledger: FileLedger,
  targetDir: string,
  options: { evidenceRoot?: string } = {},
): Promise<{
  readonly entities: number;
  readonly events: number;
  readonly problems: readonly string[];
  readonly evidence: readonly ExportedEvidence[];
}> {
  const problems: string[] = [];
  mkdirSync(targetDir, { recursive: true });

  // Entity files: every top-level directory that is not the ledger metadata.
  let entityCount = 0;
  for (const entry of readdirSync(ledger.root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === "ledger") continue;
    cpSync(join(ledger.root, entry.name), join(targetDir, entry.name), { recursive: true });
    entityCount += readdirSync(join(targetDir, entry.name)).filter((name) =>
      name.endsWith(".json"),
    ).length;
  }
  // Evidence files that checks point to (source PDFs are never copied).
  const evidence = await exportEvidence(ledger, targetDir, options.evidenceRoot, problems);

  // Ledger metadata: events, revisions, journal, index hint.
  mkdirSync(join(targetDir, "ledger"), { recursive: true });
  for (const sub of ["events.jsonl", "revisions", "journal", "index"]) {
    const source = join(ledger.root, "ledger", sub);
    if (!existsSync(source)) {
      problems.push(`nothing to export for ledger/${sub}`);
      continue;
    }
    cpSync(source, join(targetDir, "ledger", sub), { recursive: true });
  }

  // README: how to read this without Pi.
  writeDurable(
    join(targetDir, "README.txt"),
    [
      "kinquiria research ledger — portable export",
      "",
      "This directory is a complete, tool-independent copy of a research ledger.",
      "",
      "Layout:",
      "  <kind-dir>/<ID>.json     current entity content (claims/, sources/, ...)",
      "  ledger/events.jsonl      append-only history: one JSON event per line, in order",
      "  ledger/journal/          durable phase records: <tx>.prepare.json / <tx>.commit.json",
      "  ledger/revisions/        exact admitted revision bytes, retained by content hash",
      "  ledger/index/watermark.json  last committed transaction (a hint, not an authority)",
      "  evidence/<path>          files that checks point to, when an evidence root was given",
      "                           (source PDFs are never included)",
      "  manifest.json            sha256 of every exported file, relative to this directory,",
      "                           and the status of every evidence pointer",
      "",
      "Invariants:",
      "  - events.jsonl is append-only. Corrections are new lines, never edits.",
      "  - The journal phases make every write recoverable: a prepare without a",
      "    commit is an interrupted operation, not an admitted one.",
      "  - ledger/index/ is a disposable projection. Any tool can rebuild state",
      "    from the entity files, the journal and events.jsonl alone.",
      "  - A committed transaction counts as admitted only when its commit record",
      "    exists AND its event line is present in events.jsonl.",
      "",
      "No session, model or runtime artifact is required to interpret any of this.",
      "",
    ].join("\n"),
  );

  // Manifest: hash every exported file, relative paths.
  const manifestFiles: Record<string, string> = {};
  const walk = (dir: string, rel: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const childRel = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(join(dir, entry.name), childRel);
      else if (entry.isFile())
        manifestFiles[childRel] = sha256Hex(readFileSync(join(dir, entry.name)));
    }
  };
  walk(targetDir, "");
  writeDurable(
    join(targetDir, "manifest.json"),
    `${JSON.stringify({ exportedAt: new Date().toISOString(), sourceRoot: ledger.root, files: manifestFiles, evidence }, null, 2)}\n`,
  );
  return { entities: entityCount, events: ledger.eventLines().length, problems, evidence };
}

/** Copy each indexed check's `evidence` file under `<target>/evidence/`, recording a status per pointer. */
async function exportEvidence(
  ledger: FileLedger,
  targetDir: string,
  evidenceRoot: string | undefined,
  problems: string[],
): Promise<ExportedEvidence[]> {
  await ledger.reindex();
  const pointers: { check: string; path: string }[] = [];
  for (const entity of ledger.indexedEntities()) {
    if (entity.kind !== "check") continue;
    const path = ledger.entityContent(entity.path)?.evidence;
    if (typeof path === "string") pointers.push({ check: entity.id, path });
  }
  pointers.sort((a, b) => a.check.localeCompare(b.check) || a.path.localeCompare(b.path));
  const evidenceDir = join(targetDir, "evidence");
  // An `evidence/` already copied from the ledger root is not ours to overwrite.
  const occupied = existsSync(evidenceDir);
  const results: ExportedEvidence[] = [];
  for (const { check, path } of pointers) {
    const entry = (status: ExportedEvidence["status"], sha256?: string): ExportedEvidence => ({
      check,
      path,
      status,
      ...(sha256 !== undefined ? { sha256 } : {}),
    });
    if (evidenceRoot === undefined) {
      results.push(entry("unresolved"));
      continue;
    }
    const rel = normalize(path);
    if (isAbsolute(path) || rel === ".." || rel.startsWith(`..${sep}`)) {
      problems.push(
        `evidence refused for check ${check}: ${path} is absolute or escapes the evidence root`,
      );
      results.push(entry("refused"));
      continue;
    }
    if (occupied) {
      problems.push(
        `evidence refused for check ${check}: ${path}; the ledger root already has an evidence/ directory`,
      );
      results.push(entry("refused"));
      continue;
    }
    const source = join(evidenceRoot, rel);
    if (!existsSync(source) || !statSync(source).isFile()) {
      problems.push(`evidence absent for check ${check}: ${path}`);
      results.push(entry("absent"));
      continue;
    }
    const bytes = readFileSync(source);
    const destination = join(evidenceDir, rel);
    mkdirSync(join(destination, ".."), { recursive: true });
    writeFileSync(destination, bytes);
    results.push(entry("copied", sha256Hex(bytes)));
  }
  return results;
}
