/**
 * The Manuscript view's server side (ADR-0013 decisions 4, 5, 7 and 20; #184): the `.tex` files,
 * a person's own saves, the agent's proposals and the person's decision on them. Every path is
 * confined to the project by the harness's `workspacePath`. The agent never writes a manuscript
 * here: it proposes, a person decides, and a stale proposal applies nothing. Revisions are the
 * `sha256:…` of the file's bytes, the form proposals record. This build has no TeX toolchain, so
 * nothing here starts a process.
 */
import { realpathSync } from "node:fs";
import { lstat, readdir, readFile } from "node:fs/promises";
import { extname, join, normalize, relative, sep } from "node:path";
import { outlineOf, titleOf } from "@kinquiria/formats";
import { decideProposal, listProposals, workspacePath } from "@kinquiria/harness";
import { createDocumentService, type DocumentService, revisionOf } from "./documents.js";
import { domainAsync, InvalidParams, MethodError } from "./errors.js";
import type { Methods } from "./methods.js";
import { readViewerSettings } from "./viewers.js";

/** The directory of `proposals/` and `decisions/` the harness reads and writes by default. */
export const DEFAULT_PROPOSALS_ROOT = "proposals";
const MAX_TEX_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 1000;
/** The preamble is where `\title` is; reading further for a list row would be wasted work. */
const TITLE_SCAN_BYTES = 64 * 1024;

type ProposalRow = Methods["manuscript.proposals"]["result"]["proposals"][number];

export interface ManuscriptServiceOptions {
  readonly projectDir: string;
  /** Workspace-relative proposals directory. Default `proposals`, the harness's. */
  readonly proposalsRoot?: string;
  readonly now: () => Date;
  readonly changed: (path: string, revision: string) => void;
  /** The project's document service. Without one the service makes its own and reports saves through `changed`. */
  readonly documents?: DocumentService;
}

const posix = (path: string) => path.split(sep).join("/");
const isTex = (path: string) => extname(path).toLowerCase() === ".tex";
const hiddenName = (name: string) => name.startsWith(".") || name === "node_modules";
const errno = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;

const TOOLCHAIN_REASON =
  "This build ships no TeX toolchain, so the manuscript cannot be compiled here. Your text is saved and unchanged.";

