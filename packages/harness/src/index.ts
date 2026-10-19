/** Bounded PDF-to-draft service; the Pi manifest loads extensions/evidence.js. */

export type { ExtractionInput, ExtractionModel, ExtractionRequest } from "./evidence.js";
export { EXTRACTION_LIMITS, extractPdfClaims } from "./evidence.js";
export type { PdfLimits, PdfPage, PdfRequest, PdfText } from "./pdf.js";
export { checkPdfLocator, PDF_LIMITS, readPdf } from "./pdf.js";

/** Reserved postures and orchestrator integration are not implemented by this service. */
export const HARNESS_STATUS = "integration-point-reserved" as const;
