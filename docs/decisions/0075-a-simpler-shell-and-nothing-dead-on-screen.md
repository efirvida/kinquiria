# ADR-0075 — A simpler shell, and nothing on screen that does nothing

**Date:** 2026-12-23
**Status:** Accepted (owner, 2026-12-23: the rules of the interface review, and icons without names in the side bar unless the person asks for them)
**Implementation:** the shell (side bar, status bar, *For you*, search with Ctrl+K) is in the application on `work/ux-simplify` since 2026-12-23, with `shell-foryou.spec.ts`. The pages follow one by one: `odd/tasks/ux-app.md`.
**Supersedes:** "drawn in the unavailable state" for what is not built, in [ADR-0033](0033-map-and-notebook-agent-proposals-claims-and-backlinks-not-built.md), [ADR-0034](0034-manuscript-review-comments-claims-and-pdf-preview-not-built.md), [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md) and [ADR-0066](0066-first-version-scope.md) section 2; the Agent, Review and Claim tabs of every dock
**Related:** [the review](../design/ux-review-2026-12-23.md), which gives each decided feature its place; [ADR-0013](0013-desktop-workbench.md); [ADR-0073](0073-analysis-scripts-beside-notebooks.md)

## Context

The records decide 418 features that reach the screen and a third are built. The owner does not want a person to be overwhelmed.

## Decision

1. **What is not built is not drawn in the application.** The mockup draws the finished page. The parity list names each element that is missing and the unit that will build it.
2. **What is built and cannot work now is still drawn, with the reason:** no network, no model, no environment, read-only.
3. **Six places and Settings:** Agent, Files, Library, Notes, Analysis, Claims. Environments opens from Analysis and from Settings.
4. **The side bar shows icons only.** The name is the tooltip and the accessible name. *Settings > Appearance > Side bar* can show the names too.
5. **The dock has *Agent*, *Details* and *Review*,** and at most one tool tab of the view. *Review* appears when there is something to review.
6. **The status bar shows what runs and what is wrong.** An idle kernel, the environment, the encoding and a working sandbox are not shown there.
7. The other rules and limits are those of the review.

## Consequences

- *Positive:* fewer controls on every page, and no control that does nothing.
- *Negative:* an absent function no longer announces itself. The parity list has to be kept, or a feature could be forgotten.
- Every mockup, accessibility baseline and parity entry changes.

## Amendment 2026-12-24: the agent without a model

The owner asked for it: AI is optional, so a person who never set up a model must not meet controls that need one. It replaces "no model" in decision 2 with these cases. The mockup of any page draws the first and the third with `?model=none` and `?model=down` in its address (`docs/design/mockups/no-model.js`).

1. **No model was ever set up.** A control that needs the agent, inside a page that works by hand too, is not drawn: buttons, rows of menus, offers and the words that announce them. No empty group, separator or heading is left behind.
2. **Where the agent is what the place is for,** one line says "The agent needs a model." and one button opens *Settings › Models*: the Agent page, the *Agent* tab of every dock, a review by the panel, the question of Discover, the empty review queue. What can be done by hand is said there and stays in front.
3. **A model was set up and cannot be used now** (no network, a key that is refused, a plugin that loads): decision 2 holds. The control is drawn, unavailable, with its reason.
4. **A provider is connected and no model was chosen.** The controls are drawn and answer. What they say, that a model has to be chosen, comes with the link to *Settings › Models*.
5. **Until it is known, nothing is drawn and nothing is said.** When a model is set up in Settings the controls appear without a restart.
6. One usable model is enough to draw every control. A model that only searches by meaning is not one of these: it does not answer.

`agent.status` says which case it is (`setUp`, `cause`). One hook and one line serve the whole application: `ui/AgentModel.tsx`.
