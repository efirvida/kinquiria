/**
 * The project descriptor — ADR-0025. `project.yaml` (where `layout` puts it) tells the agent where
 * everything is, so it never has to ask. Paths, names and descriptions only: no secrets and no
 * research content. A file with an unknown major version is rejected, not interpreted, and keys
 * this code does not know are kept when it rewrites the file.
 */

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { defaultLocations, layoutPath } from "@kinquiria/core";
import { writeWhole } from "@kinquiria/core/write-file";
import { inboxRecords, type LibraryPolicy } from "@kinquiria/library";
import { parse, parseDocument, stringify } from "yaml";
import { RETRIEVAL_ADVICE } from "./delegation/grounding.js";
import {
  migrateProjectLibraries,
  PROJECT_LIBRARY_CONFIGURATION,
  projectLibrarySelection,
} from "./project-libraries.js";

export const PROJECT_SCHEMA = "kinquiria.project/1";
const SCHEMA_FAMILY = "kinquiria.project/";

export interface ProjectLibrary extends LibraryPolicy {
  readonly id: string;
  readonly name?: string;
  /** Relative to the project when inside it, absolute otherwise. */
  readonly root?: string;
  readonly role?: string;
  readonly description?: string;
}

export interface ProjectLocation {
  readonly path: string;
  readonly description?: string;
}

export interface ProjectDescriptor {
  readonly schema: typeof PROJECT_SCHEMA;
  readonly project: {
    readonly id?: string;
    readonly title: string;
    readonly field?: string;
    readonly languages?: readonly string[];
    readonly description?: string;
  };
  readonly libraries?: readonly ProjectLibrary[];
  readonly library_configuration?: typeof PROJECT_LIBRARY_CONFIGURATION;
  readonly locations?: Readonly<Record<string, ProjectLocation>>;
  readonly conventions?: {
    readonly citation_style?: string;
    readonly notes?: readonly string[];
  };
  readonly knowledge_sources?: readonly { readonly tool: string; readonly use: string }[];
  readonly [unknown: string]: unknown;
}

export const PROJECT_SECTIONS = [
  "project",
  "libraries",
  "locations",
  "conventions",
  "knowledge_sources",
] as const;
export type ProjectSection = (typeof PROJECT_SECTIONS)[number];

/** Where the agent looks, in order (ADR-0026 decision 1). Tools are named, never described at length. */
export const DEFAULT_KNOWLEDGE_SOURCES = Object.freeze([
  {
    tool: "memory_search",
    use: "What the person already said in this project's conversations. A reminder, not evidence.",
  },
  {
    tool: "library_retrieve",
    use: "Evidence from the project's libraries. Try first for any literature question.",
  },
  { tool: "workspace_search", use: "Notes, proposals, claims and references of this project." },
  {
    tool: "discovery_search",
    use: "Online bibliographic search, only when the above have no evidence.",
  },
]);

/** The list the first release froze into project.yaml; a file that still has it gets the current one. */
const LEGACY_KNOWLEDGE_SOURCES = [
  {
    tool: "library_retrieve",
    use: "Evidence from the project's libraries. Try first for any literature question.",
  },
  { tool: "workspace_search", use: "Notes, proposals, claims and references of this project." },
  {
    tool: "discover_search",
    use: "Online bibliographic search, only when the above have no evidence.",
  },
];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

