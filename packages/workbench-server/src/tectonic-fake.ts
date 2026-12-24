/**
 * A stand-in for the Tectonic release, for tests and for the UI specs: small archives (a `tar.gz` or a `zip` holding a shell
 * script that answers `--version`) and a server on 127.0.0.1 that serves one of them in the way a test needs. Nothing here
 * reaches a network. The server is pointed at it by `KINQUIRIA_TEST_TECTONIC_RELEASE` (see `tectonic-tool.ts`).
 */
import { createHash, randomBytes } from "node:crypto";
import { deflateRawSync, gzipSync } from "node:zlib";
import { type FakeMode, type FakeRelease, serveArchive } from "./managed-tool-fake.js";
import { RELEASE_OVERRIDE_ENV } from "./tectonic-tool.js";

export type { FakeMode, FakeRelease };

export function tarEntry(name: string, body: Buffer, type = "0"): Buffer {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, "utf8");
  header.write("0000755\0", 100);
  header.write("0000000\0", 108);
  header.write("0000000\0", 116);
  header.write(`${body.length.toString(8).padStart(11, "0")}\0`, 124);
  header.write("00000000000\0", 136);
  header.write("        ", 148);
  header.write(type, 156);
  header.write("ustar\0", 257);
  header.write("00", 263);
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  const padding = Buffer.alloc((512 - (body.length % 512)) % 512);
  return Buffer.concat([header, body, padding]);
}
export const tarGz = (entries: readonly [string, Buffer][]): Buffer =>
  gzipSync(
    Buffer.concat([...entries.map(([name, body]) => tarEntry(name, body)), Buffer.alloc(1024)]),
  );

/** It ends with `exit`: the release pads it with random bytes, which the shell would otherwise run as commands. */
export const PROGRAM = Buffer.from(
  '#!/bin/sh\ncase "$1" in --version) echo "Tectonic 0.99.0 (a stand-in)";; esac\nexit 0\n',
);
export const good = () => tarGz([["tectonic", PROGRAM]]);
export const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

export function zipOf(name: string, body: Buffer): Buffer {
  const raw = deflateRawSync(body);
  const nameBytes = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(raw.length, 18);
  local.writeUInt32LE(body.length, 22);
  local.writeUInt16LE(nameBytes.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(raw.length, 20);
  central.writeUInt32LE(body.length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  central.writeUInt32LE(0, 42);
  const first = Buffer.concat([local, nameBytes, raw]);
  const directory = Buffer.concat([central, nameBytes]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(first.length, 16);
  return Buffer.concat([first, directory, end]);
}

/** Serves one fake archive on a loopback port, the way `mode` says. The body is incompressible and ten megabytes, so progress has bytes to count. */
export async function serveFakeRelease(mode: FakeMode): Promise<FakeRelease> {
  const padded = Buffer.concat([PROGRAM, randomBytes(10_000_000)]);
  const archive =
    mode === "bad-entry" ? tarGz([["not-tectonic", padded]]) : tarGz([["tectonic", padded]]);
  return serveArchive({
    archive,
    mode,
    envName: RELEASE_OVERRIDE_ENV,
    name: "tectonic-fake.tar.gz",
  });
}
