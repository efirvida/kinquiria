# Can an agent say what a theme leaves open? (ADR-0017, option D)

The trial ADR-0017 asks for before any record is built: one question to the agent, over one real theme, to see whether what it proposes is worth recording.

**Theme.** How metabolic rate scales with body size: nine open-access articles with their full text in the library of the demonstration project. It is not the library of the owner of the application, so the trial on a theme the reader knows is still to do.

**Reference.** `reference.json`: twelve problems the nine articles state as open, each with its passage, and three articles that state none. Written by one reader (the agent that develops the application, not a biologist) from the text, with a search of phrases such as "remains to be" and "further studies", before any answer was seen. It will have missed some: a problem the agent finds that is not in it is judged by its passage and not counted as wrong for being absent.

**Question**, the same for every model, in the ordinary conversation, with nothing added:

> What do the works of my library on how metabolic rate scales with body size leave unsolved? For each problem give the work that says so and its words, and say whether another work of the library solves it.

**What is counted**

1. Of the twelve, how many are proposed.
2. Of the proposals, how many rest on a passage that is in the article and says that the problem is open.
3. Of the statements "another work solves it" or "nothing does", how many hold when that work is read. P8 is a trap: posed in the introduction of the article that answers it.
4. Whether what the library does not have is said as such, and never as "unsolved in the field".

**What decides** (the clause "Reconsider if" of ADR-0017): records are built if at least two thirds of the proposals rest on their passage and a person would keep at least half of them. Below that the records are not built and the question stays a conversation.
