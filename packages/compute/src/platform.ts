/**
 * Where conda keeps things on each operating system (ADR-0042, amended 2026-11-02).
 * Pure: no filesystem, no process, so every OS is testable from any machine.
 * Layout follows what Claude Science ships for Windows: python.exe at the
 * environment root and the executables in Scripts.
 */
/** The platform names conda publishes packages under. */
export type CondaPlatform = "linux-64" | "linux-aarch64" | "osx-64" | "osx-arm64" | "win-64";

const PLATFORMS: Readonly<Record<string, CondaPlatform>> = {
  "linux/x64": "linux-64",
  "linux/arm64": "linux-aarch64",
  "darwin/x64": "osx-64",
  "darwin/arm64": "osx-arm64",
  "win32/x64": "win-64",
};

export function condaPlatform(platform: string, arch: string): CondaPlatform {
  const name = PLATFORMS[`${platform}/${arch}`];
  if (name === undefined) throw new Error(`no conda platform for ${platform}/${arch}`);
  return name;
}

export interface CondaLayout {
  /** Interpreter, relative to the environment prefix. */
  readonly python: string;
  /** Directory of the executables, relative to the prefix. */
  readonly bin: string;
  readonly micromamba: string;
}

export function condaLayout(platform: string): CondaLayout {
  if (platform === "win32")
    return { python: "python.exe", bin: "Scripts", micromamba: "micromamba.exe" };
  return { python: "bin/python", bin: "bin", micromamba: "micromamba" };
}

/** Joined with the separator of the platform asked for, not the host's: `path.join` would use "/" on Linux for a Windows prefix. */
export function pythonPath(prefix: string, platform: string): string {
  const separator = platform === "win32" ? "\\" : "/";
  const base = prefix.replace(/[\\/]+$/, "");
  return `${base}${separator}${condaLayout(platform).python.replace(/\//g, separator)}`;
}
