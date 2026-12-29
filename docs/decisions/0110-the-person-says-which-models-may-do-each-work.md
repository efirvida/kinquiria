# ADR-0110 — The person says which models may do each work, and the agent chooses among them

**Date:** 2026-12-29
**Status:** Accepted. The maintainer asked for it on 2026-12-29: to code with one model and think with another could not be set, the plugins did not install well, and the whole page had to be made again.
**Implementation:** built 2026-12-29.
**Amends:** [ADR-0078](0078-seven-roles-and-one-setting-for-each.md) decision 5; [ADR-0100](0100-the-difficulty-of-a-task-says-what-is-spent-on-it.md) decisions 1, 3 and 4

## Context

There was one model for each kind of work, inside "Advanced", and two more for what is light and what is hard. A person with two subscriptions could not say "these two for the code, and you see which". The same thing was set in two places, and nobody could tell which of them won.

A plugin that adds a provider asked for the program npm, which most people do not have. When it failed, the page said "The plugin could not be installed" and nothing else. The search showed any package for Pi, and most of them add no model.

## Decision

1. **Each kind of work has the list of models it may use,** from any connected provider. *Any work* is the list for the kinds that have none. With no list there either, it is the model of the agent.
2. **The agent chooses among those of the list, and never outside it.** It says how hard the task is, as before; with several models, the light task takes the cheapest, the hard one the dearest and the usual one the middle. It may also name one of the list when it has a reason.
3. **The list price stands for ability.** It is the only measure that all providers give. A subscription gives its models at zero: then it is the price of the same model where it is paid for. It is imperfect: a cheap model can be the best one for code. That is why the list is short and belongs to the person. A model with no known price is placed as the cheapest.
4. **Reviewing and judging are apart.** Each model marked for reviewing reviews by itself, up to five; one model judges. They never use *Any work*: who checks is chosen on purpose.
5. **What was set before is kept.** The one model of a kind is now a list of one. The models for light and hard tasks go, with that of the agent, to *Any work*, and those two settings are gone.
6. **A model that cannot be used is skipped while another of the list can.** If none can, the task does not start and says why. For reviewing, one that is missing stops it: the person asked for that number of opinions.
7. **It is in sight.** The page is, in this order: what gives models, the agent, the work it hands over, what was used. Plugins are no place apart: what they add is in the list of providers, with the name of the plugin.
8. **npm comes with the application** and runs on its own Node, in a process of its own. Install scripts never run, as before.
9. **A failure says its reason:** no package with this name, the registry does not answer, no space on the disk, what the plugin lacks. No path of the computer is in it.
10. **The search shows what adds models.** The package is read in memory, and nothing of it is written or run. How many were left out is said. One that could not be read is shown.

## Addition of 2026-12-29, after trying it with real models

With Haiku 5.5 and Sonnet 5.6 as the agent, two models allowed and a third one asked for by name: the third was refused and the person was told. Three things failed and are corrected.

- With a subscription every price was zero, so the difficulty chose nothing.
- A helper that passed its limit while it wrote its report lost it. A finished report is kept now. One that has said nothing is asked for it once, with no more calls.
- The agent could not say which model did a task. The result carries it now, except in a panel of reviewers, whose judge must not know.

## Alternatives considered

- **One model for each kind of work, in sight.** It would do for code and thinking, and would lose what ADR-0100 won: a light task of the same kind would go to the dear model.
- **To let the agent choose among all the models.** It would send the text of the person to services they did not choose for that.
- **A table of how good each model is.** It is old in a month, and it would be our opinion.
- **To ask the person to install npm.** It is a program they do not need for anything else.

## Consequences

- The application grows by some 18 MB on the disk, 3 MB in the package that is downloaded.
- The person can mark a dear model alone for everything. Nothing warns, and the use of the month shows it.
- A search reads up to forty packages. It takes some seconds the first time, and what was read is kept until the application is closed.
