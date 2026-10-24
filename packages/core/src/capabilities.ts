/**
 * The capability manifest — ARCHITECTURE.md §10.2.
 *
 * Every capability declares this manifest; it is what makes automatic
 * provenance, model routing, context budgeting and chain type-checking
 * possible. `schemas/capability.schema.json` is the contract and this module
 * enforces it: nothing more, nothing less. A test reads the schema from disk and
 * fails if the lists and patterns below drift from it.
 *
 * The schema constrains `namespace` by pattern and by the namespace enum below;
 * it does not tie the id prefix to the namespace, so neither does this module.
 */

import { ALL_ENTITY_KINDS, type EntityKind } from "./entities.js";
import type { ValidationProblem } from "./events.js";

/** Dotted identifier, for example `lit.search` or `evidence.extract_claims`. */
export const CAPABILITY_ID_PATTERN = "^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9_]*)+$";
export const NAMESPACE_PATTERN = "^[a-z][a-z0-9-]*$";

/**
 * Namespaces of the capability taxonomy, ARCHITECTURE.md §10.3. §10.4's
 * system-prompt list names 11 of them; §10.3 also uses bib, cite, journal,
 * manuscript and table, so the enum is the union. Adding one is an additive
 * schema change (§23.4).
 */
export const CAPABILITY_NAMESPACES = [
  "bib",
  "cite",
  "code",
  "compute",
  "data",
  "doc",
  "evidence",
  "figure",
  "hpc",
  "journal",
  "lit",
  "manuscript",
  "math",
  "prov",
  "render",
  "table",
] as const;

export const CAPABILITY_KINDS = ["primitive", "method", "chain"] as const;
export const EMITS_DERIVATION_VALUES = ["required", "optional", "none"] as const;
export const DETERMINISM_VALUES = ["deterministic", "stochastic"] as const;
export const NETWORK_VALUES = ["none", "optional", "required"] as const;
export const MODEL_TIERS = ["none", "cheap", "balanced", "strong", "reasoning", "coding"] as const;
export const MONEY_LEVELS = ["none", "low", "medium", "high"] as const;
export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export const ORACLE_KINDS = ["metric_compare", "checksum", "schema", "none"] as const;

export type CapabilityKind = (typeof CAPABILITY_KINDS)[number];
export type EmitsDerivation = (typeof EMITS_DERIVATION_VALUES)[number];
export type Determinism = (typeof DETERMINISM_VALUES)[number];
export type NetworkNeed = (typeof NETWORK_VALUES)[number];
export type ModelTier = (typeof MODEL_TIERS)[number];
export type MoneyLevel = (typeof MONEY_LEVELS)[number];
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];
export type OracleKind = (typeof ORACLE_KINDS)[number];

export interface CapabilityCost {
  readonly model?: ModelTier;
  readonly tokens?: number;
  readonly wallSeconds?: number;
  readonly money?: MoneyLevel;
}

export interface ModelProfileEntry {
  readonly model?: string;
  readonly thinking?: ThinkingLevel;
}

export interface CapabilityOracle {
  readonly kind?: OracleKind;
  readonly description?: string;
}

/** What every capability must declare. */
export interface CapabilityManifest {
  readonly capability: string;
  readonly namespace: string;
  readonly version: string;
  readonly description: string;
  readonly kind: CapabilityKind;
  readonly produces: readonly EntityKind[];
  readonly consumes: readonly EntityKind[];
  readonly emitsDerivation: EmitsDerivation;
  /** Declares variability. It does not by itself make a result a check (P6, ADR-0001). */
  readonly determinism: Determinism;
  readonly network: NetworkNeed;
  readonly auth?: readonly string[];
  readonly cost?: CapabilityCost;
  readonly modelProfile?: Readonly<Record<string, ModelProfileEntry>>;
  readonly oracle?: CapabilityOracle;
  readonly fallbackWhenUnavailable?: string;
  readonly limitations?: string;
}

const REQUIRED_FIELDS = [
  "capability",
  "namespace",
  "version",
  "description",
  "kind",
  "produces",
  "consumes",
  "emitsDerivation",
  "determinism",
  "network",
] as const;

