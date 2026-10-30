import { array, nonEmpty, nullable, object, str } from "../schema.js";

import { preparationSnapshot } from "./project-preparation.js";

const project = object({ path: nonEmpty(), name: str() });
export const projectSession = object(
  {
    active: nullable(project),
    recent: array(project),
    last: nullable(project),
    /** Restoration/history failures are visible even when no project could be opened. */
    error: nullable(str()),
  },
  { prepared: preparationSnapshot },
);

/** Desktop host methods. HTTP remains bound to its explicitly started project. */
export const PROJECT_METHODS = {
  "project.session": { params: object({}), result: projectSession },
  "project.open": { params: object({ path: nonEmpty() }), result: projectSession },
  "project.create": {
    params: object({ parent: nonEmpty(), name: nonEmpty() }),
    result: projectSession,
  },
  "project.clearRecent": { params: object({}), result: projectSession },
  "project.cancel": { params: object({}), result: projectSession },
} as const;