/** Validate a parsed document. Throws a message naming the first problem. */
export function validateProject(value: unknown): ProjectDescriptor {
  if (!object(value)) throw new Error("project.yaml must be a mapping");
  const schema = value.schema;
  if (typeof schema !== "string" || !schema.startsWith(SCHEMA_FAMILY))
    throw new Error(`project.yaml needs schema: ${PROJECT_SCHEMA}`);
  if (schema !== PROJECT_SCHEMA)
    throw new Error(
      `project.yaml schema ${schema} is not supported (this app reads ${PROJECT_SCHEMA})`,
    );
  if (!object(value.project) || !text(value.project.title))
    throw new Error("project.yaml: project.title is required");
  if (
    value.library_configuration !== undefined &&
    value.library_configuration !== PROJECT_LIBRARY_CONFIGURATION
  )
    throw new Error("project.yaml: unsupported library_configuration");
  if (value.libraries !== undefined) {
    if (!Array.isArray(value.libraries)) throw new Error("project.yaml: libraries must be a list");
    const seen = new Set<string>();
    for (const entry of value.libraries) {
      if (!object(entry) || !text(entry.id) || (entry.root !== undefined && !text(entry.root)))
        throw new Error("project.yaml: each library needs an id and a valid optional root");
      if (seen.has(entry.id)) throw new Error(`project.yaml: duplicate library ${entry.id}`);
      seen.add(entry.id);
    }
  }
  if (value.locations !== undefined) {
    if (!object(value.locations)) throw new Error("project.yaml: locations must be a mapping");
    for (const [name, entry] of Object.entries(value.locations))
      if (!object(entry) || !text(entry.path))
        throw new Error(`project.yaml: location ${name} needs a path`);
  }
  if (value.knowledge_sources !== undefined) {
    if (!Array.isArray(value.knowledge_sources))
      throw new Error("project.yaml: knowledge_sources must be a list");
    for (const entry of value.knowledge_sources)
      if (!object(entry) || !text(entry.tool) || !text(entry.use))
        throw new Error("project.yaml: each knowledge source needs a tool and a use");
  }
  projectLibrarySelection(value as ProjectDescriptor);
  return value as ProjectDescriptor;
}

/** The descriptor on disk, or undefined when the project has none. A bad file throws. */
export function readProject(workspace: string): ProjectDescriptor | undefined {
  const file = layoutPath(workspace, "projectFile");
  if (!existsSync(file)) return undefined;
  return validateProject(parse(readFileSync(file, "utf8")));
}

function writeDescriptor(workspace: string, descriptor: ProjectDescriptor): void {
  const file = layoutPath(workspace, "projectFile");
  const body = stringify(descriptor, { lineWidth: 100 });
  if (existsSync(file) && readFileSync(file, "utf8") === body) return; // imports fire often; no churn
  writeWhole(file, body);
}

