import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  type Dirent,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
} from "node:fs";
import { delimiter, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  countQuoteMatches,
  decideLocatorValidity,
  type Locator,
  type LocatorDecision,
  PDF_FRAGMENT_SPEC,
  QUOTE_MATCH_VERSION,
  type QuoteObservation,
  validateLocator,
} from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { type TreeMark, treeMark, unchanged } from "@kinquiria/core/tree-watch";

export interface PdfLimits {
  readonly maxPdfBytes: number;
  readonly maxPages: number;
  readonly maxSelectedPages: number;
  readonly maxTextBytes: number;
  readonly maxSelectedTextBytes: number;
  readonly timeoutMs: number;
}
/** They stop a broken or hostile file, and let through what a person reads: a thesis, a book, an article full of pictures. */
export const PDF_LIMITS: PdfLimits = Object.freeze({
  maxPdfBytes: 200 * 1024 * 1024,
  maxPages: 3000,
  maxSelectedPages: 10,
  maxTextBytes: 16 * 1024 * 1024,
  maxSelectedTextBytes: 64 * 1024,
  timeoutMs: 10_000,
});

const PAGE_MS = 500;
/** The time a whole document has: a fixed one to open it, and more for each of its pages once they are counted. */
export function documentClock(timeoutMs: number = PDF_LIMITS.timeoutMs): {
  readonly signal: AbortSignal;
  allow(pages: number): void;
  stop(): void;
} {
  const over = new AbortController();
  const wait = (ms: number) =>
    setTimeout(() => over.abort(new DOMException("PDF time limit exceeded", "TimeoutError")), ms);
  let timer = wait(timeoutMs * 6);
  return {
    signal: over.signal,
    allow(pages) {
      if (over.signal.aborted) return;
      clearTimeout(timer);
      timer = wait(timeoutMs * 6 + pages * PAGE_MS);
    },
    stop: () => clearTimeout(timer),
  };
}
export interface PdfPage {
  readonly page: number;
  readonly text: string;
  /** The page as it was read before, where that is not the same: only to look for an older quote. */
  readonly before?: readonly string[];
}
/**
 * Who read the page text: pdf.js (no binary, `pdfjs-page-text.ts`, the default of the locator check) or
 * Poppler (`pdftotext`), which is optional: it is used only when asked for by name and says so when it
 * is not installed (ADR-0066 s.9).
 */
export type PdfReaderId = "poppler" | "pdfjs";
/**
 * The recorded procedure of the locator check for each reader (ADR-0001: a check is bound to a versioned
 * procedure, and another way to verify a locator is another id, never an edit of an old one). The version is
 * raised with the comparison (`QUOTE_MATCH_VERSION`): version 2 is `quote-match@2`, on a text with its signs corrected when
 * pdf.js reads it, and version 3 is `quote-match@3`, on a text with what is raised in its place, and version 4 is `quote-match@4`. A result of an older version
 * stays in the ledger as it was, and is told to be of an older procedure.
 */
export const LOCATOR_PROCEDURES = Object.freeze({
  poppler: Object.freeze({ id: "poppler-page-text-nfkc-whitespace", version: "4" }),
  pdfjs: Object.freeze({ id: "pdfjs-page-text-nfkc-whitespace", version: "4" }),
} as const);
export interface PdfText {
  /** Absent means Poppler. */
  readonly reader?: PdfReaderId;
  readonly assetId: string;
  readonly pageCount: number;
  /** All pages remain local, solely for mechanical misplacement detection. */
  readonly pages: readonly PdfPage[];
  readonly selected: readonly PdfPage[];
}
export interface PdfRequest {
  readonly workspace: string;
  readonly pdfPath: string;
  readonly pages: readonly number[];
  readonly signal?: AbortSignal;
  /** Callers may lower, never raise, the hard caps. */
  readonly limits?: Partial<PdfLimits>;
}
export function pdfLimits(overrides: Partial<PdfLimits> = {}): PdfLimits {
  const limits = { ...PDF_LIMITS, ...overrides };
  for (const key of Object.keys(limits) as (keyof PdfLimits)[]) {
    if (!Number.isSafeInteger(limits[key]) || limits[key] < 1 || limits[key] > PDF_LIMITS[key]) {
      throw new Error(`invalid PDF limit: ${key}`);
    }
  }
  return limits;
}
function inside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}
/**
 * Library folders the person registered, outside any project (a library is reused by several
 * projects, ADR-0009). The app lists them here, separated like PATH; a path inside one of them is
 * as usable as one inside the workspace. Read on every call, so a library added later is seen at once.
 */
