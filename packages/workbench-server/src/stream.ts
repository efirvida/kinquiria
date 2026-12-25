/**
 * The byte stream of the project's files (ADR-0060 §2, Stream): one reader behind two doors, the `kq-file:` scheme of the
 * Electron build (main registers it) and `GET /files/<path>` of the browser build. A request is a project-relative path and
 * an optional `Range` header; the answer is a status, headers and a body. `Range` is honoured (one range), a bad one is 416,
 * the type is the format's, `nosniff` is always set, and a symlink is never followed. Confinement is the harness's
 * `workspacePath` plus the refusals below; an error body never names a path.
 */
import { constants, realpathSync } from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";
import { Readable } from "node:stream";
import { mediaTypeOf } from "@kinquiria/formats";
import { workspacePath } from "@kinquiria/harness";

export interface StreamRequest {
  /** Project-relative, already URL-decoded. */
  readonly path: string;
  /** The `Range` header, if any. */
  readonly range?: string | undefined;
  readonly method?: "GET" | "HEAD";
}

export interface StreamResponse {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body?: Readable;
}

/** The bytes at `offset`, at most `length` of them: what `reader.read` and the stream both read with. */
export async function readRange(file: FileHandle, offset: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, offset);
  return buffer.subarray(0, bytesRead);
}

/**
 * One range of a file of `size` bytes: `undefined` when the header is absent or in a unit other than bytes (served whole),
 * `unsatisfiable` when it is malformed, names several ranges or starts past the end (416), else the inclusive bounds.
 */
export function parseRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | "unsatisfiable" | undefined {
  if (header === undefined) return undefined;
  const unit = /^\s*([A-Za-z]+)\s*=(.*)$/.exec(header);
  if (unit === null || unit[1]?.toLowerCase() !== "bytes") return undefined;
  const spec = /^\s*(\d*)\s*-\s*(\d*)\s*$/.exec(unit[2] ?? "");
  if (spec === null) return "unsatisfiable";
  const [, from = "", to = ""] = spec;
  if (from === "" && to === "") return "unsatisfiable";
  if (size === 0) return "unsatisfiable";
  if (from === "") {
    const suffix = Number(to);
    return suffix === 0 ? "unsatisfiable" : { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(from);
  const end = to === "" ? size - 1 : Math.min(Number(to), size - 1);
  if (!Number.isSafeInteger(start) || start >= size || end < start) return "unsatisfiable";
  return { start, end };
}

const CHUNK = 64 * 1024;
const SAFE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
  // A file opened by its address alone (a script inside an SVG, say) can run nothing and load nothing.
  "Content-Security-Policy": "default-src 'none'; sandbox",
} as const;
const errno = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;
const posix = (path: string) => path.split(sep).join("/");

const httpRefusal = (
  status: number,
  text: string,
  extra: Record<string, string> = {},
): StreamResponse => ({
  status,
  headers: {
    ...SAFE_HEADERS,
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": String(Buffer.byteLength(text)),
    ...extra,
  },
  body: Readable.from([text]),
});

export function createFileStreamer(options: { readonly projectDir: string }) {
  async function serve(request: StreamRequest): Promise<StreamResponse> {
    const method = request.method ?? "GET";
    if (method !== "GET" && method !== "HEAD")
      return httpRefusal(405, "Method not allowed", { Allow: "GET, HEAD" });
    const path = request.path;
    if (path === "" || path.includes("\0") || isAbsolute(path) || /^[A-Za-z]:/.test(path))
      return httpRefusal(400, "Bad path");
    const parts = path.split(/[\\/]/);
    if (parts.includes("..")) return httpRefusal(400, "Bad path");
    if (parts.includes(".git")) return httpRefusal(403, "Forbidden");

    let target: string;
    try {
      const root = realpathSync(options.projectDir);
      target = workspacePath(options.projectDir, path);
      const rel = posix(relative(root, target));
      if (rel === "" || rel === ".." || rel.startsWith("../") || isAbsolute(rel))
        return httpRefusal(403, "Forbidden");
    } catch (error) {
      if (errno(error) === "ENOENT" || errno(error) === "ENOTDIR")
        return httpRefusal(404, "Not found");
      return httpRefusal(403, "Forbidden");
    }

    let file: FileHandle;
    try {
      // O_NOFOLLOW: a symlink swapped in after the check above is refused by the open itself.
      file = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
    } catch (error) {
      if (errno(error) === "ENOENT" || errno(error) === "ENOTDIR")
        return httpRefusal(404, "Not found");
      return httpRefusal(403, "Forbidden");
    }
    let keep = false;
    try {
      const info = await file.stat();
      if (!info.isFile()) return httpRefusal(404, "Not found");
      const size = info.size;
      const range = parseRange(request.range, size);
      if (range === "unsatisfiable")
        return httpRefusal(416, "Range not satisfiable", { "Content-Range": `bytes */${size}` });
      const start = range?.start ?? 0;
      const end = range?.end ?? size - 1;
      const length = size === 0 ? 0 : end - start + 1;
      const headers: Record<string, string> = {
        ...SAFE_HEADERS,
        "Content-Type": mediaTypeOf(path) ?? "application/octet-stream",
        "Content-Length": String(length),
        "Accept-Ranges": "bytes",
        ...(range === undefined ? {} : { "Content-Range": `bytes ${start}-${end}/${size}` }),
      };
      const status = range === undefined ? 200 : 206;
      if (method === "HEAD" || length === 0) return { status, headers };
      keep = true;
      async function* chunks() {
        try {
          for (let at = start; at <= end; ) {
            const bytes = await readRange(file, at, Math.min(CHUNK, end - at + 1));
            if (bytes.length === 0) return;
            at += bytes.length;
            yield bytes;
          }
        } finally {
          await file.close().catch(() => undefined);
        }
      }
      return { status, headers, body: Readable.from(chunks(), { objectMode: false }) };
    } finally {
      if (!keep) await file.close().catch(() => undefined);
    }
  }
  return { serve };
}
