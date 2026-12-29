/**
 * What a data package says of itself (`ro-crate-metadata.json`, RO-Crate 1.0 to 1.2), read for a person: what it is, whose,
 * its files, and what came from what. It is written by somebody else: whatever is missing or strange is left out, and never
 * an error. An address is only an address: nothing here is fetched, and a path that leaves the package is marked and not used.
 */

/** A file or folder the package names. */
export interface CrateFile {
  readonly name: string;
  /** Its path from the folder of the package. Absent for what is on the web or outside the package. */
  readonly path?: string;
  readonly address?: string;
  /** It names a place outside the folder of the package. */
  readonly outside?: true;
  readonly folder?: true;
  readonly description?: string;
  readonly bytes?: number;
  /** 64 hex digits, lower case. */
  readonly sha256?: string;
}
/** Something that takes part in a step: a file of the package, or only its name. */
export interface CratePart {
  readonly name: string;
  readonly path?: string;
}
/** A step the package tells: what came out, with which programs, from what. */
export interface CrateStep {
  readonly results: readonly CratePart[];
  readonly programs: readonly CratePart[];
  readonly from: readonly CratePart[];
  /** As it is written: usually an ISO date. */
  readonly at?: string;
}
export interface CrateReading {
  readonly title: string;
  readonly description?: string;
  readonly people: readonly string[];
  readonly date?: string;
  readonly licence?: { readonly name: string; readonly address?: string };
  readonly address?: string;
  readonly files: readonly CrateFile[];
  readonly steps: readonly CrateStep[];
  readonly programs: readonly { readonly name: string; readonly version?: string }[];
}

/** Why there is nothing to show: it is not JSON, or it does not say which package it describes. */
export type CrateProblem = "json" | "package";

/** The most files and steps that are read: the rest of a package with more is left out. */
export const CRATE_MOST = 5000;

/** The most letters of a description. */
const MOST_WORDS = 600;

const NAMES = /(?:^|\/)ro-crate-metadata\.json(?:ld)?$/;
export const isCrateFile = (path: string): boolean => NAMES.test(path);

type Entity = Readonly<Record<string, unknown>>;
const isEntity = (value: unknown): value is Entity =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const many = (value: unknown): readonly unknown[] =>
  value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];
const idOf = (value: unknown): string | undefined =>
  isEntity(value) && typeof value["@id"] === "string" ? value["@id"] : undefined;

