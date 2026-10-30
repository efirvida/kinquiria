/** Moving library vocabulary into the project, on request (ADR-0030 decision 10). */
import { userInfo } from "node:os";
import { migrateLibraryVocabulary, planLibraryMigration } from "@kinquiria/harness";
import { domain, domainAsync } from "./errors.js";

export function createVocabularyMigrationService(options: {
  workspace: string;
  now: () => Date;
  /** The libraries on the project path that can be read. */
  libraries: () => readonly { id: string; root: string }[];
  changed: () => void;
  person?: string;
}) {
  const approvedBy = options.person ?? `human:${userInfo().username}`;
  const roots = () => options.libraries().map((library) => library.root);
  return {
    plan: () => domain(() => planLibraryMigration(options.workspace, roots())),
    run: () =>
      domainAsync(async () => {
        const report = await migrateLibraryVocabulary(
          options.workspace,
          roots(),
          approvedBy,
          options.now().toISOString(),
        );
        if (report.conceptsMigrated > 0 || report.taxonomyImported > 0) options.changed();
        return report;
      }),
  };
}
