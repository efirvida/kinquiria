/**
 * A managed tool that is one program (Tectonic, pixi): an archive that holds exactly one file, the program, unpacked into
 * `<home>/bin/`. Any other entry, an absolute path or a `..` refuses the archive. The download, its checks and its task are
 * those of `managed-tool.ts`; the two tools add what is their own (a package cache, how the version is read).
 */
import { chmod, mkdir, open, readFile, rename, rm, rmdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync, inflateRawSync } from "node:zlib";
import {
  createDownloads,
  type InstallContext,
  type ManagedToolName,
  Refused,
  type ReleaseAsset,
  shown,
  sweepPartials,
  type ToolTask,
} from "./managed-tool.js";
import { paxRecords } from "./managed-tool-archive.js";

const MAX_PROGRAM_BYTES = 256 * 1024 * 1024;

// ---- archives ----------------------------------------------------------------------------------------------------------

const cstring = (bytes: Buffer): string => {
  const end = bytes.indexOf(0);
  return bytes.subarray(0, end === -1 ? bytes.length : end).toString("utf8");
};

/** The program of a `.tar.gz` that holds one regular file, named `expected`, and none but those of `beside`, that are left. */
export function programFromTarGz(
  archive: Buffer,
  expected: string,
  beside: readonly string[] = [],
): Buffer {
  const tar = gunzipSync(archive, { maxOutputLength: MAX_PROGRAM_BYTES + 4096 });
  const found: Buffer[] = [];
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const name = cstring(header.subarray(0, 100));
    const prefix = cstring(header.subarray(345, 500));
    const full = prefix === "" ? name : `${prefix}/${name}`;
    const type = String.fromCharCode(header[156] ?? 0);
    const sizeText = cstring(header.subarray(124, 136)).trim();
    const size = /^[0-7]+$/.test(sizeText) ? Number.parseInt(sizeText, 8) : Number.NaN;
    // The checksum counts the header with its own field read as spaces.
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : (header[i] as number);
    if (
      !Number.isSafeInteger(size) ||
      size > MAX_PROGRAM_BYTES ||
      sum !== Number.parseInt(cstring(header.subarray(148, 156)).trim() || "x", 8)
    )
      throw new Refused(
        "The archive is damaged: a header in it cannot be read. Nothing was installed.",
      );
    // An extended header with nothing but times comes before the file in many archives (pixi's among them). One that renames
    // what follows, or says that it has another size, is refused as any other entry.
    if (type === "x") {
      const says = paxRecords(tar.subarray(offset + 512, offset + 512 + size));
      if (says.path === undefined && says.linkpath === undefined && says.size === undefined) {
        offset += 512 + Math.ceil(size / 512) * 512;
        continue;
      }
    }
    const file = type === "0" || type === "\0";
    if (file && beside.includes(full)) {
      offset += 512 + Math.ceil(size / 512) * 512;
      continue;
    }
    if (!file || full !== expected || found.length > 0)
      throw new Refused(
        `The archive has an entry this application will not unpack: ${shown(full)}. Only ${expected} is taken. Nothing was installed.`,
      );
    const body = tar.subarray(offset + 512, offset + 512 + size);
    if (body.length !== size)
      throw new Refused("The archive is damaged: it ends inside a file. Nothing was installed.");
    found.push(Buffer.from(body));
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  const only = found[0];
  if (only === undefined)
    throw new Refused(`The archive does not hold ${expected}. Nothing was installed.`);
  return only;
}

