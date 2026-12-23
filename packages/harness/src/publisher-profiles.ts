/**
 * Publisher profiles, loaded from files — ADR-0070. A profile is a YAML document in the shape of
 * `schemas/publisher-profile.schema.json` (documented in `schemas/publisher-profile.md`). Three folders
 * hold them: the app's own (shipped), the person's (for every project) and the project's. For one `id` the
 * project's wins, then the person's, then the shipped one. A file that does not validate is reported with
 * its path and its reason and is ignored: it never stops a pass and never disables a shipped profile.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { layoutPath } from "@kinquiria/core";
import type { LoadedProfile, ProfileOrigin, PublisherProfile } from "@kinquiria/discovery";
import { parse } from "yaml";

/** Every field a profile may have; the schema file lists the same ones. */
export const PROFILE_FIELDS = [
  "id",
  "name",
  "version",
  "verified",
  "doiPrefixes",
  "hosts",
  "ids",
  "fullText",
  "checks",
  "minIntervalMs",
  "timeoutMs",
] as const;

const ID = /^[a-z0-9][a-z0-9-]{0,62}$/;
const DOI_PREFIX = /^10\.\d{4,9}$/;
const HOST = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const ID_NAME = /^[A-Za-z][A-Za-z0-9]*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

/** Validate a parsed document. Throws a message naming the first problem. */
export function validateProfile(value: unknown): PublisherProfile {
  if (!object(value)) throw new Error("a profile must be a mapping");
  for (const key of Object.keys(value))
    if (!(PROFILE_FIELDS as readonly string[]).includes(key))
      throw new Error(`unknown field ${key}`);
  if (typeof value.id !== "string" || !ID.test(value.id))
    throw new Error("id must be lowercase letters, digits and hyphens");
  if (typeof value.name !== "string" || value.name.trim() === "")
    throw new Error("name is required");
  if (value.version !== undefined && !integer(value.version, 1, 1_000_000))
    throw new Error("version must be a whole number from 1");
  if (
    value.verified !== undefined &&
    value.verified !== null &&
    !(typeof value.verified === "string" && DATE.test(value.verified))
  )
    throw new Error("verified must be a date (YYYY-MM-DD) or null");
  const strings = (field: "doiPrefixes" | "hosts", test: RegExp): readonly string[] | undefined => {
    const list = value[field];
    if (list === undefined) return undefined;
    if (
      !Array.isArray(list) ||
      !list.every((item) => typeof item === "string" && test.test(item.toLowerCase()))
    )
      throw new Error(
        field === "doiPrefixes"
          ? "doiPrefixes must be a list of DOI prefixes such as 10.1016"
          : "hosts must be a list of hosts (www.example.org) or subdomain patterns (*.example.org)",
      );
    return list.map((item: string) => item.toLowerCase());
  };
  const doiPrefixes = strings("doiPrefixes", DOI_PREFIX);
  const hosts = strings("hosts", HOST);
  if ((doiPrefixes ?? []).length === 0 && (hosts ?? []).length === 0)
    throw new Error("a profile needs doiPrefixes or hosts to match works");
  const ids: Record<string, string> = {};
  if (value.ids !== undefined) {
    if (!object(value.ids)) throw new Error("ids must be a mapping");
    for (const [name, pattern] of Object.entries(value.ids)) {
      if (!ID_NAME.test(name) || name === "doi")
        throw new Error(`ids.${name} is not a usable name`);
      let groups = 0;
      try {
        groups =
          typeof pattern === "string" ? (new RegExp(`${pattern}|`).exec("")?.length ?? 1) - 1 : 0;
      } catch {
        groups = 0;
      }
      if (typeof pattern !== "string" || groups < 1)
        throw new Error(`ids.${name} must be a regular expression with a group that takes the id`);
      ids[name] = pattern;
    }
  }
  const fullText: { url: string; expect: "pdf" | "jats" }[] = [];
  if (value.fullText !== undefined) {
    if (!Array.isArray(value.fullText)) throw new Error("fullText must be a list");
    for (const entry of value.fullText) {
      if (!object(entry) || typeof entry.url !== "string")
        throw new Error("each fullText entry needs a url");
      if (!entry.url.startsWith("https://"))
        throw new Error(`fullText ${entry.url} must be an https address`);
      if (entry.expect !== "pdf" && entry.expect !== "jats")
        throw new Error("fullText expect must be pdf or jats");
      for (const [, name] of entry.url.matchAll(/\{([^}]*)\}/g))
        if (name !== "doi" && !(name !== undefined && name in ids))
          throw new Error(`fullText ${entry.url} uses {${name}}, which nothing defines`);
      fullText.push({ url: entry.url, expect: entry.expect });
    }
  }
  if (value.checks !== undefined && typeof value.checks !== "boolean")
    throw new Error("checks must be true or false");
  if (value.minIntervalMs !== undefined && !integer(value.minIntervalMs, 0, 600_000))
    throw new Error("minIntervalMs must be milliseconds from 0 to 600000");
  if (value.timeoutMs !== undefined && !integer(value.timeoutMs, 1_000, 600_000))
    throw new Error("timeoutMs must be milliseconds from 1000 to 600000");
  return {
    id: value.id,
    name: value.name.trim(),
    version: (value.version as number | undefined) ?? 1,
    verified: (value.verified as string | null | undefined) ?? null,
    ...(doiPrefixes === undefined ? {} : { doiPrefixes }),
    ...(hosts === undefined ? {} : { hosts }),
    ...(value.ids === undefined ? {} : { ids }),
    ...(value.fullText === undefined ? {} : { fullText }),
    ...(value.checks === undefined ? {} : { checks: value.checks }),
    ...(value.minIntervalMs === undefined ? {} : { minIntervalMs: value.minIntervalMs as number }),
    ...(value.timeoutMs === undefined ? {} : { timeoutMs: value.timeoutMs as number }),
  };
}

