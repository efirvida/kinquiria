import { useCallback, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import type { IconName } from "../../ui/Icon";
import type { StatusItem } from "../types";

/** What a build of the open file has come to. `built`, `failed` and `unavailable` are the server's three answers (`manuscript.build`). */
export type Build =
  | { state: "idle" }
  | { state: "building" }
  | { state: "unavailable"; reason: string }
  | {
      state: "built";
      /** The PDF, project-relative, beside the .tex. */
      pdf: string;
      tool: "latexmk" | "tectonic";
      durationMs: number;
      log: string;
      logTruncated: boolean;
    }
  | {
      state: "failed";
      /** Why, in words: the server's reason, or what a refused request said. */
      message: string;
      /** The error lines of the log, and the log itself; empty when the request never ran a tool. */
      errors: readonly string[];
      log?: string;
      logTruncated?: boolean;
    };

type Answer = {
  [M in "manuscript.build"]: import("@kinquiria/workbench-server/protocol").Methods[M]["result"];
}["manuscript.build"];

/** The state a server answer is. */
export function fromResult(result: Answer): Build {
  switch (result.status) {
    case "toolchain_unavailable":
      return { state: "unavailable", reason: result.reason };
    case "built":
      return {
        state: "built",
        pdf: result.pdf,
        tool: result.tool,
        durationMs: result.durationMs,
        log: result.log,
        logTruncated: result.logTruncated,
      };
    case "failed":
      return {
        state: "failed",
        message: result.reason,
        errors: result.errors,
        log: result.log,
        logTruncated: result.logTruncated,
      };
  }
}

type Host = {
  request(method: "manuscript.build", params: { path: string }): Promise<Answer>;
};

/** Asks the server to build the open file with the latexmk or Tectonic it finds on the PATH, and keeps what came of it. */
export function useBuild(host: Host, path: string): { build: Build; run(): void } {
  const [build, setBuild] = useState<Build>({ state: "idle" });
  const run = useCallback(() => {
    setBuild({ state: "building" });
    host.request("manuscript.build", { path }).then(
      (result) => setBuild(fromResult(result)),
      (error: unknown) => setBuild({ state: "failed", message: messageOf(error), errors: [] }),
    );
  }, [host, path]);
  return { build, run };
}

/** Seconds with one decimal, as the mockup writes them ("2.1"). */
const seconds = (ms: number): string => (ms / 1000).toFixed(1);
const nameOf = (path: string): string => path.split("/").at(-1) ?? path;
const pdfOf = (file: string): string => file.replace(/\.tex$/i, ".pdf");

const NO_TOOLCHAIN = "TeX toolchain not available in this build";

export interface PanelView {
  readonly chip: { readonly className: string; readonly text: string; readonly icon?: IconName };
  readonly line: {
    readonly icon?: IconName;
    /** The icon is the mockup's green check. */
    readonly ok?: true;
    readonly text: string;
    /** The part the mockup sets in tabular figures. */
    readonly figure?: string;
  };
  /** The PDF's name, and how many pages it has once the PDF is open. */
  readonly file: string;
  readonly pages?: string;
}

/** What the Build dock panel (files-manuscript.html #build) says for a build. `pages` is the open PDF's page count. */
export function panelOf(build: Build, file: string, pages: number | undefined): PanelView {
  switch (build.state) {
    case "idle":
      return {
        chip: { className: "chip chip-notrun", text: "Not run" },
        line: { text: "No build yet" },
        file: pdfOf(file),
      };
    case "building":
      return {
        chip: { className: "chip chip-selected", text: "Building" },
        line: { text: "Building…" },
        file: pdfOf(file),
      };
    case "unavailable":
      return {
        chip: { className: "chip chip-inconclusive", text: "Unavailable" },
        line: { icon: "alert", text: NO_TOOLCHAIN },
        file: pdfOf(file),
      };
    case "failed":
      return {
        chip: { className: "chip chip-refuted", text: "Failed" },
        line: { icon: "alert", text: build.message },
        file: pdfOf(file),
      };
    case "built":
      return {
        chip: { className: "chip chip-supported", text: "Succeeded", icon: "check-circle" },
        line: {
          icon: "check-circle",
          ok: true,
          text: `Last build: ${build.tool}, `,
          figure: `${seconds(build.durationMs)}\u00a0s`,
        },
        file: nameOf(build.pdf),
        ...(pages === undefined ? {} : { pages: `${pages} ${pages === 1 ? "page" : "pages"}` }),
      };
  }
}

/** The build's item in the status bar (files-manuscript.html: "build ✓ 2.1 s", titled "Last build: latexmk, 2.1 s"). */
export function statusOf(build: Build): StatusItem & { iconClass?: string } {
  switch (build.state) {
    case "idle":
      return { icon: "hammer", text: "no build yet", title: "No build has run in this session" };
    case "building":
      return { icon: "hammer", text: "building…", title: "Building the PDF" };
    case "built": {
      // The mockup keeps the unit with the number in the item and writes a plain space in its title.
      const time = seconds(build.durationMs);
      return {
        icon: "check-circle",
        iconClass: "is-on",
        text: `build ✓ ${time}\u00a0s`,
        title: `Last build: ${build.tool}, ${time} s`,
      };
    }
    case "failed":
      return { icon: "alert", text: "build failed", title: build.message };
    case "unavailable":
      return { icon: "alert", text: "build unavailable", title: build.reason };
  }
}

export type PaneView =
  | { kind: "pdf"; target: { path: string }; name: string }
  | { kind: "empty"; text: string }
  | { kind: "unavailable"; title: string; reason: string }
  | { kind: "failed"; message: string };

/** What the PDF pane shows for a build: the built PDF (opened by its project path, as the Reader opens a file of the project), or why not. */
export function paneOf(build: Build, file: string): PaneView {
  switch (build.state) {
    case "idle":
      return { kind: "empty", text: `No PDF yet. Build asks the server to compile ${file}.` };
    case "building":
      return { kind: "empty", text: "Building…" };
    case "unavailable":
      return { kind: "unavailable", title: NO_TOOLCHAIN, reason: build.reason };
    case "failed":
      return { kind: "failed", message: build.message };
    case "built":
      return { kind: "pdf", target: { path: build.pdf }, name: nameOf(build.pdf) };
  }
}
