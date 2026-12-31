import { dashed } from "@kinquiria/core/dashed";

/** A project's name as an environment's. */
export const suggestedName = (project: string | undefined): string =>
  dashed(project ?? "", "default", 40);
