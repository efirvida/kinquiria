import { dirname } from "node:path";
import { RuntimeSandbox } from "@kinquiria/compute";
import { EMBEDDING_MODEL_HOST, type EmbeddingSupport } from "./embedding-tasks.js";
import type { Engram } from "./engram-tool.js";
import type { Environments } from "./environments.js";
import type { createToolchainReport } from "./latex-environment.js";
import type { LeanTool } from "./lean-tool.js";
import type { LtexTool } from "./ltex-tool.js";
import type { Methods } from "./methods.js";
import type { PandocTool } from "./pandoc-tool.js";
import type { PixiTool } from "./pixi-tool.js";
import type { createProvidersService } from "./providers.js";
import {
  installBiber,
  installBubblewrap,
  installLatex,
  type SystemName,
  thisSystem,
} from "./system-install.js";

export type StartupReadiness = Methods["startup.readiness"]["result"];

const nameOf = (one: { name: string; year?: number } | undefined): string | undefined =>
  one === undefined ? undefined : [one.name, one.year].filter(Boolean).join(" ");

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
  readonly lean: Pick<LeanTool, "status">;
  readonly engram: Pick<Engram, "status">;
  readonly embedding: Pick<EmbeddingSupport, "model" | "models" | "installed">;
  /** Default: this one. */
  readonly system?: SystemName;
}): Promise<StartupReadiness> {
  const system = services.system ?? thisSystem();
  let timer: NodeJS.Timeout | undefined;
  const pluginsKnown = Promise.race([
    services.connected,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, PLUGINS_MS);
    }),
  ]).finally(() => clearTimeout(timer));
  const [pixi, latex, ltex, word, lean, memory, sandbox] = await Promise.all([
    services.environments.locatePixi(),
    services.toolchain({ refresh: true }),
    services.ltex.status(),
    services.pandoc.status(),
    services.lean.status(),
    services.engram.status(),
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
  // A Tectonic of the person's own runs the whole build and brings BibTeX.
  const ownTool = [...latex.engines, ...latex.drivers][0];
  const alone = ownTool?.name === "tectonic";
  const own =
    ownTool === undefined
      ? undefined
      : {
          at: dirname(ownTool.path),
          lacks: (["bibtex", "biber"] as const).filter(
            (name) =>
              !(alone && name === "bibtex") &&
              !latex.bibliography.some((tool) => tool.name === name),
          ),
          ...given(
            "name",
            nameOf(latex.own ?? (managed?.inUse === true ? undefined : latex.distribution)),
          ),
        };
  return {
    system: {
      name: system.name,
      ...given("latex", installLatex(system)),
      ...given("biber", installBiber(system, ownTool === undefined || alone ? undefined : ownTool)),
      ...given("isolation", installBubblewrap(system)),
      ...given(
        "linux",
        system.family === "macos" || system.family === "windows" ? undefined : (true as const),
      ),
    },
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
      ...given("distribution", nameOf(latex.distribution)),
      ...given("kept", managed?.installed === true ? given("version", managed.version) : undefined),
      ...given("own", own),
      ...given("release", managed?.release),
    },
    grammar: {
      installed: ltex.installed,
      ...given("version", ltex.version),
      ...given("release", ltex.release),
    },
    /** What writes Word documents. */
    word,
    /** What checks derivations. */
    lean: {
      installed: lean.installed,
      ...given("version", lean.version),
      ...given("release", lean.release),
    },
    /** What keeps the memory of the agent. */
    memory,
    model: {
      name: services.embedding.model,
      installed: services.embedding.installed(),
      host: EMBEDDING_MODEL_HOST,
      choices: services.embedding.models.map(({ id, bytes, licence, found, pace }) => ({
        id,
        bytes,
        licence,
        found,
        pace,
      })),
    },
  };
}
