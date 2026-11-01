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
  /** The exact lock text, e.g. the output of `conda list --explicit`. */
  readonly lock?: string;
  readonly micromamba?: MicromambaPin;
}

export interface EnvironmentSnapshot {
  readonly kind: "conda" | "none";
  /** `sha256:<hex>` over the canonical descriptor. */
  readonly digest: string;
  readonly lockDigest?: string;
  readonly lockBytes?: number;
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
  if (!d.name?.trim() || !d.lock?.trim())
    throw new UnresolvedEnvironment(
      "a declared but empty pin is not an environment: kind conda needs a non-empty name and lock",
    );
  if (d.micromamba !== undefined) validatePin(d.micromamba);
  return {
    kind: "conda",
    digest: canonicalDigest(d),
    lockDigest: sha256(d.lock),
    lockBytes: Buffer.byteLength(d.lock, "utf8"),
    ...(d.micromamba
      ? { micromambaDigest: d.micromamba.digest, micromambaBytes: d.micromamba.size }
      : {}),
  };
}

function canonicalDigest(d: EnvironmentDescriptor): string {
  return sha256(
    JSON.stringify({
      kind: d.kind,
      name: d.name ?? null,
      lock: d.lock ?? null,
      micromamba: d.micromamba ? { digest: d.micromamba.digest, size: d.micromamba.size } : null,
    }),
  );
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
