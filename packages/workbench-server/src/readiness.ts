import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { RuntimeSandbox } from "@kinquiria/compute";
import { appConfigHome, appDataHome } from "@kinquiria/harness";
import { createCredentialsStore } from "./credentials.js";
import { transformersSupport } from "./embedding-tasks.js";
import { findPixi, run } from "./environments.js";
import { detectLatex } from "./latex-environment.js";
import { systemToolchain } from "./manuscript-build.js";
import type { Methods } from "./methods.js";
import { defaultCatalog } from "./provider-catalog.js";
import { createProvidersService } from "./providers.js";
import { createTectonicTool } from "./tectonic-tool.js";

export type StartupReadiness = Methods["startup.readiness"]["result"];

export interface ReadinessOptions {
  readonly env?: NodeJS.ProcessEnv;
  /** The folders the project servers use (see `createWorkbenchServer`); default: the operating system's. */
  readonly dataDir?: string;
  readonly configDir?: string;
  readonly home?: string;
}

/**
 * The first-run checklist of the Welcome screen, answered with no project open (ADR-0066 s.5, T2.4's reading half).
 * It only looks: files and folders are read, the programs found are asked `--version`, and nothing is written,
 * downloaded or sent. The fetches themselves (pixi, Tectonic, the search model) are the project server's, behind
 * the person's confirmation.
 */
export async function probeReadiness(options: ReadinessOptions = {}): Promise<StartupReadiness> {
  const env = options.env ?? process.env;
  const dataDir = options.dataDir ?? appDataHome(env, options.home);
  const configDir = options.configDir ?? appConfigHome(env, options.home);
  const credentialsPath =
    env.KINQUIRIA_CREDENTIALS ?? join(configDir, "secrets", "credentials.json");
  const catalog = () => defaultCatalog;
  const credentials = createCredentialsStore(credentialsPath, env, () =>
    catalog().map((c) => c.id),
  );
  const providers = createProvidersService({
    path: join(configDir, "providers.json"),
    credentials,
    catalog,
    plugins: () => [],
    subscriptionsPath: join(dirname(credentialsPath), "subscriptions.json"),
  });
  const pixi = findPixi({
    env,
    home: options.home ?? homedir(),
    platform: process.platform,
    exec: run,
  });
  const latex = detectLatex(systemToolchain(env));
  const tectonic = createTectonicTool({ home: join(dataDir, "tools", "tectonic"), env }).status();
  const sandbox = new RuntimeSandbox().available().catch(() => false);
  const support = transformersSupport(env, dataDir);

  const [foundPixi, foundLatex, managed, sandboxed] = await Promise.all([
    pixi,
    latex,
    tectonic,
    sandbox,
  ]);
  const connected = providers
    .list()
    .providers.filter((provider) => provider.status === "Connected")
    .map((provider) => ({
      name: provider.name,
      keptIn:
        provider.credential.source === "stored"
          ? ("file" as const)
          : provider.credential.source === "environment"
            ? ("environment" as const)
            : ("none" as const),
    }));
  const route = foundLatex.route;
  const fromManaged = route === undefined && managed.installed && managed.path !== undefined;
  const tool = route?.tool ?? (fromManaged ? "tectonic" : undefined);
  const first = [...foundLatex.engines, ...foundLatex.drivers].find((t) => t.name === tool);
  const version = fromManaged ? managed.version : first?.version;
  return {
    provider: { connected },
    pixi: {
      found: foundPixi.found,
      ...(foundPixi.path === undefined ? {} : { path: foundPixi.path }),
      ...(foundPixi.version === undefined ? {} : { version: foundPixi.version }),
    },
    sandbox: { available: sandboxed },
    tex: {
      found: tool !== undefined,
      ...(tool === undefined ? {} : { tool }),
      ...(version === undefined ? {} : { version }),
      ...(fromManaged ? { managed: true } : {}),
      ...(foundLatex.distribution === undefined
        ? {}
        : { distribution: foundLatex.distribution.name }),
    },
    model: { name: support.model, installed: support.installed() },
  };
}