export function createManuscriptService(options: ManuscriptServiceOptions) {
  const proposalsRoot = options.proposalsRoot ?? DEFAULT_PROPOSALS_ROOT;
  const documents =
    options.documents ??
    createDocumentService({
      projectDir: options.projectDir,
      changed: (paths, revisions) => {
        for (const path of paths) options.changed(path, revisions[path] as string);
      },
    });

  const confine = (path: string): { root: string; target: string; rel: string } => {
    if (path.includes("\0")) throw new InvalidParams("path must not contain a NUL byte");
    // Resolved per call: the harness check realpaths the root itself.
    const root = realpathSync(options.projectDir);
    const target = workspacePath(options.projectDir, path);
    if (!isTex(target)) throw new MethodError("rejected", "not a .tex file");
    return { root, target, rel: posix(relative(root, target)) };
  };

  /** The file's bytes, once it is known to be a regular file small enough to hold in memory. */
  async function readTex(target: string): Promise<Buffer> {
    try {
      const stat = await lstat(target);
      if (!stat.isFile()) throw new MethodError("rejected", "not a file");
      if (stat.size > MAX_TEX_BYTES) throw new MethodError("rejected", "file too large");
      return await readFile(target);
    } catch (error) {
      if (errno(error) === "ENOTDIR") throw new MethodError("not_found", "not found");
      throw error;
    }
  }

  const decode = (bytes: Buffer, cut = false): string => {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: cut });
    } catch {
      throw new MethodError("rejected", "not UTF-8 text");
    }
  };

  // Saves and decisions touch the same files: take them one at a time.
  let tail: Promise<unknown> = Promise.resolve();
  const serial = <T>(operation: () => Promise<T>): Promise<T> => {
    const run = tail.then(operation, operation);
    tail = run.catch(() => undefined);
    return run;
  };

  async function list(): Promise<Methods["manuscript.list"]["result"]> {
    return domainAsync(async () => {
      const root = realpathSync(options.projectDir);
      const files: Methods["manuscript.list"]["result"]["files"][number][] = [];
      const walk = async (dir: string): Promise<void> => {
        for (const dirent of await readdir(dir, { withFileTypes: true })) {
          if (files.length >= MAX_FILES) return;
          if (hiddenName(dirent.name)) continue;
          // Symlinks are neither listed nor followed: nothing here can lead out of the project.
          const full = join(dir, dirent.name);
          if (dirent.isDirectory()) await walk(full);
          else if (dirent.isFile() && isTex(dirent.name)) {
            const bytes = await readFile(full);
            let title: string | undefined;
            try {
              title = titleOf(decode(bytes.subarray(0, TITLE_SCAN_BYTES), true));
            } catch {
              // Not text: still listed, without a title.
            }
            files.push({
              path: posix(relative(root, full)),
              ...(title === undefined ? {} : { title }),
              bytes: bytes.length,
              revision: revisionOf(bytes),
            });
          }
        }
      };
      await walk(root);
      // The researcher's main manuscript (ADR-0025): the file the Manuscripts entry opens in Files.
      // A derived location is a folder (the default `manuscript/`); only a file can be the main manuscript.
      const named = readViewerSettings(options.projectDir).manuscriptMain;
      const main =
        named !== undefined && (await lstat(join(root, named)).catch(() => undefined))?.isFile()
          ? named
          : undefined;
      return {
        files: files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
        ...(main === undefined ? {} : { main }),
      };
    });
  }

  async function read(
    params: Methods["manuscript.read"]["params"],
  ): Promise<Methods["manuscript.read"]["result"]> {
    return domainAsync(async () => {
      const bytes = await readTex(confine(params.path).target);
      const text = decode(bytes);
      return { text, revision: revisionOf(bytes), outline: outlineOf(text) };
    });
  }

  function save(
    params: Methods["manuscript.save"]["params"],
  ): Promise<Methods["manuscript.save"]["result"]> {
    return serial(() =>
      domainAsync(async () => {
        const { target, rel } = confine(params.path);
        const bytes = Buffer.from(params.text, "utf8");
        return documents.commit({
          rel,
          target,
          bytes,
          baseRevision: params.baseRevision,
          limit: MAX_TEX_BYTES,
          tooLarge: "text too large",
        });
      }),
    );
  }

  const rowOf = (view: ReturnType<typeof listProposals>["proposals"][number]): ProposalRow => {
    const { proposal, decision } = view;
    return {
      id: proposal.id,
      path: normalize(proposal.target.path).split(sep).join("/"),
      status: view.status,
      inputsChanged: view.inputsChanged ?? view.status === "stale",
      ts: proposal.ts,
      author: proposal.author.id,
      change: proposal.change,
      ...(proposal.rationale === undefined ? {} : { rationale: proposal.rationale }),
      ...(decision?.reason === undefined ? {} : { reason: decision.reason }),
      ...(decision?.changed === undefined
        ? {}
        : { changed: decision.changed.map((c) => ({ ...c })) }),
    };
  };

  const texProposals = (): ProposalRow[] =>
    listProposals({ workspace: options.projectDir, proposalsRoot })
      .proposals.filter((view) => isTex(view.proposal.target.path))
      .map(rowOf);

  async function proposals(
    params: Methods["manuscript.proposals"]["params"],
  ): Promise<Methods["manuscript.proposals"]["result"]> {
    return domainAsync(async () => {
      const only = params.path === undefined ? undefined : confine(params.path).rel;
      return { proposals: texProposals().filter((row) => only === undefined || row.path === only) };
    });
  }

  function decide(
    params: Methods["manuscript.decide"]["params"],
  ): Promise<Methods["manuscript.decide"]["result"]> {
    // The UI holds the person's confirmation; without it nothing is read, decided or written.
    if (params.confirmed !== true)
      throw new MethodError(
        "confirmation_required",
        "deciding a proposal needs the person's confirmation",
      );
    return serial(() =>
      domainAsync(async () => {
        const row = texProposals().find((candidate) => candidate.id === params.proposalId);
        if (row === undefined) throw new MethodError("rejected", "no such manuscript proposal");
        const outcome = await decideProposal(
          {
            workspace: options.projectDir,
            proposalsRoot,
            proposalId: params.proposalId,
            decision: params.decision,
            ...(params.reason === undefined ? {} : { reason: params.reason }),
          },
          { ui: { hasUI: true, confirm: async () => true }, now: options.now },
        );
        if (outcome.status === "accepted") {
          const { target, rel } = confine(row.path);
          documents.announce(rel, revisionOf(await readFile(target)));
        }
        return { status: outcome.status };
      }),
    );
  }

  async function build(
    params: Methods["manuscript.build"]["params"],
  ): Promise<Methods["manuscript.build"]["result"]> {
    return domainAsync(async () => {
      // No path: the project's main manuscript file, `locations.manuscript` of project.yaml (ADR-0025).
      const path = params.path ?? readViewerSettings(options.projectDir).manuscriptMain;
      if (path === undefined)
        throw new InvalidParams(
          "params.path: give a file, or name the main file in project.yaml (locations.manuscript)",
        );
      await readTex(confine(path).target);
      return { status: "toolchain_unavailable", reason: TOOLCHAIN_REASON };
    });
  }

  /** The watcher saw these project paths change: announce the `.tex` ones that are new to us. */
  async function noteChanged(paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      if (!isTex(path) || path.split("/").some(hiddenName)) continue;
      try {
        const { target, rel } = confine(path);
        const revision = await readFile(target).then(revisionOf, (error: unknown) => {
          if (errno(error) === "ENOENT") return "absent";
          throw error;
        });
        if (documents.announced(rel) !== revision) {
          documents.note(rel, revision);
          options.changed(rel, revision);
        }
      } catch {
        // Outside the project, a symlink, unreadable: not ours to announce.
      }
    }
  }

  return { list, read, save, proposals, decide, build, noteChanged };
}
