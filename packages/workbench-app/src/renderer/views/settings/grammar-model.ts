import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { ConfirmFacts, ToolTask } from "./latex-model";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import * as model from "./latex-model.ts";

/** What `manuscript.ltex.status` reports: what is installed, measured, and what a download would fetch. */
export type LtexStatus = Methods["manuscript.ltex.status"]["result"];

/** Grammar and spelling (settings-latex.html, `g=`): `none` is g=none, `installed` is g=installed. */
export type GrammarPage =
  | {
      readonly state: "none";
      /**
       * The sizes of g=none's line (the draft's "Download about 190 MB · on disk about 280 MB", replaced by the release's own).
       * `onDisk` is known only where the pinned asset was unpacked and measured. Absent when the release has no build for this computer.
       */
      readonly offer?: { readonly download: string; readonly onDisk: string | undefined };
    }
  | {
      readonly state: "installed";
      readonly title: string;
      readonly version: string;
      readonly keptIn: string;
      /** What the tree takes on the disk, as the server measured it. */
      readonly size: string;
      /** The languages this installation can check (the select's options), as `manuscript.ltex.status` listed them. */
      readonly languages: readonly { readonly code: string; readonly name: string }[];
      /** The "Languages" fact: each language once, its variants folded ("English" for US and UK); absent when none was listed. */
      readonly languageList: string | undefined;
    };

/** "English (US)" and "English (UK)" are one "English" in the list of what LTeX+ checks, as settings-latex.html draws it. */
export function languageFamilies(languages: readonly { readonly name: string }[]): string {
  return [...new Set(languages.map(({ name }) => name.replace(/\s*\(.*\)$/, "")))].join(", ");
}

export function grammarPageOf(status: LtexStatus): GrammarPage {
  if (status.installed) {
    const languages = status.languages ?? [];
    return {
      state: "installed",
      title: status.version === undefined ? "LTeX+" : `LTeX+ ${status.version}`,
      version: status.version ?? "Not stated",
      keptIn: status.keptIn,
      size: status.diskBytes === undefined ? "Not measured" : model.megabytes(status.diskBytes),
      languages,
      languageList: languages.length === 0 ? undefined : languageFamilies(languages),
    };
  }
  return status.release === undefined
    ? { state: "none" }
    : {
        state: "none",
        offer: {
          download: model.megabytes(status.release.bytes),
          onDisk:
            status.release.programBytes === undefined
              ? undefined
              : model.megabytes(status.release.programBytes),
        },
      };
}

/** The confirmation before LTeX+ is fetched (g=confirm). */
export const grammarConfirmOf = (status: LtexStatus): ConfirmFacts | undefined =>
  status.release === undefined ? undefined : model.confirmFacts(status.release, status.keptIn);

/** The download in progress (g=fetching): what waits is the checking of manuscripts. */
export const grammarFetchingOf = (task: ToolTask) =>
  model.fetchingOf(task, "so manuscripts are not checked until then");