export function writeProject(workspace: string, descriptor: ProjectDescriptor): void {
  writeDescriptor(workspace, validateProject(descriptor));
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "project";

export interface DeriveOptions {
  readonly workspace: string;
  /** The user-level library registry, when the host has one. */
  readonly registry?: string;
  readonly title?: string;
}

/** Build a descriptor from what exists in the project now. Nothing is written. */
export function deriveProject(options: DeriveOptions): ProjectDescriptor {
  return migrateProjectLibraries(options, deriveStructure(options));
}

function deriveStructure(options: DeriveOptions): ProjectDescriptor {
  const { workspace } = options;
  const title = options.title ?? workspace.split(/[\\/]/).filter(Boolean).pop() ?? "Project";
  const locations: Record<string, ProjectLocation> = {};
  for (const { name, path, description } of defaultLocations())
    if (existsSync(join(workspace, path))) locations[name] = { path, description };
  return {
    schema: PROJECT_SCHEMA,
    // Stable once written: the id names the project's memory (ADR-0024), so a rename keeps it.
    project: { id: `${slug(title)}-${randomBytes(4).toString("hex")}`, title },
    // knowledge_sources is left out: the app's default applies until a person writes their own.
    locations,
  };
}

/** Refresh locations and missing project identity, never replace authored library selection. */
export function syncProject(options: DeriveOptions): ProjectDescriptor {
  const existing = readProject(options.workspace);
  // Convert before deriving anything; conflicts leave all configuration untouched.
  const current = existing === undefined ? undefined : migrateProjectLibraries(options, existing);
  const derived = deriveStructure(options);
  if (current === undefined) {
    const initial = deriveProject(options);
    writeProject(options.workspace, initial);
    return initial;
  }
  const locations = { ...(derived.locations ?? {}), ...(current.locations ?? {}) };
  const merged: ProjectDescriptor = {
    ...current,
    // A file written by hand without an id gets one, so the project can have a memory.
    project:
      current.project.id || !derived.project.id
        ? current.project
        : { ...current.project, id: derived.project.id },
    locations,
  };
  // An app-written default is not the person's choice: drop it so the current default applies.
  const sources = merged.knowledge_sources;
  const { knowledge_sources: _dropped, ...rest } = merged;
  const final: ProjectDescriptor =
    sources !== undefined &&
    (same(sources, LEGACY_KNOWLEDGE_SOURCES) || same(sources, DEFAULT_KNOWLEDGE_SOURCES))
      ? rest
      : merged;
  writeProject(options.workspace, final);
  return final;
}

export interface ProjectProblem {
  readonly where: string;
  readonly path: string;
}

/** Entries that point to nothing. Returned, never thrown: the person decides what to fix. */
export function checkProject(workspace: string, descriptor: ProjectDescriptor): ProjectProblem[] {
  const problems: ProjectProblem[] = [];
  const missing = (where: string, path: string) => {
    const absolute = isAbsolute(path) ? path : resolve(workspace, path);
    if (!existsSync(absolute)) problems.push({ where, path });
  };
  for (const entry of descriptor.libraries ?? [])
    if (entry.root !== undefined) missing(`libraries.${entry.id}`, entry.root);
  for (const [name, entry] of Object.entries(descriptor.locations ?? {}))
    missing(`locations.${name}`, entry.path);
  return problems;
}

/** The documents that were imported and that nobody has put in a library yet. None when their list cannot be read. */
export function documentsToReview(workspace: string): number {
  try {
    return inboxRecords(workspace).filter(({ promotion }) => promotion === undefined).length;
  } catch {
    return 0;
  }
}

const BRIEF_CHARS = 2000; // about 500 tokens
const CUT = "… (cut; use project_describe)";

/** The compact text the orchestrator receives each turn. Paths and descriptions only. */
export function renderProjectBrief(
  descriptor: ProjectDescriptor,
  note?: string,
  /** The languages each library holds by library id, so the agent asks in them from its first search. */
  languages: Readonly<Record<string, readonly { language: string; sources: number }[]>> = {},
): string {
  const lines: string[] = [`Project: ${descriptor.project.title}${note ? ` (${note})` : ""}`];
  if (descriptor.project.field) lines.push(`Field: ${descriptor.project.field}`);
  if (descriptor.project.languages?.length)
    lines.push(`Languages: ${descriptor.project.languages.join(", ")}`);
  if (descriptor.project.description) lines.push(descriptor.project.description);
  const libraries = descriptor.libraries ?? [];
  if (libraries.length > 0) {
    lines.push(
      "Libraries (list, count or filter what they hold with library_sources; find passages with library_retrieve or library_search_across; never ask the person where they are):",
      `Passage search: ${RETRIEVAL_ADVICE}`,
    );
    for (const entry of libraries) {
      const label = [entry.name, entry.role].filter(Boolean).join(", ");
      const held = languages[entry.id] ?? [];
      const spoken =
        held.length === 0
          ? ""
          : ` [sources that can be searched, by language: ${held.map((one) => `${one.language} ${one.sources}`).join(", ")}]`;
      lines.push(
        `- ${entry.id}${label ? ` (${label})` : ""}: ${entry.root ?? "unregistered"}${entry.description ? ` — ${entry.description}` : ""}${spoken}`,
      );
    }
  }
  // Before the places: what the person asks for is not what a long brief loses first.
  if (descriptor.conventions?.citation_style)
    lines.push(`Citation style: ${descriptor.conventions.citation_style}`);
  for (const note of descriptor.conventions?.notes ?? []) lines.push(`Convention: ${note}`);
  const locations = Object.entries(descriptor.locations ?? {});
  if (locations.length > 0) {
    lines.push("Locations:");
    for (const [name, entry] of locations)
      lines.push(`- ${name}: ${entry.path}${entry.description ? ` — ${entry.description}` : ""}`);
  }
  const sources = descriptor.knowledge_sources ?? DEFAULT_KNOWLEDGE_SOURCES;
  if (sources.length > 0) {
    lines.push("Where to look, in order:");
    for (const [index, entry] of sources.entries())
      lines.push(`${index + 1}. ${entry.tool}: ${entry.use}`);
  }
  lines.push("More detail: project_describe.");
  const brief = lines.join("\n");
  return brief.length <= BRIEF_CHARS ? brief : `${brief.slice(0, BRIEF_CHARS - 40)}\n${CUT}`;
}

/** Whether the brief leaves something out. */
export const briefIsCut = (descriptor: ProjectDescriptor): boolean =>
  renderProjectBrief(descriptor).endsWith(CUT);

/** What a person writes about the project, each as text: a list has commas (`languages`) or lines (`notes`). */
export const PROJECT_FIELDS = {
  title: ["project", "title"],
  description: ["project", "description"],
  field: ["project", "field"],
  languages: ["project", "languages"],
  citationStyle: ["conventions", "citation_style"],
  notes: ["conventions", "notes"],
} as const;
export type ProjectField = keyof typeof PROJECT_FIELDS;
/** One of those, or what one library is for. */
export type ProjectPlace =
  { readonly field: ProjectField } | { readonly field: "library"; readonly library: string };

const SEPARATOR: Partial<Record<ProjectPlace["field"], { read: RegExp; write: string }>> = {
  languages: { read: /[,\n]/, write: ", " },
  notes: { read: /\n/, write: "\n" },
};

export function projectText(descriptor: ProjectDescriptor, place: ProjectPlace): string {
  const value =
    place.field === "library"
      ? descriptor.libraries?.find(({ id }) => id === place.library)?.description
      : PROJECT_FIELDS[place.field].reduce<unknown>(
          (at, key) => (object(at) ? at[key] : undefined),
          descriptor,
        );
  if (Array.isArray(value)) return value.map(String).join(SEPARATOR[place.field]?.write ?? ", ");
  return value === undefined || value === null ? "" : String(value).trim();
}

/** The file with one of those texts changed, and everything else as the person left it. An empty text takes the key away. */
export function editProject(source: string, place: ProjectPlace, text: string): string {
  const document = parseDocument(source);
  if (document.errors[0] !== undefined) throw document.errors[0];
  const before = validateProject(document.toJS());
  const split = SEPARATOR[place.field];
  const parts = split === undefined ? [] : text.split(split.read).map((part) => part.trim());
  const value = split === undefined ? text.trim() : parts.filter((part) => part !== "");
  let path: (string | number)[];
  if (place.field === "library") {
    const index = (before.libraries ?? []).findIndex(({ id }) => id === place.library);
    if (index === -1) throw new Error(`project.yaml has no library ${place.library}`);
    path = ["libraries", index, "description"];
  } else path = [...PROJECT_FIELDS[place.field]];
  if (value.length === 0) document.deleteIn(path);
  else document.setIn(path, typeof value === "string" ? value : document.createNode(value));
  const next = document.toString({ lineWidth: 100 });
  const edited = source.includes("\r\n") ? next.replaceAll(/\r?\n/g, "\r\n") : next;
  const after = validateProject(parse(edited));
  const wanted = typeof value === "string" ? value : value.join(split?.write);
  if (projectText(after, place) !== wanted)
    throw new Error("the edited project.yaml does not read back the same");
  return edited;
}

/** A whole section, or the whole descriptor, as the tool returns it. */
export function describeProject(descriptor: ProjectDescriptor, section?: string): unknown {
  if (section === undefined) return descriptor;
  if (!PROJECT_SECTIONS.includes(section as ProjectSection) && !(section in descriptor))
    throw new Error(`unknown section ${section}; sections: ${PROJECT_SECTIONS.join(", ")}`);
  return descriptor[section];
}
