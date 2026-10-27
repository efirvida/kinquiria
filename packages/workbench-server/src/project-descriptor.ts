/**
 * Keeps the project's `project.yaml` true (ADR-0025 decision 5). It is written when the project is
 * opened and refreshed whenever a library is created, registered, renamed or unregistered. A file
 * the person broke is left alone: the agent's tool reports the error, so nothing is overwritten.
 */
import { syncProject } from "@gentle-science/harness";

export interface DescriptorKeeper {
  /** Bring the file up to date. Returns the error text when it could not, never throws. */
  readonly sync: () => string | undefined;
}

export function createDescriptorKeeper(options: {
  readonly projectDir: string;
  readonly registry: string;
}): DescriptorKeeper {
  return {
    sync() {
      try {
        syncProject({ workspace: options.projectDir, registry: options.registry });
        return undefined;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    },
  };
}
