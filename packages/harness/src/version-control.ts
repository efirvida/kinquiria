import { join } from "node:path";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { writeWhole } from "@kinquiria/core/write-file";

/**
 * What a version control does not take of the application's folder (ADR-0113, decision 7). A folder that already has its own
 * rules keeps them. The PDFs are large and belong to their publishers; a conversation is private; a permission to run code is
 * given on one computer and must not arrive with a copy; the rest is made again.
 */
export function leaveOutOfVersionControl(root: string): void {
  const folder = `${layoutRelative("applicationFolder")}/`;
  const path = (entry: Parameters<typeof layoutRelative>[0], ...segments: string[]) =>
    `/${layoutRelative(entry, ...segments).slice(folder.length)}`;
  const lines = [
    "# Written once by the application. Change it as you like.",
    "",
    "# The PDFs of the library and those that wait: large, and with the rights of their publishers.",
    path("defaultLibrary", "library", "blobs/"),
    path("imports", "library", "blobs/"),
    "",
    "# Private, or only of this computer.",
    path("sessions"),
    path("notebookPermissions"),
    path("endedWork"),
    "",
    "# Made again when it is needed.",
    path("retrieval"),
    path("build"),
    `${path("projectIndex")}*`,
  ];
  writeWhole(join(layoutPath(root, "applicationFolder"), ".gitignore"), `${lines.join("\n")}\n`);
}
