/** Methods only the desktop host answers; over HTTP the web build asks once and carries on without them. */
export const HOST_ONLY: ReadonlySet<string> = new Set([
  "project.session",
  "project.open",
  "project.create",
  "project.clearRecent",
  "project.cancel",
  "startup.readiness",
]);
