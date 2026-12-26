/**
 * Keeps the project's `project.yaml` true (ADR-0025 decision 5). It is written when the project is
 * opened and refreshed whenever a library is created, registered, renamed or unregistered. A file
 * the person broke is left alone: the agent's tool reports the error, so nothing is overwritten.
 */
import { readFile } from "node:fs/promises";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import {
  briefIsCut,
  editProject,
  type ProjectDescriptor,
  type ProjectPlace,
  projectText,
  readProject,
  syncProject,
} from "@kinquiria/harness";
import type { DocumentService } from "./documents.js";
import { InvalidParams, MethodError, refusal } from "./errors.js";
import type { Methods } from "./methods.js";

export interface DescriptorKeeper {
  /** Bring the file up to date. Returns the error text when it could not, never throws. */
  readonly sync: () => string | undefined;
}

export function createDescriptorKeeper(options: {
  readonly projectDir: string;
  readonly registry: string;
}): DescriptorKeeper {
  return {
    sync() {
      try {
        syncProject({ workspace: options.projectDir, registry: options.registry });
        return undefined;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    },
  };
}

type View = Methods["project.descriptor.get"]["result"];
const MAX_TEXT = 20_000;

/** What the person writes about the project (Settings › Project). Each text is saved alone, over what they had read. */
export function createDescriptorEditor(options: {
  readonly projectDir: string;
  readonly documents: Pick<DocumentService, "commit" | "revisionOf">;
  /** Refuses a text that holds a stored key: every agent reads this file (ADR-0025 decision 6). */
  readonly guard: (text: string) => void;
  /** The name a library was given, for one the file names by id alone. */
  readonly nameOf: (libraryId: string) => string | undefined;
}) {
  const file = layoutPath(options.projectDir, "projectFile");
  const path = layoutRelative("projectFile");

  const viewOf = (descriptor: ProjectDescriptor): View => ({
    path,
    title: projectText(descriptor, { field: "title" }),
    description: projectText(descriptor, { field: "description" }),
    field: projectText(descriptor, { field: "field" }),
    languages: projectText(descriptor, { field: "languages" }),
    citationStyle: projectText(descriptor, { field: "citationStyle" }),
    notes: projectText(descriptor, { field: "notes" }),
    libraries: (descriptor.libraries ?? []).map(({ id, name }) => ({
      id,
      name: name || options.nameOf(id) || id,
      text: projectText(descriptor, { field: "library", library: id }),
    })),
    cut: briefIsCut(descriptor),
  });

  function get(): View {
    const none = { title: "", description: "", field: "", languages: "", citationStyle: "" };
    const empty = { path, ...none, notes: "", libraries: [], cut: false };
    try {
      const descriptor = readProject(options.projectDir);
      return descriptor === undefined
        ? { ...empty, problem: "the file does not exist" }
        : viewOf(descriptor);
    } catch (error) {
      const [reason = ""] = (error instanceof Error ? error.message : String(error)).split("\n");
      return { ...empty, problem: reason.slice(0, 200) || "it cannot be read" };
    }
  }

  async function set(
    params: Methods["project.descriptor.set"]["params"],
  ): Promise<Methods["project.descriptor.set"]["result"]> {
    const { field, library, was, text } = params;
    if ((field === "library") !== (library !== undefined))
      throw new InvalidParams("`library` goes with the field `library`, and only with it");
    if (text.length > MAX_TEXT) throw refusal("rejected", "the text is too long");
    if (field === "title" && text.trim() === "")
      throw refusal("rejected", "a project needs a title");
    options.guard(text);
    const place = (field === "library" ? { field, library } : { field }) as ProjectPlace;
    // The bytes first: what changes after them is found when they are replaced.
    const bytes = await readFile(file).catch(() => undefined);
    const present = get();
    if (present.problem !== undefined)
      throw refusal("rejected", "project.yaml is not changed: {reason}", {
        reason: present.problem,
      });
    if (bytes === undefined)
      throw refusal("rejected", "project.yaml cannot be read, so it is not changed");
    const now =
      field === "library"
        ? present.libraries.find(({ id }) => id === library)?.text
        : present[field];
    if (now === undefined) throw refusal("not_found", "the project has no such library");
    if (now !== was) return { saved: false, now: present };
    let next: string;
    try {
      next = editProject(bytes.toString("utf8"), place, text);
    } catch (error) {
      const [reason] = (error as Error).message.split("\n");
      throw refusal("rejected", "project.yaml is not changed: {reason}", {
        reason: String(reason),
      });
    }
    try {
      await options.documents.commit({
        rel: path,
        target: file,
        bytes: Buffer.from(next, "utf8"),
        baseRevision: options.documents.revisionOf(bytes),
        limit: 8 * 1024 * 1024,
        tooLarge: () => refusal("rejected", "project.yaml is too large"),
      });
    } catch (error) {
      if (error instanceof MethodError && error.code === "conflict")
        // The file changed in this moment: it is read again, and only another text in this place stops it.
        return set(params);
      throw error;
    }
    return { saved: true, now: get() };
  }

  return { get, set };
}