const TOP_LEVEL_FIELDS: ReadonlySet<string> = new Set([
  ...REQUIRED_FIELDS,
  "auth",
  "cost",
  "modelProfile",
  "oracle",
  "fallbackWhenUnavailable",
  "limitations",
]);

const ID_REGEX = new RegExp(CAPABILITY_ID_PATTERN);
const NAMESPACE_REGEX = new RegExp(NAMESPACE_PATTERN);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `undefined` counts as absent, as it does once the value is serialised to JSON. */
function isPresent(object: Record<string, unknown>, key: string): boolean {
  return object[key] !== undefined;
}

function checkEnum(
  value: unknown,
  allowed: readonly string[],
  path: string,
  problems: ValidationProblem[],
): void {
  if (!allowed.includes(value as string)) {
    problems.push({ path, message: `must be one of: ${allowed.join(", ")}` });
  }
}

function checkNonEmptyString(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (typeof value !== "string" || value.length < 1) {
    problems.push({ path, message: "must be a non-empty string" });
  }
}

function checkOptionalString(
  object: Record<string, unknown>,
  key: string,
  path: string,
  problems: ValidationProblem[],
): void {
  if (isPresent(object, key) && typeof object[key] !== "string") {
    problems.push({ path: `${path}.${key}`, message: "must be a string" });
  }
}

function checkNoExtraKeys(
  object: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  path: string,
  problems: ValidationProblem[],
): void {
  for (const key of Object.keys(object)) {
    if (!allowed.has(key) && isPresent(object, key)) {
      problems.push({ path: `${path}.${key}`, message: "is not an allowed property" });
    }
  }
}

function checkEntityKinds(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (!Array.isArray(value)) {
    problems.push({ path, message: "must be an array of entity kinds" });
    return;
  }
  value.forEach((entry, index) => {
    if (!ALL_ENTITY_KINDS.includes(entry as EntityKind)) {
      problems.push({
        path: `${path}[${index}]`,
        message: `unknown entity kind: ${describe(entry)}`,
      });
    }
  });
}

/** Render a rejected value for a message without ever throwing (symbols, bigint, cycles). */
function describe(value: unknown): string {
  return typeof value === "string" ? value : typeof value;
}

function checkCost(value: unknown, problems: ValidationProblem[]): void {
  const path = "$.cost";
  if (!isPlainObject(value)) {
    problems.push({ path, message: "must be an object" });
    return;
  }
  checkNoExtraKeys(value, new Set(["model", "tokens", "wallSeconds", "money"]), path, problems);
  if (isPresent(value, "model")) checkEnum(value.model, MODEL_TIERS, `${path}.model`, problems);
  if (
    isPresent(value, "tokens") &&
    !(Number.isInteger(value.tokens) && (value.tokens as number) >= 0)
  ) {
    problems.push({ path: `${path}.tokens`, message: "must be an integer >= 0" });
  }
  if (
    isPresent(value, "wallSeconds") &&
    !(
      typeof value.wallSeconds === "number" &&
      Number.isFinite(value.wallSeconds) &&
      value.wallSeconds >= 0
    )
  ) {
    problems.push({ path: `${path}.wallSeconds`, message: "must be a number >= 0" });
  }
  if (isPresent(value, "money")) checkEnum(value.money, MONEY_LEVELS, `${path}.money`, problems);
}

function checkModelProfile(value: unknown, problems: ValidationProblem[]): void {
  const path = "$.modelProfile";
  if (!isPlainObject(value)) {
    problems.push({ path, message: "must be an object" });
    return;
  }
  const entryKeys: ReadonlySet<string> = new Set(["model", "thinking"]);
  for (const [name, entry] of Object.entries(value)) {
    const at = `${path}.${name}`;
    if (!isPlainObject(entry)) {
      problems.push({ path: at, message: "must be an object" });
      continue;
    }
    checkNoExtraKeys(entry, entryKeys, at, problems);
    checkOptionalString(entry, "model", at, problems);
    if (isPresent(entry, "thinking")) {
      checkEnum(entry.thinking, THINKING_LEVELS, `${at}.thinking`, problems);
    }
  }
}

