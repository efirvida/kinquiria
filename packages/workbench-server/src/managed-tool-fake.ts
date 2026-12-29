/**
 * Stand-ins for the releases of the managed tools, for tests and for the UI specs: archive builders (a `tar.gz` with
 * directories, symbolic links and long names, a `zip` with several entries) and a server on 127.0.0.1 that serves one
 * archive the way a test needs. Nothing here reaches a network.
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { crc32, deflateRawSync, gzipSync } from "node:zlib";
import { ENGRAM_RELEASE_OVERRIDE_ENV } from "./engram-tool.js";
import { LEAN_FOLDER, RELEASE_OVERRIDE_ENV as LEAN_OVERRIDE_ENV } from "./lean-tool.js";
import { RELEASE_OVERRIDE_ENV as LTEX_OVERRIDE_ENV } from "./ltex-tool.js";
import { PIXI_RELEASE_OVERRIDE_ENV } from "./pixi-tool.js";

export type FakeMode =
  /** The archive, as it is. */
  | "good"
  /** The archive, with a sha256 in the release that it does not have. */
  | "wrong-hash"
  /** An archive whose entries are not the ones the tool expects. */
  | "bad-entry"
  /** Sends nine tenths of the archive and closes the connection. */
  | "drop"
  /** Sends 38 percent of the archive and then waits until the client gives up or `release()` is called. */
  | "slow"
  /** Nothing is listening at the release's address: the host cannot be reached. */
  | "offline";

export interface FakeRelease {
  /** The server's environment entry that points the application at this release. */
  readonly env: Readonly<Record<string, string>>;
  readonly url: string;
  /** Lets a `slow` transfer end (the rest of the archive is sent). */
  release(): void;
  /** How many requests the release has answered: nothing is fetched before a person confirms, so a test reads zero. */
  served(): number;
  close(): Promise<void>;
}

