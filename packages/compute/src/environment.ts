/**
 * Execution-environment identity for a Run (ADR-0042). A descriptor declares the
 * scientific environment; a snapshot is the verified, digest-bound record of it.
 * Every path is fail-closed: an empty pin is never silently treated as no pin.
 */
import { createHash } from "node:crypto";

export interface MicromambaPin {
  readonly digest: string;
  readonly size: number;
}

export interface EnvironmentDescriptor {
  readonly kind: "conda" | "none";
  readonly name?: string;
  /**
   * The exact lock text, e.g. the output of `conda list --explicit`, or one lock
   * per conda platform (`linux-64`, `win-64`…). A text lock declares its own
   * platform in its first line, `# platform: <name>`, and serves only that one.
   */
  readonly lock?: string | Readonly<Record<string, string>>;
  readonly micromamba?: MicromambaPin;
}

export interface EnvironmentSnapshot {
  readonly kind: "conda" | "none";
  /** `sha256:<hex>` over the canonical descriptor. */
  readonly digest: string;
  readonly lockDigest?: string;
  readonly lockBytes?: number;
  /** The conda platforms a per-platform lock covers, sorted. */
  readonly lockPlatforms?: readonly string[];
  readonly micromambaDigest?: string;
  readonly micromambaBytes?: number;
}

export class UnresolvedEnvironment extends Error {}

const SHA256 = /^sha256:[a-f0-9]{64}$/;
const sha256 = (bytes: string | Buffer) =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

function validatePin(pin: MicromambaPin): void {
  if (!SHA256.test(pin.digest) || !Number.isInteger(pin.size) || pin.size <= 0)
    throw new UnresolvedEnvironment(
      "micromamba pin needs a sha256 digest and a positive integer size",
    );
}

/** Throws `UnresolvedEnvironment` for any descriptor that cannot be verified. */
export function describeEnvironment(d: EnvironmentDescriptor): EnvironmentSnapshot {
  if (d.kind === "none") {
    if (d.lock !== undefined || d.name !== undefined || d.micromamba !== undefined)
      throw new UnresolvedEnvironment(
        'kind "none" is an explicit fact and cannot carry a name, lock or micromamba pin',
      );
    return { kind: "none", digest: canonicalDigest(d) };
  }
  if (d.kind !== "conda")
    throw new UnresolvedEnvironment(`unknown environment kind: ${String(d.kind)}`);
  if (!d.name?.trim())
    throw new UnresolvedEnvironment(
      "a declared but empty pin is not an environment: kind conda needs a non-empty name",
    );
  if (d.micromamba !== undefined) validatePin(d.micromamba);
  const common = {
    kind: "conda" as const,
    digest: canonicalDigest(d),
    ...(d.micromamba
      ? { micromambaDigest: d.micromamba.digest, micromambaBytes: d.micromamba.size }
      : {}),
  };
  if (typeof d.lock === "string") {
    if (!d.lock.trim())
      throw new UnresolvedEnvironment(
        "a declared but empty pin is not an environment: kind conda needs a non-empty lock",
      );
    return { ...common, lockDigest: sha256(d.lock), lockBytes: Buffer.byteLength(d.lock, "utf8") };
  }
  if (d.lock === undefined || Object.keys(d.lock).length === 0)
    throw new UnresolvedEnvironment(
      "a declared but empty pin is not an environment: kind conda needs a non-empty lock",
    );
  const canonical = sortedLocks(d.lock);
  for (const [platform, text] of Object.entries(canonical))
    if (!text.trim())
      throw new UnresolvedEnvironment(`the lock for ${platform} is empty: an empty pin is no pin`);
  const bytes = JSON.stringify(canonical);
  return {
    ...common,
    lockDigest: sha256(bytes),
    lockBytes: Buffer.byteLength(bytes, "utf8"),
    lockPlatforms: Object.keys(canonical),
  };
}

function sortedLocks(record: Readonly<Record<string, string>>): Record<string, string> {
  const sorted: Record<string, string> = {};
  for (const key of Object.keys(record).sort()) sorted[key] = record[key] ?? "";
  return sorted;
}

function canonicalDigest(d: EnvironmentDescriptor): string {
  const lock =
    typeof d.lock === "string" || d.lock === undefined ? (d.lock ?? null) : sortedLocks(d.lock);
  return sha256(
    JSON.stringify({
      kind: d.kind,
      name: d.name ?? null,
      lock,
      micromamba: d.micromamba ? { digest: d.micromamba.digest, size: d.micromamba.size } : null,
    }),
  );
}

const HEADER = /^# platform: (\S+)\s*$/m;

/**
 * The lock a Run on `platform` may install from. A text lock serves only the
 * platform its header declares; a record serves only the platform it names.
 * Anything else is refused, never substituted: a lock for another OS installs
 * the wrong binaries.
 */
export function lockFor(d: EnvironmentDescriptor, platform: string): string {
  if (d.kind !== "conda" || d.lock === undefined)
    throw new UnresolvedEnvironment(`no conda lock is declared, so none can serve ${platform}`);
  if (typeof d.lock === "string") {
    const declared = HEADER.exec(d.lock)?.[1];
    if (declared === undefined)
      throw new UnresolvedEnvironment(
        "a text lock has no platform header: declare one lock per platform",
      );
    if (declared !== platform)
      throw new UnresolvedEnvironment(`the lock declares platform ${declared}, not ${platform}`);
    return d.lock;
  }
  const text = Object.hasOwn(d.lock, platform) ? d.lock[platform] : undefined;
  if (text === undefined)
    throw new UnresolvedEnvironment(
      `no lock for ${platform}: declared for ${Object.keys(d.lock).sort().join(", ")}`,
    );
  return text;
}

/** Verification, not declaration: the recorded snapshot must equal the declared descriptor. */
export function environmentRefusal(
  declared: EnvironmentDescriptor,
  recorded: EnvironmentSnapshot,
): string | undefined {
  let expected: EnvironmentSnapshot;
  try {
    expected = describeEnvironment(declared);
  } catch (error) {
    if (error instanceof UnresolvedEnvironment)
      return `declared environment is unresolved: ${error.message}`;
    throw error;
  }
  if (expected.kind !== recorded.kind || expected.digest !== recorded.digest)
    return "recorded environment snapshot does not match the declared environment";
  return undefined;
}