export interface ProfileProblem {
  readonly path: string;
  readonly reason: string;
}

export interface LoadedProfiles {
  /** In precedence order: the project's, then the person's, then the shipped; the order profiles match in. */
  readonly profiles: readonly LoadedProfile[];
  readonly problems: readonly ProfileProblem[];
}

export interface ProfileFolders {
  readonly shipped?: string;
  readonly user?: string;
  readonly project?: string;
}

/** The profiles the app carries: `publisher-profiles/` beside `dist/` and `schemas/` of this package. */
export const shippedProfilesDir = (): string =>
  join(dirname(fileURLToPath(import.meta.url)), "..", "publisher-profiles");

/** The project's own profiles travel with it, in the application folder of the layout (ADR-0067). */
export const projectProfilesDir = (projectDir: string): string =>
  layoutPath(projectDir, "applicationFolder", "publisher-profiles");

/** The user's folder, from the app data folder. */
export const userProfilesDir = (appData: string): string => join(appData, "publisher-profiles");

/** The three folders for one project: the shipped, the person's under `appData`, the project's. */
export const profileFolders = (options: {
  appData?: string;
  projectDir?: string;
}): ProfileFolders => ({
  shipped: shippedProfilesDir(),
  ...(options.appData === undefined ? {} : { user: userProfilesDir(options.appData) }),
  ...(options.projectDir === undefined ? {} : { project: projectProfilesDir(options.projectDir) }),
});

function readFolder(
  dir: string | undefined,
  origin: ProfileOrigin,
  problems: ProfileProblem[],
): LoadedProfile[] {
  if (dir === undefined || !existsSync(dir)) return [];
  let names: string[];
  try {
    names = readdirSync(dir)
      .filter((name) => /\.ya?ml$/i.test(name))
      .sort();
  } catch (error) {
    problems.push({ path: dir, reason: (error as Error).message });
    return [];
  }
  const found: LoadedProfile[] = [];
  for (const name of names) {
    const path = join(dir, name);
    try {
      const profile = validateProfile(parse(readFileSync(path, "utf8")));
      if (found.some((other) => other.id === profile.id))
        throw new Error(`the profile ${profile.id} is already defined by an earlier file here`);
      found.push({ ...profile, origin, path });
    } catch (error) {
      problems.push({ path, reason: (error as Error).message });
    }
  }
  return found;
}

/** Read the three folders. A bad file is a problem in the result, never an exception. */
export function loadPublisherProfiles(folders: ProfileFolders): LoadedProfiles {
  const problems: ProfileProblem[] = [];
  const profiles: LoadedProfile[] = [];
  const seen = new Set<string>();
  for (const [dir, origin] of [
    [folders.project, "project"],
    [folders.user, "user"],
    [folders.shipped, "shipped"],
  ] as const) {
    for (const profile of readFolder(dir, origin, problems)) {
      if (seen.has(profile.id)) continue;
      seen.add(profile.id);
      profiles.push(profile);
    }
  }
  return { profiles, problems };
}
