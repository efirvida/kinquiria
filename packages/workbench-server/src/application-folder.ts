/**
 * The application's hidden folder is not a folder of files (ADR-0067 d.7). Every generic file method asks here
 * with the project-relative path it already resolved through the harness's `workspacePath` (so `..`, `.` and
 * symlinks are dealt with before the question), and every one of them refuses the same way: one code, one text.
 * What the application keeps there has its own methods (notes, the library, the ledger, the descriptor).
 */
import { isInsideApplicationFolder } from "@kinquiria/core";
import { refusal } from "./errors.js";

export const APPLICATION_FOLDER_CODE = "application_folder";
export const APPLICATION_FOLDER_MESSAGE =
  "This folder belongs to the application and is not edited as a file";

export function refuseApplicationFolder(relativePath: string): void {
  if (isInsideApplicationFolder(relativePath))
    // The sentence is written again here, as a literal, so that it is listed with the others; a test holds the two equal.
    throw refusal(
      APPLICATION_FOLDER_CODE,
      "This folder belongs to the application and is not edited as a file",
    );
}
