/** Methods only the desktop host answers; over HTTP the web build asks once and carries on without them. */
export const HOST_ONLY: ReadonlySet<string> = new Set([
  // What the person has in front, told to the agent: the frame says it for every view (shell/looking.ts).
  "agent.looking",
  "project.session",
  "project.open",
  "project.create",
  "project.openReview",
  "project.openExample",
  "project.clearRecent",
  "project.cancel",
  "startup.readiness",
]);

/** What the frame around every view asks: its "For you" list (shell/useForYou.ts) and the conversation beside the page. Not the view's own requests. */
export const OF_THE_FRAME: ReadonlySet<string> = new Set(["work.ended", "app.versions.newest", "environments.suggestions", "agent.status", "manuscript.proposals", "imports.list", "environments.status", "reviews.list", "agent.sessions", "providers.list", "library.retractions.list", "discover.saved.list", "ledger.waiting", "problems.list", "systematic.list", "vocabulary.proposals.list", "keywords.infer.list", "taxonomy.themes.list", "notes.tags.list", "library.people.list"]);