/** The program of a `.zip` that holds one file, named `expected`, and none but those of `beside`, that are left. */
export function programFromZip(
  archive: Buffer,
  expected: string,
  beside: readonly string[] = [],
): Buffer {
  let end = -1;
  for (let i = archive.length - 22; i >= Math.max(0, archive.length - 22 - 65535); i--)
    if (archive.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end === -1)
    throw new Refused("The archive is damaged: no directory in it. Nothing was installed.");
  const count = archive.readUInt16LE(end + 10);
  let at = archive.readUInt32LE(end + 16);
  let program: Buffer | undefined;
  for (let n = 0; n < count; n++) {
    if (at + 46 > archive.length || archive.readUInt32LE(at) !== 0x02014b50)
      throw new Refused(
        "The archive is damaged: a directory entry cannot be read. Nothing was installed.",
      );
    const method = archive.readUInt16LE(at + 10);
    const packed = archive.readUInt32LE(at + 20);
    const unpacked = archive.readUInt32LE(at + 24);
    const nameLength = archive.readUInt16LE(at + 28);
    const extraLength = archive.readUInt16LE(at + 30);
    const commentLength = archive.readUInt16LE(at + 32);
    const local = archive.readUInt32LE(at + 42);
    const name = archive.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    at += 46 + nameLength + extraLength + commentLength;
    if (beside.includes(name)) continue;
    if (name !== expected || program !== undefined || unpacked > MAX_PROGRAM_BYTES)
      throw new Refused(
        `The archive has an entry this application will not unpack: ${shown(name)}. Only ${expected} is taken. Nothing was installed.`,
      );
    if (local + 30 > archive.length || archive.readUInt32LE(local) !== 0x04034b50)
      throw new Refused(
        "The archive is damaged: a file header cannot be read. Nothing was installed.",
      );
    const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
    const data = archive.subarray(start, start + packed);
    if (method !== 0 && method !== 8)
      throw new Refused(
        "The archive uses a compression this application does not read. Nothing was installed.",
      );
    program =
      method === 0
        ? Buffer.from(data)
        : inflateRawSync(data, { maxOutputLength: MAX_PROGRAM_BYTES });
    if (program.length !== unpacked)
      throw new Refused(
        "The archive is damaged: a file is not the size it states. Nothing was installed.",
      );
  }
  if (program === undefined)
    throw new Refused(`The archive does not hold ${expected}. Nothing was installed.`);
  return program;
}

// ---- the program -------------------------------------------------------------------------------------------------------

export interface ManagedProgramOptions {
  readonly tool: ManagedToolName;
  /** The name a person reads in a failure. */
  readonly label: string;
  readonly idPrefix: string;
  /** The program's file, without `.exe`. */
  readonly program: string;
  /** What else its archive holds, by name: it is not unpacked. Any other entry refuses the archive. */
  readonly beside?: readonly string[];
  /** The tool's own folder. */
  readonly home: string;
  readonly platform: NodeJS.Platform;
  readonly arch: string;
  readonly asset: ReleaseAsset | undefined;
  readonly emit?: (task: ToolTask) => void;
}

export function createManagedProgram(options: ManagedProgramOptions) {
  const { home, platform } = options;
  const programName = platform === "win32" ? `${options.program}.exe` : options.program;
  const binDir = join(home, "bin");
  const path = join(binDir, programName);

  /** Only the one executable is unpacked, into the partial folder, and then moved to its place in one rename. */
  async function install({ archivePath, partial, asset: wanted }: InstallContext): Promise<void> {
    const archive = await readFile(archivePath);
    const program =
      wanted.archive === "zip"
        ? programFromZip(archive, programName, options.beside)
        : programFromTarGz(archive, programName, options.beside);
    const unpacked = join(partial, programName);
    const out = await open(unpacked, "wx", 0o755);
    try {
      await out.write(program);
    } finally {
      await out.close();
    }
    await chmod(unpacked, 0o755);
    await mkdir(binDir, { recursive: true });
    await rename(unpacked, path);
  }
  const downloads = createDownloads({
    tool: options.tool,
    label: options.label,
    idPrefix: options.idPrefix,
    home,
    platform,
    arch: options.arch,
    asset: options.asset,
    install,
    ...(options.emit === undefined ? {} : { emit: options.emit }),
  });

  return {
    /** Where the program is once it is installed. */
    path,
    downloads,
    /** The program, when it is in place; `undefined` otherwise. */
    binary: async (): Promise<string | undefined> =>
      (await stat(path).then(
        (info) => info.isFile(),
        () => false,
      ))
        ? path
        : undefined,
    /** Deletes the program, what else the tool keeps in `folders` and any partial download, then the folder if nothing else is in it. */
    async remove(folders: readonly string[] = []): Promise<void> {
      downloads.assertIdle();
      for (const folder of [binDir, ...folders]) await rm(folder, { recursive: true, force: true });
      await sweepPartials(home);
      await rmdir(home).catch(() => undefined);
    },
  };
}
