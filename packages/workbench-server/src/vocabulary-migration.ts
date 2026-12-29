/** Moving the project's own vocabulary into its libraries, on request (ADR-0038 decision 6). */
import { personActorId } from "@kinquiria/core/person";
import {
  cleanupProjectVocabulary,
  planVocabularyMigration,
  runVocabularyMigration,
  VocabularyMigrationIncomplete,
  type VocabularyMigrationLibrary,
} from "@kinquiria/harness";
import { domain, domainAsync, MethodError } from "./errors.js";
import { type KeywordRows, keywordFormsOf } from "./library-keywords.js";
import type { LibraryScopes } from "./library-scope.js";

export function createVocabularyMigrationService(options: {
  workspace: string;
  scopes: LibraryScopes;
  rows: KeywordRows;
  now: () => Date;
  changed: () => void;
}) {
  const libraries = (): VocabularyMigrationLibrary[] =>
    options.scopes.all().map((scope) => ({
      id: scope.id,
      root: scope.root,
      readOnly: scope.readOnly,
      forms: keywordFormsOf(options.rows, scope),
    }));
  return {
    plan: () => domain(() => planVocabularyMigration(options.workspace, libraries())),
    run: () =>
      domainAsync(async () => {
        const report = await runVocabularyMigration(options.workspace, libraries(), {
          approvedBy: personActorId(),
          ts: options.now().toISOString(),
        });
        if (report.libraries.length > 0) options.changed();
        return report;
      }),
    cleanup: (params: { acknowledgeLeftovers?: boolean }) =>
      domainAsync(async () => {
        try {
          return await cleanupProjectVocabulary(options.workspace, libraries(), {
            ts: options.now().toISOString(),
            ...(params.acknowledgeLeftovers === undefined
              ? {}
              : { acknowledgeLeftovers: params.acknowledgeLeftovers }),
          });
        } catch (error) {
          if (error instanceof VocabularyMigrationIncomplete)
            throw new MethodError("migration_incomplete", error.message);
          throw error;
        }
      }),
  };
}