/** The first text of a value: a text, a number, or either inside `@value`. */
function textOf(value: unknown): string | undefined {
  for (const one of many(value)) {
    const plain = isEntity(one) ? one["@value"] : one;
    if (typeof plain === "number") return String(plain);
    if (typeof plain === "string" && plain.trim() !== "") return plain.trim();
  }
  return undefined;
}
/** A description as one paragraph: some packages give their whole README, with its HTML. */
function shortOf(value: unknown): string | undefined {
  const plain = textOf(value)
    ?.replace(/<[^<>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return undefined;
  if (plain.length <= MOST_WORDS) return plain;
  const cut = plain.slice(0, MOST_WORDS);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), MOST_WORDS / 2))}…`;
}
const isWeb = (text: string): boolean => /^https?:\/\/[^\s/]+/i.test(text);
const typesOf = (entity: Entity): readonly string[] =>
  many(entity["@type"]).flatMap((one) =>
    typeof one === "string"
      ? [one.slice(Math.max(one.lastIndexOf("/"), one.lastIndexOf(":")) + 1)]
      : [],
  );
const lastPart = (id: string): string => id.replace(/\/+$/, "").split(/[/#]/).at(-1) || id;

/** Where an id points: a path of the package, a page of the web, a place outside, or nothing that is a file. */
function placeOf(id: string): Pick<CrateFile, "path" | "address" | "outside"> | undefined {
  if (id.startsWith("#") || id.startsWith("_:") || id === "") return undefined;
  if (isWeb(id)) return { address: id };
  let path = id;
  try {
    path = decodeURIComponent(id);
  } catch {
    // A name with a lone "%" is written as it is.
  }
  if (/^[a-z][a-z\d+.-]+:/i.test(path) || /^[\\/]|\0|\\/.test(path)) return { outside: true };
  const parts = path.split("/").filter((part) => part !== "" && part !== ".");
  if (parts.length === 0) return undefined;
  return parts.includes("..") || /^[a-z]:/i.test(path)
    ? { outside: true }
    : { path: parts.join("/") };
}

export function parseCrate(text: string): CrateReading | { readonly problem: CrateProblem } {
  let whole: unknown;
  try {
    whole = JSON.parse(text);
  } catch {
    return { problem: "json" };
  }
  const graph = isEntity(whole) ? many(whole["@graph"]).filter(isEntity) : [];
  const byId = new Map<string, Entity>();
  for (const entity of graph) {
    const id = idOf(entity);
    if (id !== undefined && !byId.has(id)) byId.set(id, entity);
  }
  // The file describes itself, and says which thing it is about: that is the package.
  const descriptor = graph.find((entity) => isCrateFile(idOf(entity) ?? "") && idOf(entity.about));
  const rootId = idOf(descriptor?.about) ?? "./";
  const root = byId.get(rootId);
  if (root === undefined) return { problem: "package" };

  const entityOf = (value: unknown): Entity | undefined => byId.get(idOf(value) ?? "");
  const named = (value: unknown): string | undefined => {
    const id = idOf(value);
    const entity = entityOf(value) ?? (isEntity(value) ? value : undefined);
    const whole = [entity?.givenName, entity?.familyName].flatMap((one) => textOf(one) ?? []);
    return (
      textOf(entity?.name) ??
      (whole.length > 0 ? whole.join(" ") : undefined) ??
      (id === undefined ? textOf(value) : isWeb(id) ? id : lastPart(id))
    );
  };
  const names = (value: unknown): string[] => [
    ...new Set(many(value).flatMap((one) => named(one) ?? [])),
  ];

  const files = new Map<string, CrateFile>();
  const file = (id: string, entity: Entity | undefined): void => {
    const place = placeOf(id);
    if (place === undefined || id === rootId || isCrateFile(id) || files.size >= CRATE_MOST) return;
    const types = entity === undefined ? [] : typesOf(entity);
    const folder = types.includes("Dataset") || (types.length === 0 && id.endsWith("/"));
    const key = place.path ?? id;
    if (files.has(key)) return;
    const said = textOf(entity?.sha256)?.toLowerCase();
    const bytes = textOf(entity?.contentSize);
    const description = shortOf(entity?.description);
    files.set(key, {
      name: textOf(entity?.name) ?? textOf(entity?.alternateName) ?? place.path ?? lastPart(id),
      ...place,
      ...(folder ? { folder: true as const } : {}),
      ...(description === undefined ? {} : { description }),
      ...(bytes !== undefined && /^\d+$/.test(bytes) ? { bytes: Number(bytes) } : {}),
      ...(said !== undefined && /^[\da-f]{64}$/.test(said) ? { sha256: said } : {}),
    });
  };
  for (const part of many(root.hasPart)) {
    const id = idOf(part);
    if (id !== undefined) file(id, byId.get(id));
  }
  for (const [id, entity] of byId)
    if (typesOf(entity).some((type) => type === "File" || type === "MediaObject")) file(id, entity);

  const parts = (value: unknown): CratePart[] =>
    many(value).flatMap((one) => {
      const id = idOf(one);
      const path = id === undefined ? undefined : placeOf(id)?.path;
      const name = named(one);
      if (path !== undefined && files.has(path)) {
        // Some programs keep a result under its fingerprint, and give its real name beside it.
        const known = textOf(entityOf(one)?.alternateName);
        return [{ name: known ?? path, path }];
      }
      return name === undefined ? [] : [{ name }];
    });
  const actions = graph.filter((entity) => typesOf(entity).includes("CreateAction"));
  const steps = actions.slice(0, CRATE_MOST).flatMap((action): CrateStep[] => {
    const results = parts(action.result);
    const at = textOf(action.endTime) ?? textOf(action.startTime);
    if (results.length === 0) return [];
    return [
      {
        results,
        programs: parts(action.instrument),
        from: parts(action.object),
        ...(at === undefined ? {} : { at }),
      },
    ];
  });
  const programs = graph
    .filter((entity) => typesOf(entity).some((type) => type === "SoftwareApplication"))
    .flatMap((entity) => {
      const name = named(entity);
      const version = textOf(entity.softwareVersion) ?? textOf(entity.version);
      return name === undefined ? [] : [{ name, ...(version === undefined ? {} : { version }) }];
    });

  const licence = many(root.license)[0];
  const licenceName = named(licence);
  const licenceAddress = [idOf(licence), textOf(licence)].find((one) => one && isWeb(one));
  const description = shortOf(root.description);
  const date = textOf(root.datePublished);
  const address = [
    textOf(root.url),
    textOf(root.identifier),
    idOf(many(root.identifier)[0]),
    rootId,
  ].find((one) => one !== undefined && isWeb(one));
  // The package of a workflow often names its authors only in the workflow.
  const main = entityOf(many(root.mainEntity)[0]);
  const people = [root.author, root.creator, main?.author, main?.creator]
    .map(names)
    .find((some) => some.length > 0);
  return {
    title: textOf(root.name) ?? "",
    ...(description === undefined ? {} : { description }),
    people: people ?? [],
    ...(date === undefined ? {} : { date }),
    ...(licenceName === undefined
      ? {}
      : {
          licence: {
            name: licenceName,
            ...(licenceAddress === undefined ? {} : { address: licenceAddress }),
          },
        }),
    ...(address === undefined ? {} : { address }),
    files: [...files.values()],
    steps,
    programs,
  };
}