export const LIBRARY_ROOTS_ENV = "KINQUIRIA_LIBRARY_ROOTS";
/** The person's library registry, which the app keeps outside any project (ADR-0025): set by the workbench. */
export const LIBRARY_REGISTRY_ENV = "KINQUIRIA_LIBRARY_REGISTRY";
function trustedRoots(): string[] {
  return (process.env[LIBRARY_ROOTS_ENV] ?? "").split(delimiter).filter((root) => root !== "");
}
function walked(root: string, target: string): string {
  let current = root;
  for (const part of relative(root, target).split(sep).filter(Boolean)) {
    current = join(current, part);
    if (!existsSync(current)) {
      // lstat also catches dangling symlinks, unlike existsSync.
      try {
        lstatSync(current);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
        throw error;
      }
    }
    if (lstatSync(current).isSymbolicLink())
      throw new Error("workspace symlink paths are unsupported");
    if (!inside(root, realpathSync(current))) throw new Error("path escapes caller workspace");
    // Only some systems say so themselves when a folder is asked for inside a file.
    if (current !== target && !lstatSync(current).isDirectory())
      throw Object.assign(new Error("not a folder"), { code: "ENOTDIR" });
  }
  return target;
}
/**
 * Where `path` is in `folder`, by the real place of the folder, or nothing when it is outside. The folder may be reached through
 * a link (`/tmp` of macOS is one), and then a path in it may be named by the link or by the real place.
 */
function placeIn(folder: string, path: string): { root: string; target: string } | undefined {
  const given = resolve(folder);
  // The folder of the first library may not exist yet.
  const root = existsSync(given) ? realpathSync(given) : given;
  const named = resolve(given, path);
  const target = inside(given, named) ? resolve(root, relative(given, named)) : resolve(root, path);
  return inside(root, target) ? { root, target } : undefined;
}
/** Validate lexical containment and every existing component before any file read/write. */
export function workspacePath(workspace: string, path: string): string {
  if (!existsSync(workspace)) realpathSync(workspace);
  const own = placeIn(workspace, path);
  if (own !== undefined) return walked(own.root, own.target);
  for (const trusted of trustedRoots()) {
    const kept = placeIn(trusted, resolve(workspace, path));
    if (kept !== undefined) return walked(kept.root, kept.target);
  }
  throw new Error("path must remain inside caller workspace");
}

/**
 * A path the person chose in the app's own import screens. A relative path still means relative to the
 * project, exactly as before; an absolute one is followed to its real location without being confined to
 * the project, because choosing it is the grant. Agent-facing tools keep using `workspacePath`.
 */
export function chosenPath(workspace: string, path: string): string {
  const target = resolve(workspace, path);
  try {
    return realpathSync(target);
  } catch (error) {
    // A path that does not exist yet is still the person's: the read reports it as missing.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return target;
    throw error;
  }
}

/** The one place the person/project read boundary is decided. */
export function importPath(workspace: string, path: string, personChosen = false): string {
  return personChosen ? chosenPath(workspace, path) : workspacePath(workspace, path);
}
/** A guard against a folder that is no library at all. A reference is about ten files, so this is some hundred thousand of them. */
const MAX_TREE_ENTRIES = 1_000_000;
/** One import is one transaction, of about ten kilobytes a reference: this is an import of twenty thousand. */
const MAX_JOURNAL_BYTES = 256 * 1024 * 1024;

/**
 * What a ledger tree looks like to the check below, without touching its files one by one: every
 * directory (its modification time moves when an entry is added, removed or replaced, so a file
 * swapped for a symlink shows) and every retained journal (read by the check, and editable in place).
 * `undefined` means the tree is not simple enough to vouch for: a symlink, or too many entries.
 */
function treeSignature(top: string): string | undefined {
  const hash = createHash("sha256");
  const pending = [top];
  let count = 0;
  while (pending.length) {
    const path = pending.pop();
    if (path === undefined) break;
    let entries: Dirent[];
    try {
      entries = readdirSync(path, { withFileTypes: true });
      hash.update(`${path}\0${lstatSync(path).mtimeMs}\0${entries.length}\n`);
    } catch {
      return undefined;
    }
    for (const entry of entries) {
      if (++count > MAX_TREE_ENTRIES || entry.isSymbolicLink()) return undefined;
      const child = join(path, entry.name);
      if (entry.isDirectory()) pending.push(child);
      else if (entry.name.endsWith(".prepare.json")) {
        const stat = lstatSync(child);
        hash.update(`${child}\0${stat.size}\0${stat.mtimeMs}\0${stat.ino}\n`);
      }
    }
  }
  return hash.digest("hex");
}
/** Trees that passed the check, by workspace and root, with the signature and mark they had then. */
const validatedTrees = new Map<string, { signature: string; mark: TreeMark | undefined }>();

