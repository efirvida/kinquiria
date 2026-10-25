/**
 * Provider credentials — ADR-0008 decision 2.
 *
 * Values live in the environment or in a file only the owner can read, and are used to sign
 * requests. They are never written to a record, a coverage entry, a log or an error message,
 * and the model never handles one: a tool names the credential, a person supplies the value.
 */

import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";

/** Every credential a connector may ask for. Anything else is refused, so a store cannot be used as a general vault. */
export const CREDENTIAL_NAMES = [
  "CORE_API_KEY",
  "IEEE_XPLORE_API_KEY",
  "NCBI_API_KEY",
  "OPENALEX_API_KEY",
  "SCOPUS_API_KEY",
  "SEMANTIC_SCHOLAR_API_KEY",
  "SPRINGER_OA_API_KEY",
  "WOS_API_KEY",
] as const;
export type CredentialName = (typeof CREDENTIAL_NAMES)[number];

export function validateCredentialName(name: string): CredentialName {
  if (!(CREDENTIAL_NAMES as readonly string[]).includes(name))
    throw new Error(`unknown credential: ${name}`);
  return name as CredentialName;
}

/** Printable ASCII without spaces, 8 to 512 characters. The value is not echoed in the error. */
export function validateCredentialValue(value: string): string {
  if (!/^[\x21-\x7e]{8,512}$/.test(value)) {
    throw new Error(
      "invalid credential value: expected 8 to 512 printable characters without spaces",
    );
  }
  return value;
}

export interface CredentialStore {
  get(name: string): string | undefined;
  names(): string[];
}

export interface WritableCredentialStore extends CredentialStore {
  set(name: string, value: string): void;
  clear(name: string): void;
}

const isKnown = (name: string) => (CREDENTIAL_NAMES as readonly string[]).includes(name);
const isUsable = (value: unknown): value is string =>
  typeof value === "string" && /^[\x21-\x7e]{8,512}$/.test(value);

/** Credentials taken from environment variables of the same name. */
export function envCredentials(env: Readonly<Record<string, string | undefined>>): CredentialStore {
  const found = (name: string) =>
    isKnown(name) && isUsable(env[name]) ? (env[name] as string) : undefined;
  return {
    get: found,
    names: () => CREDENTIAL_NAMES.filter((name) => found(name) !== undefined),
  };
}

function readFileValues(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  if ((statSync(path).mode & 0o077) !== 0) {
    throw new Error(
      `credentials file permissions are too open: ${path} must be readable only by its owner (mode 600)`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`credentials file is not valid JSON: ${path}`);
  }
  const values: Record<string, string> = {};
  if (typeof parsed === "object" && parsed !== null) {
    for (const [name, value] of Object.entries(parsed))
      if (isKnown(name) && isUsable(value)) values[name] = value;
  }
  return values;
}

/** A JSON file written atomically with mode 600 inside a directory with mode 700. */
export function fileCredentials(path: string): WritableCredentialStore {
  const write = (values: Record<string, string>) => {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const temporary = `${path}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(values, null, 2)}\n`, { mode: 0o600 });
    chmodSync(temporary, 0o600);
    renameSync(temporary, path);
  };
  return {
    get: (name) => readFileValues(path)[name],
    names: () => CREDENTIAL_NAMES.filter((name) => name in readFileValues(path)),
    set(name, value) {
      validateCredentialName(name);
      validateCredentialValue(value);
      write({ ...readFileValues(path), [name]: value });
    },
    clear(name) {
      validateCredentialName(name);
      const { [name]: _removed, ...rest } = readFileValues(path);
      write(rest);
    },
  };
}

export interface CredentialStatus {
  readonly name: string;
  readonly set: boolean;
  /** Which store supplied it. Never the value. */
  readonly source?: string;
}

/** First store that has a name wins. Returns the values for use and a status that is safe to show. */
export function resolveCredentials(
  sources: readonly { readonly label: string; readonly store: CredentialStore }[],
  names: readonly string[],
): { values: Record<string, string>; status: CredentialStatus[] } {
  const values: Record<string, string> = {};
  const status: CredentialStatus[] = [];
  for (const name of names) {
    const hit = sources
      .map(({ label, store }) => ({ label, value: store.get(name) }))
      .find((entry) => entry.value !== undefined);
    if (hit?.value === undefined) status.push({ name, set: false });
    else {
      values[name] = hit.value;
      status.push({ name, set: true, source: hit.label });
    }
  }
  return { values, status };
}

/** Replace every occurrence of each secret. */
export function redact(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) if (secret !== "") out = out.split(secret).join("***");
  return out;
}
