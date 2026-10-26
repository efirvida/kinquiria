import {
  CREDENTIAL_NAMES,
  envCredentials,
  fileCredentials,
  validateCredentialValue,
} from "@gentle-science/discovery";
import { InvalidParams, MethodError } from "./errors.js";
import type { Methods } from "./methods.js";
import { configurationPath } from "./settings-store.js";

type Input = Methods["sources.credentials.set"]["params"]["credential"];
type Status = Methods["providers.list"]["result"]["providers"][number]["credential"];
export function createCredentialsStore(
  path: string,
  env: Readonly<Record<string, string | undefined>>,
  providerIds: () => readonly string[],
) {
  const additionalNames = () => providerIds().map((id) => `provider:${id}`);
  const store = fileCredentials(path, { env, additionalNames });
  const protect = <T>(fn: () => T): T => {
    configurationPath(path);
    try {
      return fn();
    } catch {
      throw new MethodError(
        "rejected",
        "Credentials store could not be accessed securely. Check owner-only permissions (directory 700, file 600).",
      );
    }
  };
  const get = (name: string) =>
    protect(() =>
      store.reference(name) === undefined ? envCredentials(env).get(name) : store.get(name),
    );
  const status = (name: string): Status =>
    protect(() => {
      const reference = store.reference(name);
      const set = get(name) !== undefined;
      if (reference?.kind === "environment")
        return { set, source: "environment", environment: reference.name };
      if (reference) return { set, source: "stored" };
      return set ? { set, source: "environment", environment: name } : { set, source: "none" };
    });
  const list = (): Methods["sources.credentials.list"]["result"] => ({
    credentials: CREDENTIAL_NAMES.map((name) => ({ name, ...status(name) })),
  });
  const set = (name: string, credential: Input) => {
    if (credential.kind === "value") {
      try {
        validateCredentialValue(credential.value);
      } catch {
        throw new InvalidParams(
          "Invalid credential value: expected 8 to 512 printable characters without spaces.",
        );
      }
    } else if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(credential.name))
      throw new InvalidParams("Invalid environment variable name.");
    protect(() =>
      credential.kind === "value"
        ? store.set(name, credential.value)
        : store.setEnvironment(name, credential.name),
    );
  };
  return {
    get,
    status,
    set,
    list,
    clear: (name: string) => protect(() => store.clear(name)),
    sourceSet(params: Methods["sources.credentials.set"]["params"]) {
      set(params.name, params.credential);
      return list();
    },
    sourceClear({ name }: Methods["sources.credentials.clear"]["params"]) {
      protect(() => store.clear(name));
      return list();
    },
    /** Values go only to signing/auth seams. Used to redact untrusted provider responses. */
    secrets: () =>
      [...CREDENTIAL_NAMES, ...additionalNames()].flatMap((name) => {
        const value = get(name);
        return value === undefined ? [] : [value];
      }),
    discovery: { get, names: () => CREDENTIAL_NAMES.filter((name) => get(name) !== undefined) },
  };
}
export type CredentialsStore = ReturnType<typeof createCredentialsStore>;
