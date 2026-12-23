import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

/**
 * Where the app keeps what it knows, in two folders so that settings can be reset without losing work:
 *
 * - the CONFIGURATION folder, in the operating system's place for an application's files (`~/.config/kinquiria`
 *   on Linux, `$XDG_CONFIG_HOME` honoured; `~/Library/Application Support/kinquiria` on macOS;
 *   `%APPDATA%\kinquiria` on Windows). It also holds Electron's own state. Deleting it resets the app.
 * - the DATA folder, `~/.kinquiria`: what belongs to the person and is shared by every project (libraries and
 *   their registry, the embedding model, the list of recent projects).
 *
 * `KINQUIRIA_CONFIG_HOME` and `KINQUIRIA_DATA_HOME` name either folder; `KINQUIRIA_HOME` names one folder that
 * holds both (isolated runs and tests).
 */
export function appConfigHome(
  env: NodeJS.ProcessEnv = process.env,
  home = homedir(),
  platform: NodeJS.Platform = process.platform,
): string {
  const set = env.KINQUIRIA_CONFIG_HOME || env.KINQUIRIA_HOME;
  if (set) return set;
  if (platform === "win32")
    return join(env.APPDATA || join(home, "AppData", "Roaming"), "kinquiria");
  if (platform === "darwin") return join(home, "Library", "Application Support", "kinquiria");
  const xdg = env.XDG_CONFIG_HOME;
  return join(xdg !== undefined && isAbsolute(xdg) ? xdg : join(home, ".config"), "kinquiria");
}

/**
 * The file of provider keys: `KINQUIRIA_CREDENTIALS`, or `secrets/credentials.json` in the configuration folder. One
 * place, because the app writes it and the agent's tools read it.
 */
export function credentialsFile(
  env: NodeJS.ProcessEnv = process.env,
  configDir = appConfigHome(env),
): string {
  return env.KINQUIRIA_CREDENTIALS || join(configDir, "secrets", "credentials.json");
}

export function appDataHome(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  return env.KINQUIRIA_DATA_HOME || env.KINQUIRIA_HOME || join(home, ".kinquiria");
}
