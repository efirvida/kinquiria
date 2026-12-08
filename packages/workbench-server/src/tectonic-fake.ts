/**
 * A stand-in for the Tectonic release, for tests and for the UI specs: small archives (a `tar.gz` or a `zip` holding a shell
 * script that answers `--version`) and a server on 127.0.0.1 that serves one of them in the way a test needs. Nothing here
 * reaches a network. The server is pointed at it by `KINQUIRIA_TEST_TECTONIC_RELEASE` (see `tectonic-tool.ts`).
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { deflateRawSync, gzipSync } from "node:zlib";
import { RELEASE_OVERRIDE_ENV } from "./tectonic-tool.js";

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

export const PROGRAM = Buffer.from(
  '#!/bin/sh\ncase "$1" in --version) echo "Tectonic 0.99.0 (a stand-in)";; esac\n',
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

export type FakeMode =
  /** The archive, as it is. */
  | "good"
  /** The archive, with a sha256 in the release that it does not have. */
  | "wrong-hash"
  /** An archive whose one entry is not named `tectonic`. */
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

/** Serves one fake archive on a loopback port, the way `mode` says. The body is incompressible and ten megabytes, so progress has bytes to count. */
export async function serveFakeRelease(mode: FakeMode): Promise<FakeRelease> {
  const padded = Buffer.concat([PROGRAM, randomBytes(10_000_000)]);
  const archive =
    mode === "bad-entry" ? tarGz([["not-tectonic", padded]]) : tarGz([["tectonic", padded]]);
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
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/tectonic-fake.tar.gz`;
  // A release nobody answers for: the port was free a moment ago and is closed again.
  if (mode === "offline") await new Promise<void>((resolve) => server.close(() => resolve()));
  const entry = {
    url,
    bytes: archive.length,
    sha256: mode === "wrong-hash" ? "0".repeat(64) : sha(archive),
    name: "tectonic-fake.tar.gz",
  };
  return {
    env: { [RELEASE_OVERRIDE_ENV]: JSON.stringify(entry) },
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
