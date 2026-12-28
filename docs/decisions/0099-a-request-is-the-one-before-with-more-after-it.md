# ADR-0099 — A request is the one before, with more after it

**Date:** 2026-12-28
**Status:** Accepted. The maintainer asked on 2026-12-27 for the best use of the providers' caches, in answers and in cost, and left its shape to be decided while it was built.
**Implementation:** built 2026-12-28.
**Extends:** [ADR-0014](0014-agent-access-to-workspace-knowledge.md)

## Context

An agent sends the whole conversation with every request. A provider that finds the beginning of a request equal to one it has read charges that part at a tenth of the price or less, and answers sooner. All of them compare from the first token, in the same order: tools, instructions, what was said. The first difference ends it.

The application wrote things into the instructions that change while a person works: what they have in front, the project's description, the sources chosen, whether the memory's program is running. The instructions go before everything that was said. So a person who opened another file between two questions paid for the whole conversation again.

## Decision

1. **A request of a conversation begins with the whole of the one before.** Nothing already sent is written again. A test holds this with the real session and a server that keeps what it receives (`kept-prefix.test.ts`).
2. **The instructions hold only what does not change** in a conversation. Each extension gives a named section and never answers with the whole text. If a section does change, Pi sends the change after what was said, to the models that take it.
3. **What changes is told in a message, and only when it changes:** where the person is, the project's description, the state of its memory. The message stays where it was said.
4. **While a task that was handed over is at work, what the provider has read is kept,** when keeping it costs less than reading it again. For the rest, Pi decides as it did.
5. **What keeping costs is counted** in Usage, with the rest of the conversation.
6. **A call of its own is not kept** (a judge of a search, an extraction): nothing follows it.

## Alternatives

- **To keep for an hour everywhere.** Writing it costs twice the price instead of a quarter more. It is worth it only with long pauses, and Pi's renewal covers the first half hour.
- **To shorten the conversation more often.** It makes each request smaller and loses all that was read. It stays for when the room ends.
- **Marks of our own in each request.** Pi puts them after the instructions, the last tool and the last message, which is what the providers' guides ask for.

## Consequences

- The agent reads in the conversation the places where the person was before. The last one says "from now on".
- A model that takes no change of its instructions in the middle of a conversation reads all again when one changes: only if a tool is added or an extension is.
- A change of model, or of thinking in a model that does not take it in the middle, still reads all again. The person makes it, and it is worth what it costs.
- Through the bridge to Claude Code, that program decides what is kept. It receives the messages, and not the instructions.

## Sources

The guides of the providers, read on 2026-12-28: [Anthropic](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), [OpenAI](https://developers.openai.com/api/docs/guides/prompt-caching), [Google](https://aistudio.google.com/docs/caching), [DeepSeek](https://api-docs.deepseek.com/guides/kv_cache).
