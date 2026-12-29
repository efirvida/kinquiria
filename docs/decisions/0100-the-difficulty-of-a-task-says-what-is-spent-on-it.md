# ADR-0100 — The difficulty of a task says what is spent on it

**Date:** 2026-12-28
**Status:** Accepted. The maintainer asked for it on 2026-12-27: the agent changes the model and the effort of a task with what it asks, to save on trivial ones and leave the heavy models to those that need reasoning.
**Implementation:** built 2026-12-28.
**Amends:** [ADR-0078](0078-seven-roles-and-one-setting-for-each.md) decision 5 ("The conversation agent does not choose models")
**Amended by:** [ADR-0110](0110-the-person-says-which-models-may-do-each-work.md): the two models of decision 3 are now the list of each kind of work.

## Context

The kind of a task says who does it. It says nothing of how hard it is: to read a value from a table and to say which of two contradictory papers is right are both reading. The agent already said how much each helper thinks. The model was the same for both.

## Decision

1. **The agent gives each task a difficulty:** light, usual or hard. It is the only thing it says of what is spent; it never names a model.
2. **The difficulty sets how much the helper thinks:** low, medium or high. A hard task may also read three times as much before it is stopped, as reading does: the first one that was tried ended at the common limit with its sources read and nothing said.
3. **The person chooses a model for light tasks and one for hard tasks,** in Settings, beside the models for each kind of work. Until then both use the agent's model, and only the thinking changes.
4. **What the person chose for a kind of work goes first,** its model and its thinking. The highest thinking level holds over all.
5. **Who reviews and who judges is never made cheaper by this.** They exist to find what others missed.
6. **In doubt, the harder.** A wrong value costs more than tokens.
7. **A task that came back without what it was asked can be given once more as a harder one,** with no question to the person. The same task to the same helper, or to a lesser one, still needs them.
8. **What one or two calls can do is not handed over.** A helper begins from nothing, and that costs more than the answer.
9. **The conversation keeps its model.** Another one would read all of it again (ADR-0099).

## Alternatives

- **A small model that decides which one answers.** One more call for every task, made by who understands it least.
- **To choose the light model for the person.** It would send their text to a model they did not choose.
- **The same good model with less thinking, and no other model.** It is what happens until the person chooses, and it is often enough. A small model costs far less for each token, and the person can measure it in Usage.

## Consequences

- A light task can be given to a model that does it badly. Its report has the same form and the same checks, and the agent looks at it before using it.
- The models for light and hard tasks must be of connected providers. If one cannot be used, the task does not start and says why, as with the others.
