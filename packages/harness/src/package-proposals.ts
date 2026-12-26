/**
 * Packages the agent suggests for the environments notebooks run in (ADR-0061, amendment of 2026-12-26).
 *
 * The agent names the packages, the environment and why. It is a pending line in the project's append-only
 * `package-proposals.jsonl`: nothing is downloaded and no environment changes. The application works out with pixi what would
 * change, shows it, and installs only when a person accepts. A set of packages that a person rejected is not suggested again.
 */
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { layoutPath } from "@kinquiria/core";

/** An environment's name, which is also its folder. */
export const ENVIRONMENT_NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/;
/** `numpy`, `numpy=2.1` or `numpy>=2,<3`: a name, then an optional version constraint. */
export const PACKAGE_SPEC = /^[A-Za-z0-9][A-Za-z0-9._-]*([<>=!~][A-Za-z0-9.*<>=!~, _-]*)?$/;
export const MAX_SUGGESTED_PACKAGES = 12;
export const MAX_PACKAGE_REASON = 240;
const LANGUAGES = ["python", "r"] as const;
/** The name of the first environment, when the project has chosen none. */
const FIRST_ENVIRONMENT = "default";

export interface PackageProposal {
  readonly id: string;
  readonly environment: string;
  readonly packages: readonly string[];
  readonly reason: string;
  /** What a new environment is for; it says nothing of one that exists. */
  readonly language?: (typeof LANGUAGES)[number];
  readonly model: string;
  readonly ts: string;
  readonly state: "pending" | "accepted" | "rejected";
}

type Event =
  | ({ readonly type: "proposed" } & Omit<PackageProposal, "state">)
  | {
      readonly type: "decided";
      readonly id: string;
      readonly state: "accepted" | "rejected";
      readonly by: string;
      readonly ts: string;
    };

const fileOf = (projectDir: string) => layoutPath(projectDir, "packageProposals");

function append(projectDir: string, event: Event): void {
  const file = fileOf(projectDir);
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(event)}\n`);
}

/** Every suggestion of the project with its state, oldest first. */
export function listPackageProposals(projectDir: string): PackageProposal[] {
  const file = fileOf(projectDir);
  if (!existsSync(file)) return [];
  const proposals = new Map<string, PackageProposal>();
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    const event = JSON.parse(line) as Event; // Corrupt storage must never read as empty.
    if (event.type === "proposed") {
      const { type: _type, ...facts } = event;
      proposals.set(event.id, { ...facts, state: "pending" });
      continue;
    }
    const target = proposals.get(event.id);
    if (target?.state === "pending") proposals.set(event.id, { ...target, state: event.state });
  }
  return [...proposals.values()];
}

function chosenEnvironment(projectDir: string): string {
  try {
    const stored = JSON.parse(readFileSync(layoutPath(projectDir, "environment"), "utf8")) as {
      default?: unknown;
    };
    if (typeof stored.default === "string" && ENVIRONMENT_NAME.test(stored.default))
      return stored.default;
  } catch {
    // The project has chosen none.
  }
  return FIRST_ENVIRONMENT;
}

export interface PackageProposalInput {
  readonly packages: readonly string[];
  readonly reason: string;
  readonly environment?: string;
  readonly language?: string;
}

/** Records what the agent suggests. The same packages for the same environment, still waiting, are the suggestion that waits. */
export function proposePackages(
  projectDir: string,
  input: PackageProposalInput,
  by: { readonly model: string | undefined; readonly now?: () => Date },
): PackageProposal {
  const model = by.model?.trim() ?? "";
  if (model === "") throw new Error("which model is working is not known, so nothing was recorded");
  const environment = input.environment ?? chosenEnvironment(projectDir);
  if (!ENVIRONMENT_NAME.test(environment)) throw new Error(`not an environment: ${environment}`);
  const packages = [...new Set(input.packages.map((pkg) => pkg.trim()))].sort();
  if (packages.length === 0 || packages.length > MAX_SUGGESTED_PACKAGES)
    throw new Error(`name from 1 to ${MAX_SUGGESTED_PACKAGES} packages`);
  for (const pkg of packages) if (!PACKAGE_SPEC.test(pkg)) throw new Error(`not a package: ${pkg}`);
  const reason = input.reason.replace(/\s+/gu, " ").trim();
  if (reason === "" || reason.length > MAX_PACKAGE_REASON)
    throw new Error(`say why in one sentence of at most ${MAX_PACKAGE_REASON} characters`);
  const language = LANGUAGES.find((one) => one === input.language);
  if (input.language !== undefined && language === undefined)
    throw new Error(`not a language an environment can be made for: ${input.language}`);
  const same = listPackageProposals(projectDir).filter(
    (one) => one.environment === environment && one.packages.join() === packages.join(),
  );
  const waiting = same.find(({ state }) => state === "pending");
  if (waiting !== undefined) return waiting;
  if (same.at(-1)?.state === "rejected")
    throw new Error("the person rejected these packages for this environment; do without them");
  const facts = {
    id: randomUUID(),
    environment,
    packages,
    reason,
    ...(language === undefined ? {} : { language }),
    model,
    ts: (by.now?.() ?? new Date()).toISOString(),
  };
  append(projectDir, { type: "proposed", ...facts });
  return { ...facts, state: "pending" };
}

/** A person's decision on one that waits. */
export function decidePackageProposal(
  projectDir: string,
  id: string,
  state: "accepted" | "rejected",
  by: { readonly person: string; readonly now: Date },
): void {
  append(projectDir, { type: "decided", id, state, by: by.person, ts: by.now.toISOString() });
}
