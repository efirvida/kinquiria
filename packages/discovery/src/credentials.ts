/**
 * Provider credentials — ADR-0008 decision 2.
 *
 * Values live in the environment or in a file only the owner can read, and are used to sign
 * requests. They are never written to a record, a coverage entry, a log or an error message,
 * and the model never handles one: a tool names the credential, a person supplies the value.
 */

import {
  chmodSync,
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  type Stats,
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
  /** Store only a variable name, never its resolved value. */
  setEnvironment(name: string, variable: string): void;
  reference(name: string): { kind: "value" } | { kind: "environment"; name: string } | undefined;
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

type StoredCredential = string | { environment: string };

/**
 * Only the account can read it. Windows has no such modes: there the file is in the folder of the account, which the system
 * already keeps from the others.
 */
const isPrivate = (info: Stats, mode: number): boolean =>
  process.platform === "win32" || (info.mode & 0o777) === mode;

/** Exact owner-only modes, no links, and the current account owns the object. */
function ownerOnly(path: string, directory: boolean): void {
  const info = lstatSync(path);
  if (
    info.isSymbolicLink() ||
    (directory ? !info.isDirectory() : !info.isFile()) ||
    !isPrivate(info, directory ? 0o700 : 0o600) ||
    (process.getuid !== undefined && info.uid !== process.getuid())
  )
    throw new Error("credentials permissions must be owner-only (directory 700, file 600)");
}

function readFileValues(path: string): Record<string, StoredCredential> {
  if (!existsSync(path)) return {};
  ownerOnly(dirname(path), true);
  ownerOnly(path, false);
  let parsed: unknown;
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || !isPrivate(info, 0o600) || info.nlink !== 1)
      throw new Error("credentials permissions must be owner-only");
    parsed = JSON.parse(readFileSync(fd, "utf8"));
  } catch {
    throw new Error("credentials file cannot be read securely");
  } finally {
    closeSync(fd);
  }
  const values: Record<string, StoredCredential> = {};
  if (typeof parsed === "object" && parsed !== null) {
    for (const [name, value] of Object.entries(parsed)) {
      if (isUsable(value)) values[name] = value;
      else if (
        value &&
        typeof value === "object" &&
        "environment" in value &&
        typeof value.environment === "string" &&
        /^[A-Za-z_][A-Za-z0-9_]*$/.test(value.environment)
      )
        values[name] = { environment: value.environment };
    }
  }
  return values;
}

/** A JSON file written atomically with mode 600 inside a directory with mode 700. */
export function fileCredentials(
  path: string,
  options: {
    readonly env?: Readonly<Record<string, string | undefined>>;
    /** Host-owned additional credential identifiers. The default remains connector-only. */
    readonly additionalNames?: readonly string[] | (() => readonly string[]);
  } = {},
): WritableCredentialStore {
  const extra = options.additionalNames;
  // Evaluated on every use: providers added by plugins appear after the store is created.
  const allNames = (): readonly string[] => [
    ...CREDENTIAL_NAMES,
    ...(typeof extra === "function" ? extra() : (extra ?? [])),
  ];
  const checkName = (name: string) => {
    if (!allNames().includes(name)) throw new Error("unknown credential name");
  };
  const read = () =>
    Object.fromEntries(
      Object.entries(readFileValues(path)).filter(([name]) => allNames().includes(name)),
    );
  const write = (values: Record<string, StoredCredential>) => {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    ownerOnly(dirname(path), true);
    if (existsSync(path)) ownerOnly(path, false);
    const temporary = `${path}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(values, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    chmodSync(temporary, 0o600);
    ownerOnly(temporary, false);
    renameSync(temporary, path);
    ownerOnly(path, false);
  };
  return {
    get(name) {
      if (!allNames().includes(name)) return undefined;
      const stored = read()[name];
      const value =
        typeof stored === "string"
          ? stored
          : stored
            ? options.env?.[stored.environment]
            : undefined;
      return isUsable(value) ? value : undefined;
    },
    names: () => allNames().filter((name) => name in read()),
    reference(name) {
      const stored = read()[name];
      return stored === undefined
        ? undefined
        : typeof stored === "string"
          ? { kind: "value" }
          : { kind: "environment", name: stored.environment };
    },
    set(name, value) {
      checkName(name);
      validateCredentialValue(value);
      write({ ...read(), [name]: value });
    },
    setEnvironment(name, variable) {
      checkName(name);
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable))
        throw new Error("invalid environment variable name");
      write({ ...read(), [name]: { environment: variable } });
    },
    clear(name) {
      checkName(name);
      const { [name]: _removed, ...rest } = read();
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

/** A provider's key as the application and the tools look for it: the person's store, the environment, then the file. */
export function providerKey(
  name: CredentialName,
  from: {
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly credentialsPath?: string;
    readonly credentials?: CredentialStore;
  },
): string | undefined {
  return (
    from.credentials?.get(name) ??
    envCredentials(from.env).get(name) ??
    (from.credentialsPath === undefined
      ? undefined
      : fileCredentials(from.credentialsPath, { env: from.env }).get(name))
  );
}
