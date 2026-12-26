# ADR-0037 — Launch shows the Welcome screen and never reopens the last project

**Date:** 2026-10-30
**Status:** Accepted (the maintainer's decision, 2026-10-30)
**Implementation:** built in `packages/workbench-app/src/renderer/views/startup/controller.ts`: `start()` no longer opens `session.last`; launch sets the view to `closed` (Welcome), or to `selector` only when the host reports a history error. The recent projects come from the host's history, last used first. An explicit project (command line) opens through `project.preparing`, which shows the loading view. Tests: `packages/workbench-app/test/startup.test.ts` ("launch never reopens the last project", "a history failure at launch still opens the selector", "a project main opens on its own shows its progress"). The Electron launch assertions are in `tests/ui/src/electron-startup.spec.ts`; that spec does not pass yet (its Welcome steps look for "Open project…", which the app labels "Open folder…").
**Supersedes:** the earlier startup behaviour (restore the last project, then leave the compact selector open over it), which was a decision of the architecture work and of `startup.html`
**Extended by:** [ADR-0090](0090-the-first-start-sets-up-this-computer-step-by-step.md) (the first start opens an assistant over Welcome)
**Related:** [ADR-0013](0013-desktop-workbench.md) (desktop workbench), [ADR-0025](0025-project-descriptor.md) (project descriptor)

## Context

When the app started it opened the last project on its own, showed the progress of its preparation and then the workspace, with the project selector over it. The maintainer does not want that: starting the application should show its starting screen, not a project being loaded.

## Decision

1. **Launch shows the Welcome screen** (`welcome.html`) with no dialog and no project open.
2. **Nothing is opened on its own.** The recent projects are listed on Welcome, ordered by use, the last one used first. Opening one is the person's click. `project.session` still reports `last` and `recent`; the app simply does not act on `last` at launch.
3. **An explicit project still opens.** A project named on the command line (`restore(path)`) opens as before, with its progress shown.
4. **A history failure is still visible.** If the host cannot read the project history, the selector opens at launch so that its error is shown.
5. **Switching projects is unchanged:** the dialog of a running workspace ("Continue current project", "Choose another") keeps its meaning.

## Consequences

- Positive: the first thing seen is the same on every launch, and no project loads (or fails to load) before the person chose it.
- Negative: one more click to continue where the person left off; the recent list is the shortcut.
- `startup.html` draws the state "Your last project is open"; that state remains for a workspace that is already open and is not touched by this decision.