/** Ledger traversal itself follows paths: reject symlinks before constructing FileLedger. */
export function assertLedgerTree(
  workspace: string,
  root: string,
  options: { readonly reading?: boolean } = {},
): void {
  const top = workspacePath(workspace, root);
  // A tree that looks exactly as it did when it last passed passes again without a stat per file.
  const key = `${realpathSync(workspace)}\0${top}`;
  const known = validatedTrees.get(key);
  // A read may rely on the watcher: nothing under the folder moved since it passed, so no directory is
  // read either. A change made by another program is seen when its event arrives (milliseconds) and in
  // any case within TRUST_MS. A write never relies on it: it checks the tree as it is.
  if (options.reading === true && known !== undefined && unchanged(known.mark)) return;
  // The mark comes first: a change during the walk makes the next call walk again.
  const mark = existsSync(top) ? treeMark(top) : undefined;
  const signature = existsSync(top) ? treeSignature(top) : undefined;
  if (signature !== undefined && known?.signature === signature) {
    validatedTrees.set(key, { signature, mark });
    return;
  }
  validatedTrees.delete(key);
  assertLedgerTreeFully(top);
  if (signature !== undefined) validatedTrees.set(key, { signature, mark });
}
/** Journals whose paths passed, by file, with what the file was then: its content is read again only when it is another. */
const validatedJournals = new Map<string, string>();

/**
 * No symlink anywhere under `root`, and no journal that names a path outside it. A path a journal names needs no walk
 * of its own: it is under `root`, where every entry is looked at here, and `root` was confined by the caller.
 */
function assertLedgerTreeFully(root: string): void {
  if (!existsSync(root)) return;
  const journals = join(root, "ledger/journal") + sep;
  const pending = [root];
  let count = 1;
  while (pending.length) {
    const path = pending.pop();
    if (path === undefined) break;
    let entries: Dirent[];
    try {
      entries = readdirSync(path, { withFileTypes: true });
    } catch (error) {
      // Gone since its folder was read, or a root that is a file: there is nothing under it.
      if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) continue;
      throw error;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) throw new Error("ledger symlink paths are unsupported");
      if (++count > MAX_TREE_ENTRIES) throw new Error("ledger path count limit exceeded");
      const child = join(path, entry.name);
      if (entry.isDirectory()) pending.push(child);
      else if (entry.isFile() && child.startsWith(journals) && child.endsWith(".prepare.json"))
        assertJournal(root, child);
    }
  }
}
/**
 * FileLedger consumes change paths from retained journals when rebuilding its index: they are validated before calling
 * it, not after it has followed a bad manifest.
 */
function assertJournal(root: string, path: string): void {
  const stat = lstatSync(path);
  if (stat.size > MAX_JOURNAL_BYTES) throw new Error("ledger journal byte limit exceeded");
  const key = `${root}\0${path}`;
  const seen = `${stat.size}\0${stat.mtimeMs}\0${stat.ctimeMs}\0${stat.ino}`;
  if (validatedJournals.get(key) === seen) return;
  const record = JSON.parse(readFileSync(path, "utf8")) as {
    transaction?: { changes?: { path?: unknown }[] };
  };
  for (const change of record.transaction?.changes ?? [])
    if (
      typeof change.path !== "string" ||
      isAbsolute(change.path) ||
      !inside(root, resolve(root, change.path))
    )
      throw new Error("ledger path must remain inside ledger root");
  validatedJournals.set(key, seen);
}
export function pdfBytes(
  workspace: string,
  path: string,
  maxBytes: number,
  personChosen = false,
): Buffer {
  const validatedPath = importPath(workspace, path, personChosen);
  if (!lstatSync(validatedPath).isFile()) throw new Error("PDF is not a regular file");
  // A FIFO must not block open before cancellation/deadlines can run, even if
  // the path changes after lstat. Revalidate the opened descriptor below.
  const fd = openSync(
    validatedPath,
    constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW,
  );
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > maxBytes)
      throw new Error("PDF byte limit exceeded or not a regular file");
    // One more than it has: a file that grows while it is read is seen.
    const buffer = Buffer.alloc(stat.size + 1);
    let size = 0;
    while (size < buffer.length) {
      const n = readSync(fd, buffer, size, buffer.length - size, null);
      if (!n) break;
      size += n;
    }
    if (size > stat.size) throw new Error("the PDF changed while it was read");
    return buffer.subarray(0, size);
  } finally {
    closeSync(fd);
  }
}
export function pdfHash(bytes: Buffer): string {
  return contentHash(bytes);
}
/** Poppler is optional (ADR-0066 s.9): asking for it where it is not installed says so. */
export const POPPLER_MISSING =
  "Poppler is not installed (/usr/bin/pdfinfo, /usr/bin/pdftotext); the pdfjs reader needs no binary";
