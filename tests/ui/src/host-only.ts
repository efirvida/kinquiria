/** Methods only the desktop host answers; over HTTP the web build asks once and carries on without them. */
export const HOST_ONLY: ReadonlySet<string> = new Set([
  "project.session",
  "project.open",
  "project.create",
  "project.clearRecent",
  "project.cancel",
  "startup.readiness",
]);

/** What the frame around every view asks for its "For you" list (shell/useForYou.ts): not the view's own requests. */
export const OF_THE_FRAME: ReadonlySet<string> = new Set(["agent.status", "manuscript.proposals", "imports.list", "environments.status"]);
