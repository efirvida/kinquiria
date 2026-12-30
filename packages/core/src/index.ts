/**
 * `@kinquiria/core` — the contracts.
 *
 * This package holds types, schemas and validation only. It deliberately has no
 * runtime dependencies and no volatile logic: it is the one package every other
 * package depends on, so if it changed often, everything would change often.
 */

export * from "./capabilities.js";
export * from "./checks.js";
export * from "./entities.js";
export * from "./events.js";
export * from "./kept-files.js";
export * from "./layout.js";
export * from "./locator.js";
export * from "./message-format.js";
export * from "./model-answer.js";
export * from "./project-state.js";
export * from "./proposal.js";
export * from "./reference.js";
export * from "./review.js";
export * from "./review-reports.js";
export * from "./said.js";
export * from "./subagent.js";