/** Whether the optional Poppler reader can run here. */
export function popplerInstalled(): boolean {
  return existsSync("/usr/bin/pdfinfo") && existsSync("/usr/bin/pdftotext");
}
function poppler(
  binary: "/usr/bin/pdfinfo" | "/usr/bin/pdftotext",
  args: string[],
  bytes: Buffer,
  maxBuffer: number,
  timeout: number,
  signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = execFile(
      binary,
      args,
      { encoding: "utf8", maxBuffer, timeout, signal, killSignal: "SIGKILL", shell: false },
      (error, stdout) => {
        if (error && (error as NodeJS.ErrnoException).code === "ENOENT")
          reject(new Error(POPPLER_MISSING, { cause: error }));
        else if (error) reject(error);
        else resolve(stdout);
      },
    );
    // A rejected PDF may close stdin early. The process error remains authoritative.
    child.stdin?.on("error", () => {});
    child.stdin?.end(bytes);
  });
}
/**
 * The optional Poppler reader. Fixed installed executables and argv; PDF bytes go through stdin, never
 * model paths. `readPdfWithPdfjs` is the reader that needs no binary.
 */
export async function readPdf(request: PdfRequest): Promise<PdfText> {
  const limits = pdfLimits(request.limits);
  const signal = request.signal
    ? AbortSignal.any([request.signal, AbortSignal.timeout(limits.timeoutMs)])
    : AbortSignal.timeout(limits.timeoutMs);
  signal.throwIfAborted();
  if (
    !Array.isArray(request.pages) ||
    !request.pages.length ||
    request.pages.length > limits.maxSelectedPages ||
    new Set(request.pages).size !== request.pages.length ||
    request.pages.some((n) => !Number.isSafeInteger(n) || n < 1)
  ) {
    throw new Error("invalid page selection");
  }
  const bytes = pdfBytes(request.workspace, request.pdfPath, limits.maxPdfBytes);
  const info = await poppler("/usr/bin/pdfinfo", ["-"], bytes, 64 * 1024, limits.timeoutMs, signal);
  const pageCount = Number(/^Pages:\s+(\d+)\s*$/m.exec(info)?.[1]);
  if (!Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > limits.maxPages)
    throw new Error("PDF page count limit exceeded");
  if (request.pages.some((n) => n > pageCount))
    throw new Error("invalid page selection: page does not exist");
  const pages: PdfPage[] = [];
  let totalBytes = 0;
  for (let page = 1; page <= pageCount; page++) {
    const text = await poppler(
      "/usr/bin/pdftotext",
      ["-f", String(page), "-l", String(page), "-layout", "-enc", "UTF-8", "-", "-"],
      bytes,
      limits.maxTextBytes,
      limits.timeoutMs,
      signal,
    );
    totalBytes += Buffer.byteLength(text);
    if (totalBytes > limits.maxTextBytes) throw new Error("PDF text byte limit exceeded");
    pages.push({ page, text });
  }
  const selected = request.pages.map((page) => {
    const selectedPage = pages[page - 1];
    if (!selectedPage) throw new Error("invalid page selection");
    return selectedPage;
  });
  if (selected.reduce((n, p) => n + Buffer.byteLength(p.text), 0) > limits.maxSelectedTextBytes)
    throw new Error("selected text byte limit exceeded");
  signal.throwIfAborted();
  return { assetId: pdfHash(bytes), pageCount, pages, selected };
}
/** Page text verifies page-only addresses, never region/position/prefix semantics. */
export function checkPdfLocator(
  locator: Locator,
  pdf: PdfText,
  options: { readonly reader?: PdfReaderId } = {},
): LocatorDecision {
  const reader = options.reader ?? pdf.reader ?? "poppler";
  if (validateLocator(locator).length)
    return {
      outcome: "fail",
      reason: "invalid locator structure",
      limitations: [],
      quoteMatch: QUOTE_MATCH_VERSION,
    };
  const fragments = locator.selectors.filter((s) => s.type === "FragmentSelector");
  const quotes = locator.selectors.filter((s) => s.type === "TextQuoteSelector");
  const fragment = fragments[0];
  const unsupported =
    fragments.length !== 1 ||
    fragment?.conformsTo !== PDF_FRAGMENT_SPEC ||
    !/^page=[1-9]\d*$/.test(fragment.value) ||
    quotes.length > 1 ||
    locator.selectors.some(
      (s) =>
        s.type === "TextPositionSelector" ||
        (s.type === "TextQuoteSelector" && (s.prefix !== undefined || s.suffix !== undefined)),
    );
  if (unsupported)
    return {
      outcome: "inconclusive",
      reason:
        "unsupported selector: only one page-only PDF fragment and optional exact quote can be checked",
      limitations: ["no region, position, prefix or suffix verification"],
      quoteMatch: QUOTE_MATCH_VERSION,
    };
  const page = Number(fragment.value.slice(5));
  const exact = quotes[0]?.exact;
  const addressed = pdf.pages.find((p) => p.page === page);
  const ownMatches = exact === undefined || !addressed ? 0 : countQuoteMatches(addressed, exact);
  const otherPages = exact === undefined ? [] : pdf.pages.filter((p) => p !== addressed);
  // The page-only address chooses the page, not a place in it: twice on it, or in several other places
  // with none on it, leaves nothing to choose between (ADR-0006, amendment 2026-12-10).
  const elsewhere = otherPages.reduce((sum, p) => sum + countQuoteMatches(p, exact ?? ""), 0);
  const quote: QuoteObservation =
    exact === undefined
      ? "absent"
      : ownMatches === 1
        ? "in-region"
        : ownMatches > 1 || elsewhere > 1
          ? "ambiguous"
          : elsewhere === 1
            ? "elsewhere"
            : "nowhere";
  const decision = decideLocatorValidity({
    attempted: true,
    assetAvailable: true,
    structureResolves: locator.assetId === pdf.assetId && addressed !== undefined,
    quote,
  });
  return {
    ...decision,
    limitations: [
      ...decision.limitations,
      "page-text comparison only; semantic support not assessed",
      `quote absence is bounded by ${reader === "pdfjs" ? "pdf.js" : "Poppler"} text extraction`,
    ],
  };
}