export const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** Serves `archive` on a loopback port, the way `mode` says. */
export async function serveArchive(spec: {
  archive: Buffer;
  mode: FakeMode;
  envName: string;
  name: string;
  programBytes?: number;
  archiveKind?: "tar.gz" | "zip";
}): Promise<FakeRelease> {
  const { archive, mode } = spec;
  const waiting = new Set<() => void>();
  let answered = 0;
  const server = createServer((request, response) => {
    answered++;
    response.writeHead(200, { "content-length": String(archive.length) });
    if (mode === "slow") {
      const sent = Math.ceil(archive.length * 0.38);
      response.write(archive.subarray(0, sent));
      const done = () => response.end(archive.subarray(sent));
      waiting.add(done);
      request.on("close", () => {
        waiting.delete(done);
        response.destroy();
      });
      return;
    }
    if (mode === "drop") {
      response.write(archive.subarray(0, Math.floor(archive.length * 0.9)));
      setTimeout(() => request.socket.destroy(), 50);
      return;
    }
    response.end(archive);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/${spec.name}`;
  // A release nobody answers for: the port was free a moment ago and is closed again.
  if (mode === "offline") await new Promise<void>((resolve) => server.close(() => resolve()));
  const entry = {
    url,
    bytes: archive.length,
    sha256: mode === "wrong-hash" ? "0".repeat(64) : sha256(archive),
    name: spec.name,
    ...(spec.archiveKind === undefined ? {} : { archive: spec.archiveKind }),
    ...(spec.programBytes === undefined ? {} : { programBytes: spec.programBytes }),
  };
  return {
    env: { [spec.envName]: JSON.stringify(entry) },
    url,
    served: () => answered,
    release: () => {
      for (const done of [...waiting]) done();
      waiting.clear();
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        if (!server.listening) return resolve();
        server.close(() => resolve());
      }),
  };
}

// ---- archives with a tree ------------------------------------------------------------------------------------------------

export interface TarSpec {
  readonly name: string;
  readonly body?: Buffer | string;
  /** `0` file, `5` directory, `2` symbolic link, `1` hard link, `3` device; default `0`, or `5` for a name ending in `/`. */
  readonly type?: string;
  readonly link?: string;
  readonly mode?: number;
  /** `true`: the name goes in a pax extended header (`path=`). `"time"`: the header says only when the file was changed. */
  readonly pax?: boolean | "time";
}

function block(name: string, size: number, type: string, link: string, mode: number): Buffer {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, "utf8");
  header.write(`${mode.toString(8).padStart(7, "0")}\0`, 100);
  header.write("0000000\0", 108);
  header.write("0000000\0", 116);
  header.write(`${size.toString(8).padStart(11, "0")}\0`, 124);
  header.write("00000000000\0", 136);
  header.write("        ", 148);
  header.write(type, 156);
  header.write(link, 157, 100, "utf8");
  header.write("ustar\0", 257);
  header.write("00", 263);
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return header;
}
const padded = (body: Buffer) =>
  Buffer.concat([body, Buffer.alloc((512 - (body.length % 512)) % 512)]);

export function tarTree(entries: readonly TarSpec[]): Buffer {
  const parts: Buffer[] = [];
  for (const entry of entries) {
    const type = entry.type ?? (entry.name.endsWith("/") ? "5" : "0");
    const body = Buffer.from(entry.body ?? "");
    if (entry.pax) {
      const record = entry.pax === "time" ? " mtime=1797261592.1300776\n" : ` path=${entry.name}\n`;
      let length = record.length + 1;
      while (`${length}${record}`.length !== length) length = `${length}${record}`.length;
      parts.push(
        block("PaxHeader", `${length}${record}`.length, "x", "", 0o644),
        padded(Buffer.from(`${length}${record}`)),
      );
    }
    parts.push(
      block(
        entry.pax === true ? "pax-name" : entry.name,
        type === "0" ? body.length : 0,
        type,
        entry.link ?? "",
        entry.mode ?? (type === "5" ? 0o755 : 0o644),
      ),
    );
    if (type === "0") parts.push(padded(body));
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}
export const tarGzTree = (entries: readonly TarSpec[]): Buffer => gzipSync(tarTree(entries));

export interface ZipSpec {
  readonly name: string;
  readonly body?: Buffer | string;
  /** A Unix mode written in the external attributes (the way `zip` on Linux does), e.g. `0o120777` for a link. */
  readonly mode?: number;
  readonly stored?: boolean;
}

export function zipTree(entries: readonly ZipSpec[]): Buffer {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  let at = 0;
  for (const entry of entries) {
    const body = Buffer.from(entry.body ?? "");
    const raw = entry.stored === true ? body : deflateRawSync(body);
    const name = Buffer.from(entry.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(entry.stored === true ? 0 : 8, 8);
    local.writeUInt32LE(crc32(body), 14);
    local.writeUInt32LE(raw.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(entry.stored === true ? 0 : 8, 10);
    central.writeUInt32LE(crc32(body), 16);
    central.writeUInt32LE(raw.length, 20);
    central.writeUInt32LE(body.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((entry.mode ?? 0o644) << 16) >>> 0, 38);
    central.writeUInt32LE(at, 42);
    const file = Buffer.concat([local, name, raw]);
    files.push(file);
    directory.push(Buffer.concat([central, name]));
    at += file.length;
  }
  const dir = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...files, dir, end]);
}

// ---- the LTeX+ release -----------------------------------------------------------------------------------------------------

const LTEX_TOP = "ltex-ls-plus-19.0.0";
/** A launcher that answers `--version` the way the real one does. */
export const LTEX_LAUNCHER = `#!/bin/sh\ncase "$1" in --version) echo '{"ltex-ls":"19.0.0","java":"21.0.10"}';; esac\n`;

/** A stand-in for the LTeX+ release: its one folder, a launcher, a ten-megabyte incompressible jar so progress has bytes to count, and a link. */
export async function serveFakeLtexRelease(mode: FakeMode): Promise<FakeRelease> {
  const folder = mode === "bad-entry" ? "not-ltex" : LTEX_TOP;
  const archive = tarGzTree([
    { name: `./${folder}/` },
    { name: `./${folder}/bin/` },
    { name: `./${folder}/bin/ltex-ls-plus`, body: LTEX_LAUNCHER, mode: 0o755 },
    { name: `./${folder}/lib/` },
    { name: `./${folder}/lib/ltex.jar`, body: randomBytes(10_000_000) },
    { name: `./${folder}/jdk/` },
    { name: `./${folder}/jdk/LICENSE`, body: "stand-in" },
    { name: `./${folder}/jdk/COPYING`, type: "2", link: "LICENSE" },
  ]);
  return serveArchive({
    archive,
    mode,
    envName: LTEX_OVERRIDE_ENV,
    name: "ltex-fake.tar.gz",
  });
}

// ---- the pixi release ------------------------------------------------------------------------------------------------------

/** A stand-in for the pixi release: one program that answers `--version`, padded so progress has bytes to count. */
export async function serveFakePixiRelease(mode: FakeMode): Promise<FakeRelease> {
  const program = Buffer.concat([
    Buffer.from('#!/bin/sh\necho "pixi 0.87.0"\nexit 0\n'),
    randomBytes(4_000_000),
  ]);
  return serveArchive({
    archive: tarGzTree([
      // The real archive begins with a header that says only the time of the file.
      { name: mode === "bad-entry" ? "not-pixi" : "pixi", body: program, mode: 0o755, pax: "time" },
    ]),
    mode,
    envName: PIXI_RELEASE_OVERRIDE_ENV,
    name: "pixi-fake.tar.gz",
  });
}

// ---- the Engram release ----------------------------------------------------------------------------------------------------

/**
 * A stand-in for Engram as the application runs it: it says where it listens in one line, asks for the key it was given,
 * keeps what it is told in the folder it was given, and ends when its standard input does.
 */
const ENGRAM = String.raw`
const { createServer } = require("node:http");
const { existsSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
if (process.argv[2] === "version") { console.log("engram 3.9.0"); process.exit(0); }
const file = join(process.env.ENGRAM_DATA_DIR, "kept.json");
const kept = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
const server = createServer(async (request, response) => {
  const say = (status, value) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(value)); };
  if (request.headers.authorization !== "Bearer " + process.env.ENGRAM_TOKEN) return say(401, { error: "authorization required" });
  const url = new URL(request.url, "http://here");
  let body = ""; for await (const part of request) body += part;
  if (request.method === "POST" && url.pathname === "/observations") {
    const one = { ...JSON.parse(body), id: kept.length + 1, updated_at: "2026-12-29 13:06:14.688844539" };
    kept.push(one); writeFileSync(file, JSON.stringify(kept));
    return say(201, { id: one.id, status: "saved" });
  }
  if (request.method === "GET" && url.pathname === "/observations") {
    const mine = kept.filter((one) => one.project === url.searchParams.get("project"));
    return mine.length === 0 ? say(404, { code: "unknown_project", error: "not found" }) : say(200, mine);
  }
  say(200, { status: "ok" });
});
server.listen(0, "127.0.0.1", () => console.log(JSON.stringify({ endpoint: "http://127.0.0.1:" + server.address().port, pid: process.pid })));
process.stdin.resume().on("end", () => process.exit(0));
`;
export const FAKE_ENGRAM = Buffer.from(`#!${process.execPath}\n${ENGRAM}`);

export async function serveFakeEngramRelease(mode: FakeMode): Promise<FakeRelease> {
  return serveArchive({
    archive: tarGzTree([
      { name: "tools/cloud-sync-projects.sh", body: Buffer.from("#!/bin/sh\n"), mode: 0o755 },
      { name: mode === "bad-entry" ? "not-engram" : "engram", body: FAKE_ENGRAM, mode: 0o755 },
    ]),
    mode,
    envName: ENGRAM_RELEASE_OVERRIDE_ENV,
    name: "engram-fake.tar.gz",
  });
}

// ---- the Lean release ------------------------------------------------------------------------------------------------------

/** A stand-in for the Lean release of this computer, without Mathlib. */
export async function serveFakeLeanRelease(mode: FakeMode): Promise<FakeRelease> {
  const top = mode === "bad-entry" ? "not-lean" : LEAN_FOLDER();
  const program = process.platform === "win32" ? "lean.exe" : "lean";
  return serveArchive({
    archive: tarGzTree([
      { name: `${top}/` },
      { name: `${top}/bin/` },
      { name: `${top}/bin/${program}`, body: randomBytes(4_000_000), mode: 0o755 },
    ]),
    mode,
    envName: LEAN_OVERRIDE_ENV,
    name: "lean-fake.tar.gz",
  });
}
