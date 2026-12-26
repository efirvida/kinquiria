import { RuntimeSandbox } from "@kinquiria/compute";
import { EMBEDDING_MODEL_SOURCE, type EmbeddingSupport } from "./embedding-tasks.js";
import type { Environments } from "./environments.js";
import type { createToolchainReport } from "./latex-environment.js";
import type { LtexTool } from "./ltex-tool.js";
import type { Methods } from "./methods.js";
import type { PandocTool } from "./pandoc-tool.js";
import type { PixiTool } from "./pixi-tool.js";
import type { createProvidersService } from "./providers.js";

export type StartupReadiness = Methods["startup.readiness"]["result"];

/** How long the look waits for the plugins to say which providers they bring; the rest is known at once. */
const PLUGINS_MS = 5000;

const HOW = {
  subscription: "account",
  api_key: "key",
  local: "address",
  compatible: "address",
} as const;

/**
 * What this computer has to work with (ADR-0066 s.5, T2.4's reading half). It only looks: files and folders are read, the
 * programs found are asked `--version`, and nothing is written, downloaded or sent.
 */
export async function readReadiness(services: {
  /** Settles once the providers that plugins bring are known. */
  readonly connected: Promise<unknown>;
  readonly providers: Pick<ReturnType<typeof createProvidersService>, "list">;
  readonly environments: Pick<Environments, "locatePixi">;
  readonly pixi: Pick<PixiTool, "release">;
  readonly toolchain: ReturnType<typeof createToolchainReport>;
  readonly ltex: Pick<LtexTool, "status">;
  readonly pandoc: Pick<PandocTool, "status">;
  readonly embedding: Pick<EmbeddingSupport, "model" | "installed">;
}): Promise<StartupReadiness> {
  let timer: NodeJS.Timeout | undefined;
  const pluginsKnown = Promise.race([
    services.connected,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, PLUGINS_MS);
    }),
  ]).finally(() => clearTimeout(timer));
  const [pixi, latex, ltex, word, sandbox] = await Promise.all([
    services.environments.locatePixi(),
    services.toolchain({ refresh: true }),
    services.ltex.status(),
    services.pandoc.status(),
    new RuntimeSandbox().problem().catch(() => "missing" as const),
    pluginsKnown,
  ]);
  const { route, managed } = latex;
  const version =
    managed?.inUse === true
      ? managed.version
      : [...latex.engines, ...latex.drivers].find((tool) => tool.name === route?.tool)?.version;
  const given = <K extends string, V>(key: K, value: V | undefined) =>
    (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };
  return {
    provider: {
      connected: services.providers
        .list()
        .providers.filter((provider) => provider.status === "Connected")
        .map((provider) => ({ name: provider.name, how: HOW[provider.authMethod] })),
    },
    sandbox: { available: sandbox === undefined, ...given("problem", sandbox) },
    pixi: {
      found: pixi.found,
      ...given("version", pixi.version),
      ...(pixi.managed === true ? { managed: true } : {}),
      ...services.pixi.release(),
    },
    tex: {
      found: route !== undefined,
      ...given("tool", route?.tool),
      ...given("version", version),
      ...(managed?.inUse === true ? { managed: true } : {}),
      ...given(
        "distribution",
        latex.distribution === undefined
          ? undefined
          : [latex.distribution.name, latex.distribution.year].filter(Boolean).join(" "),
      ),
      ...given("release", managed?.release),
    },
    grammar: {
      installed: ltex.installed,
      ...given("version", ltex.version),
      ...given("release", ltex.release),
    },
    /** What writes Word documents. */
    word,
    model: {
      name: services.embedding.model,
      installed: services.embedding.installed(),
      ...EMBEDDING_MODEL_SOURCE,
    },
  };
}