/**
 * Whole-document text for the library: one block per page, in reading order, by the optional Poppler
 * reader (kept so the text `pdf-poppler@1` made can be reproduced; new text is read by pdf.js). Poppler runs from
 * fixed paths with the bytes on stdin; the caps are the same as for page-selected reading.
 */
export async function pdfPagesText(
  bytes: Buffer,
  options: { readonly signal?: AbortSignal; readonly limits?: Partial<PdfLimits> } = {},
): Promise<{ readonly assetId: string; readonly pages: readonly PdfPage[] }> {
  const limits = pdfLimits(options.limits);
  if (bytes.byteLength > limits.maxPdfBytes) throw new Error("PDF byte limit exceeded");
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("not a PDF");
  const overall = AbortSignal.timeout(limits.timeoutMs * 6);
  const signal = options.signal ? AbortSignal.any([options.signal, overall]) : overall;
  const info = await poppler("/usr/bin/pdfinfo", ["-"], bytes, 64 * 1024, limits.timeoutMs, signal);
  const pageCount = Number(/^Pages:\s+(\d+)\s*$/m.exec(info)?.[1]);
  if (!Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > limits.maxPages) {
    throw new Error("PDF page count limit exceeded");
  }
  const pages: PdfPage[] = [];
  let total = 0;
  for (let page = 1; page <= pageCount; page++) {
    const text = await poppler(
      "/usr/bin/pdftotext",
      ["-f", String(page), "-l", String(page), "-enc", "UTF-8", "-", "-"],
      bytes,
      limits.maxTextBytes,
      limits.timeoutMs,
      signal,
    );
    total += Buffer.byteLength(text);
    if (total > limits.maxTextBytes) throw new Error("PDF text byte limit exceeded");
    pages.push({ page, text });
  }
  return { assetId: pdfHash(bytes), pages };
}