function checkOracle(value: unknown, problems: ValidationProblem[]): void {
  const path = "$.oracle";
  if (!isPlainObject(value)) {
    problems.push({ path, message: "must be an object" });
    return;
  }
  checkNoExtraKeys(value, new Set(["kind", "description"]), path, problems);
  if (isPresent(value, "kind")) checkEnum(value.kind, ORACLE_KINDS, `${path}.kind`, problems);
  checkOptionalString(value, "description", path, problems);
}

/**
 * Validate a capability manifest against `capability.schema.json`.
 *
 * Returns every problem found rather than throwing, so an author fixing a
 * manifest sees all of what is wrong at once. An empty array means the manifest
 * is well-formed. Problems are ordered: missing required fields first, then
 * field checks in schema order, then unknown properties.
 *
 * This validates STRUCTURE only. Whether a declared `determinism` is honest, or
 * whether `produces` matches what the code emits, is not checkable here.
 */
export function validateCapability(value: unknown): readonly ValidationProblem[] {
  const problems: ValidationProblem[] = [];

  if (!isPlainObject(value)) {
    return [{ path: "$", message: "capability manifest must be an object" }];
  }

  for (const key of REQUIRED_FIELDS) {
    if (!isPresent(value, key)) problems.push({ path: `$.${key}`, message: "is required" });
  }

  if (isPresent(value, "capability")) {
    if (typeof value.capability !== "string" || !ID_REGEX.test(value.capability)) {
      problems.push({
        path: "$.capability",
        message: `must match ${CAPABILITY_ID_PATTERN}, for example lit.search`,
      });
    }
  }
  if (isPresent(value, "namespace")) {
    if (typeof value.namespace !== "string" || !NAMESPACE_REGEX.test(value.namespace)) {
      problems.push({ path: "$.namespace", message: `must match ${NAMESPACE_PATTERN}` });
    } else if (!(CAPABILITY_NAMESPACES as readonly string[]).includes(value.namespace)) {
      problems.push({ path: "$.namespace", message: `unknown namespace: ${value.namespace}` });
    }
  }
  if (isPresent(value, "version")) checkNonEmptyString(value.version, "$.version", problems);
  if (isPresent(value, "description")) {
    checkNonEmptyString(value.description, "$.description", problems);
  }
  if (isPresent(value, "kind")) checkEnum(value.kind, CAPABILITY_KINDS, "$.kind", problems);
  if (isPresent(value, "produces")) checkEntityKinds(value.produces, "$.produces", problems);
  if (isPresent(value, "consumes")) checkEntityKinds(value.consumes, "$.consumes", problems);
  if (isPresent(value, "emitsDerivation")) {
    checkEnum(value.emitsDerivation, EMITS_DERIVATION_VALUES, "$.emitsDerivation", problems);
  }
  if (isPresent(value, "determinism")) {
    checkEnum(value.determinism, DETERMINISM_VALUES, "$.determinism", problems);
  }
  if (isPresent(value, "network")) checkEnum(value.network, NETWORK_VALUES, "$.network", problems);

  if (isPresent(value, "auth")) {
    if (!Array.isArray(value.auth)) {
      problems.push({ path: "$.auth", message: "must be an array of strings" });
    } else {
      value.auth.forEach((entry, index) => {
        if (typeof entry !== "string") {
          problems.push({ path: `$.auth[${index}]`, message: "must be a string" });
        }
      });
    }
  }
  if (isPresent(value, "cost")) checkCost(value.cost, problems);
  if (isPresent(value, "modelProfile")) checkModelProfile(value.modelProfile, problems);
  if (isPresent(value, "oracle")) checkOracle(value.oracle, problems);
  checkOptionalString(value, "fallbackWhenUnavailable", "$", problems);
  checkOptionalString(value, "limitations", "$", problems);

  checkNoExtraKeys(value, TOP_LEVEL_FIELDS, "$", problems);

  return problems;
}

/** Convenience predicate for callers that only need a boolean. */
export function isValidCapability(value: unknown): value is CapabilityManifest {
  return validateCapability(value).length === 0;
}
