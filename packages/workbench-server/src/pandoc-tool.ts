/**
 * The Pandoc the application fetches when a person asks for a Word document (ADR-0089). It is the WebAssembly build of the
 * release: the same file on every computer, run in a process of its own that sees one folder and no network
 * (`pandoc-worker.ts`). A Pandoc of the person's is not looked for: another version would make another document.
 *
 * Pandoc is GPL-2.0-or-later. It is a program apart, that the person downloads from its authors with its licence beside it.
 */

import {
  overrideFrom,
  type ReleaseAsset,
  type ReleaseFacts,
  releaseFacts,
  type ToolTask,
} from "./managed-tool.js";
import { createManagedTree } from "./managed-tree.js";

export const PANDOC_VERSION = "3.15";
/** `pandoc-3.15-wasm.zip`, published 2026-12-17, downloaded and measured on 2026-12-26. */
const RELEASE: ReleaseAsset = {
  name: `pandoc-${PANDOC_VERSION}-wasm.zip`,
  url: `https://github.com/jgm/pandoc/releases/download/${PANDOC_VERSION}/pandoc-${PANDOC_VERSION}-wasm.zip`,
  bytes: 18829232,
  sha256: "0a8b2878dd7eb446387f52fc3b2fc5a51c2ce507c745a49900e597c13958b27c",
  archive: "zip",
  programBytes: 64294967,
};
/** The variable by which a test points the server at a local release. It is read from the server's own environment only. */
export const RELEASE_OVERRIDE_ENV = "KINQUIRIA_TEST_PANDOC_RELEASE";

export interface PandocStatus {
  readonly installed: boolean;
  readonly version?: string;
  readonly release?: ReleaseFacts;
}

export function createPandocTool(options: {
  /** `<app data>/tools/pandoc`. */
  readonly home: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly idPrefix?: string;
  readonly emit?: (task: ToolTask) => void;
}) {
  const asset = overrideFrom(options.env ?? {}, RELEASE_OVERRIDE_ENV, "pandoc-release") ?? RELEASE;
  const { present, ...tree } = createManagedTree({
    tool: "pandoc",
    label: "Pandoc",
    idPrefix: options.idPrefix ?? "PD",
    home: options.home,
    platform: process.platform,
    arch: process.arch,
    asset,
    folder: `pandoc-${PANDOC_VERSION}-wasm`,
    folders: /^pandoc-(\d[\w.]*)-wasm$/,
    program: ["pandoc.wasm"],
    programName: "its program",
    ...(options.emit === undefined ? {} : { emit: options.emit }),
  });
  return {
    ...tree,
    /** The program, when it is in place. */
    program: async () => (await present())?.program,
    async status(): Promise<PandocStatus> {
      const found = await present();
      return {
        installed: found !== undefined,
        ...(found === undefined ? {} : { version: found.version }),
        ...releaseFacts(PANDOC_VERSION, asset),
      };
    },
  };
}
export type PandocTool = ReturnType<typeof createPandocTool>;
