/**
 * What the person chose to stop being asked about (ADR-0052 decisions 2–4).
 *
 * Two small JSON files, written with the settings layers' own atomic writer (0600, no symlinked path):
 * "everywhere" lives with the app's configuration (`<configDir>/notebook-permissions.json`) and "project" and
 * "notebook" live with the project (the project's notebook-permissions file, named by the layout).
 * They are not in `settings.json` because that file is a strict whitelist of scalar keys that the Settings view
 * edits through `settings.set`; a list of grants with dates is not a setting and must not be settable by that
 * method, since a permission is only ever granted by the person's answer to a confirmation.
 * Edits and runs are separate kinds. Files are read on each question so a forget takes effect at once.
 */

import { join } from "node:path";
import { layoutPath } from "@kinquiria/core";
import type { NotebookPermissionKind, NotebookPermissions } from "@kinquiria/harness";
import { InvalidParams, refusal } from "./errors.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

export type PermissionScope = "notebook" | "project" | "everywhere";

/**
 * What can be remembered: the agent's run and edit (ADR-0052) and the person's own "Do not ask me again" on the notebook's restart
 * question (ADR-0064). `restart` is remembered everywhere only, as JupyterLab remembers it for the app, and is never a question the agent asks.
 * `site` is one the agent may reach from this project (mockup agent.html, "Always allow this site in this project"), and
 * `connector` a tool of another program that it may use from it, `<connector>/<tool>` (ADR-0116).
 */
export type PermissionKind = NotebookPermissionKind | "restart" | "site" | "connector";

export interface PermissionRow {
  readonly kind: PermissionKind;
  readonly scope: PermissionScope;
  readonly notebook?: string;
  readonly site?: string;
  readonly tool?: string;
  readonly grantedAt: string;
}

export interface ForgetInput {
  readonly kind: PermissionKind;
  readonly scope: PermissionScope;
  readonly notebook?: string;
  readonly site?: string;
  readonly tool?: string;
}

/** What is allowed for good in one project. */
export type Always =
  | { readonly kind: "site"; readonly site: string }
  | { readonly kind: "connector"; readonly tool: string };

const KINDS: readonly string[] = [
  "run",
  "edit",
  "run-script",
  "edit-script",
  "restart",
  "site",
  "connector",
];
const SCOPES: readonly string[] = ["notebook", "project", "everywhere"];

function load(path: string): PermissionRow[] {
  const data = readConfiguration(path) as { grants?: unknown };
  if (data === null || typeof data !== "object" || Array.isArray(data))
    throw refusal("rejected", "Invalid notebook permissions file.");
  if (data.grants === undefined) return [];
  if (!Array.isArray(data.grants)) throw refusal("rejected", "Invalid notebook permissions file.");
  return data.grants.map((row: unknown) => {
    const r = row as Partial<PermissionRow> | null;
    if (
      r === null ||
      typeof r !== "object" ||
      !KINDS.includes(String(r.kind)) ||
      !SCOPES.includes(String(r.scope)) ||
      typeof r.grantedAt !== "string" ||
      (r.scope === "notebook") !== (typeof r.notebook === "string" && r.notebook !== "") ||
      (r.kind === "site") !== (typeof r.site === "string" && r.site !== "") ||
      (r.kind === "connector") !== (typeof r.tool === "string" && r.tool !== "")
    )
      throw refusal("rejected", "Invalid notebook permissions file.");
    return {
      kind: r.kind as PermissionKind,
      scope: r.scope as PermissionScope,
      ...(r.scope === "notebook" ? { notebook: r.notebook as string } : {}),
      ...(r.kind === "site" ? { site: r.site as string } : {}),
      ...(r.kind === "connector" ? { tool: r.tool as string } : {}),
      grantedAt: r.grantedAt,
    };
  });
}

const same = (a: ForgetInput, b: ForgetInput) =>
  a.kind === b.kind &&
  a.scope === b.scope &&
  (a.notebook ?? "") === (b.notebook ?? "") &&
  a.site === b.site &&
  a.tool === b.tool;

export function createNotebookPermissions(options: {
  configDir: string;
  projectDir: string;
  now?: () => Date;
}) {
  const files = {
    everywhere: join(options.configDir, "notebook-permissions.json"),
    project: layoutPath(options.projectDir, "notebookPermissions"),
  };
  const fileOf = (scope: PermissionScope) =>
    scope === "everywhere" ? files.everywhere : files.project;
  const now = options.now ?? (() => new Date());

  const list = (): PermissionRow[] => [...load(files.everywhere), ...load(files.project)];

  function grant(kind: PermissionKind, scope: PermissionScope, notebook: string): boolean {
    if (kind === "restart" && scope !== "everywhere")
      throw new InvalidParams("the restart question is remembered everywhere only");
    return add({ kind, scope, ...(scope === "notebook" ? { notebook } : {}) });
  }

  function add(input: ForgetInput): boolean {
    const file = fileOf(input.scope);
    const row: PermissionRow = { ...input, grantedAt: now().toISOString() };
    const rows = load(file);
    if (rows.some((existing) => same(existing, row))) return false;
    writeConfiguration(file, { grants: [...rows, row] });
    return true;
  }

  return {
    /** The question the agent's tools ask. A file that cannot be read means "not remembered": the person is asked. */
    allows(kind: PermissionKind, notebook: string): boolean {
      try {
        return list().some(
          (row) => row.kind === kind && (row.scope !== "notebook" || row.notebook === notebook),
        );
      } catch {
        return false;
      }
    },
    grant,
    list,
    /** Whether the person lets the agent reach a site, or use a tool of another program, from this project. */
    allowsAlways(what: Always): boolean {
      try {
        return list().some((row) => same(row, { ...what, scope: "project" }));
      } catch {
        return false;
      }
    },
    grantAlways: (what: Always): boolean => add({ ...what, scope: "project" }),
    /** Idempotent: forgetting what is not remembered is not an error. */
    forget(input: ForgetInput): { forgotten: boolean } {
      if ((input.scope === "notebook") !== (input.notebook !== undefined))
        throw new InvalidParams("notebook is required for the notebook scope and only for it");
      if ((input.kind === "site") !== (input.site !== undefined))
        throw new InvalidParams("site is required for a site and only for it");
      if ((input.kind === "connector") !== (input.tool !== undefined))
        throw new InvalidParams("tool is required for a connector and only for it");
      const file = fileOf(input.scope);
      const rows = load(file);
      const kept = rows.filter((row) => !same(row, input));
      if (kept.length === rows.length) return { forgotten: false };
      writeConfiguration(file, { grants: kept });
      return { forgotten: true };
    },
  } satisfies NotebookPermissions & Record<string, unknown>;
}

export type NotebookPermissionStore = ReturnType<typeof createNotebookPermissions>;
