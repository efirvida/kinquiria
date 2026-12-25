/** Looks for a passage in the text of its stored PDF, with no model (ADR-0006). */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { CheckRecord, Locator } from "@kinquiria/core";
import type { CheckableLink } from "@kinquiria/ledger";
import { checkPdfLocator, LOCATOR_PROCEDURES } from "./pdf.js";
import { readPdfPages } from "./pdfjs-page-text.js";

/** `undefined` when the PDF is not there. */
export async function checkPassage(
  file: string,
  { link, subject, inputs }: CheckableLink,
): Promise<CheckRecord | undefined> {
  if (!existsSync(file)) return undefined;
  const text = await readPdfPages(await readFile(file));
  const { outcome, reason, limitations } = checkPdfLocator(link.locator as Locator, {
    ...text,
    selected: [],
    reader: "pdfjs",
  });
  return {
    id: `K-${randomUUID()}`,
    dimension: "locator-validity",
    subject,
    inputs,
    procedure: LOCATOR_PROCEDURES.pdfjs,
    performedBy: { id: "harness.pdf", exposure: "mechanical" },
    outcome,
    reason,
    limitations,
  };
}
