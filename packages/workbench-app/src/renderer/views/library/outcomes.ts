import type { FOLDER_IMPORT_STATUSES } from "@gentle-science/workbench-server/protocol";
import type { IconName } from "../../ui/Icon";
import type { Tone } from "../../ui/StatusLabel";

export type Outcome = (typeof FOLDER_IMPORT_STATUSES)[number];

/** The words of ADR-0013 decision 19, each with an icon, so colour is never the only channel. */
export const OUTCOMES: Record<Outcome, { words: string; icon: IconName; tone: Tone }> = {
  identified: { words: "Identified", icon: "check-circle", tone: "on" },
  identified_from_header: { words: "From PDF header", icon: "file-text", tone: "on" },
  ambiguous: { words: "Needs a decision", icon: "alert", tone: "warn" },
  unidentified: { words: "Kept as file only", icon: "file", tone: "off" },
  failed: { words: "Failed", icon: "x-circle", tone: "error" },
  skipped_known: { words: "Already in the library", icon: "minus-circle", tone: "off" },
};

export const ORDER: readonly Outcome[] = [
  "identified",
  "identified_from_header",
  "ambiguous",
  "unidentified",
  "failed",
  "skipped_known",
];
