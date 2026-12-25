# The agent without a model

Built 2026-12-24 on `work/no-model`. The rule is in ADR-0075, amendment of 2026-12-24. One hook and one line serve every place:
`packages/workbench-app/src/renderer/ui/AgentModel.tsx`. `agent.status` tells the cases apart (`setUp`, `available`, `cause`, `reason`).

| Case | `agent.status` | What is drawn |
|---|---|---|
| Not known yet | no answer | nothing, and nothing is said |
| No model was ever set up | `setUp: false` | the controls below are not there; the places say "The agent needs a model." with *Set up a model* |
| Set up, cannot be used now | `setUp: true`, `available: false` | everything, unavailable, with its reason |
| Connected, no model chosen | `available: true`; a request is refused with `model_not_chosen` | everything; the refusal says "Choose a model for the agent in Settings › Models", with the link, wherever it appears |

## Not drawn: 49

| Element | Where | Before, with no model |
|---|---|---|
| Library, a reference: Ask the agent | `views/library/ReferenceDetail.tsx:134` | drawn; the press opened the agent, which said it was unavailable |
| Keywords, More: Suggest missing keywords… | `views/library/Keywords.tsx:246` | drawn; failed in words |
| Keywords, empty: Suggest keywords… | `views/library/Keywords.tsx:290` | drawn; failed in words |
| Keyword, More: Ask the agent for variants | `views/library/KeywordDetails.tsx:332` | drawn; an alert said "No agent is connected" |
| Themes, More: Suggest themes… | `views/library/Taxonomy.tsx:280` | drawn; failed in words |
| Themes, empty: Suggest themes… | `views/library/Taxonomy.tsx:324` | drawn; failed in words |
| Review queue, More: Suggest missing keywords… | `views/library/ReviewQueue.tsx:309` | drawn; failed in words |
| Review queue, More: words that mean the same | `views/library/ReviewQueue.tsx:396` | drawn; an alert led to Settings in words |
| Results of Discover, More: What the agent looks for… | `views/discover/DiscoverPage.tsx:584` | drawn, unavailable |
| Results of Discover, More: Ask the agent to assess them… | `views/discover/DiscoverPage.tsx:602` | drawn, unavailable |
| Results of a question, More: Run again | `views/discover/DiscoverPage.tsx:574` | drawn, unavailable |
| A work found: Assess again with the abstract | `views/discover/WorkDetails.tsx:276` | drawn, disabled |
| Reader, a selection: Ask the agent | `views/reader/SelectionBar.tsx:57` | drawn; the press opened the agent, which said it was unavailable |
| Reader, a figure: Ask the agent | `views/reader/FigureBar.tsx:64` | drawn; the press opened the agent, which said it was unavailable |
| Reader, context menu: Ask the agent | `views/reader/ReaderShell.tsx:646` | drawn; the press opened the agent, which said it was unavailable |
| Reader, a mark: Explain this passage | `views/reader/ReaderShell.tsx:611` | drawn, unavailable |
| Reader, a table or an equation: read by a model | `views/reader/Printed.tsx:79` | drawn, disabled, one line |
| Claims, Check: Have it reviewed… | `views/ledger/ClaimPanel.tsx:556` | drawn, unavailable, and a note in the menu |
| Claims, empty: Ask the agent to draft some | `views/ledger/LedgerShell.tsx:201` | drawn |
| Notes, a note: Ask the agent | `views/notes/NoteDetails.tsx:328` | drawn; the press opened the agent, which said it was unavailable |
| Map, a card: Ask the agent | `views/map/CardDetails.tsx:162` | drawn; the press opened the agent, which said it was unavailable |
| Map, menus of a card, a group and the canvas: Ask the agent | `views/map/MapShell.tsx:280` | drawn; the press opened the agent, which said it was unavailable |
| Notebook, menu of a cell: Ask the agent and its rows | `views/notebook/menus.ts:133` | drawn; the press opened the agent, which said it was unavailable |
| Notebook and console, an error: Ask the agent to fix it | `views/notebook/Outputs.tsx:260` | drawn; the press opened the agent, which said it was unavailable |
| Notebook, a cell of the agent: the link to its session | `views/notebook/AgentNote.tsx:17` | drawn only when the session could be read |
| Files, menu of a file and of a tab: Ask the agent | `views/files/menus.ts:211` | drawn; the press opened the agent, which said it was unavailable |
| Files, menu of a tab of an editor | `views/files/FileGroup.tsx:118` | drawn; the press opened the agent, which said it was unavailable |
| Files, menu of an image, a PDF or a video | `viewers/shared/fileMenu.ts:21` | drawn; the press opened the agent, which said it was unavailable |
| Files, menus of a table | `viewers/csv/sheetMenus.ts:36` | drawn; the press opened the agent, which said it was unavailable |
| Files, menus of a text and of its selection | `viewers/shared/text/useTextTools.tsx:194` | drawn; the press opened the agent, which said it was unavailable |
| Files, a chart: Ask the agent what it shows | `viewers/chart-data/AgentReading.tsx:35` | drawn, disabled, one line |
| Files, dock Agent: what can be asked here | `views/files/FileAgent.tsx:136` | drawn over a disabled box |
| Manuscript, menu of the text: Ask the agent | `viewers/manuscript/menus.ts:101` | drawn; the press opened the agent, which said it was unavailable |
| Manuscript, a suggestion: Suggest again | `viewers/manuscript/SuggestionCard.tsx:113` | drawn |
| Manuscript, a suggestion: Discuss | `viewers/manuscript/SuggestionCard.tsx:105` | drawn |
| Manuscript, a comment: mentioning the agent | `viewers/manuscript/Compose.tsx:74` | offered |
| Manuscript, an answer: mentioning the agent | `viewers/manuscript/CommentCard.tsx:133` | offered |
| Manuscript, the list of names after "@": the agent | `viewers/manuscript/Writing.tsx:54` | offered |
| Check before submitting, checklist: Ask the agent to look for the passages | `views/files/check/CheckPage.tsx:476` | drawn, disabled, one line |
| Check before submitting, the words that offer it | `views/files/check/CheckDialogs.tsx:542` | said |
| Agent page: New session and the kinds of session | `views/agent/NewSessionMenu.tsx:16` | not drawn: the whole page was "Agent unavailable" |
| Agent page: For example | `views/agent/StartPage.tsx:61` | not drawn |
| Agent page: Write a section | `views/agent/StartPage.tsx:117` | not drawn |
| A review: Start the review, Edit, Remove, Add a speciality… | `views/agent/review/Draft.tsx:194` | drawn; the start failed |
| A review: Draft an answer, Send the answers | `views/agent/review/Answers.tsx:79` | drawn; failed |
| A review: Go on, Ask again | `views/agent/review/ReviewPage.tsx:114` | drawn; failed |
| A review: Review again what is open… | `views/agent/review/Outcome.tsx:277` | drawn; failed |
| Agent, a session: Ask for an independent review | `views/agent/SessionView.tsx:125` | not reached without a model |
| Start of a project: Or try one of these | `views/startup/Start.tsx:263` | drawn beside a line of its own |

## One line and the link: 9

| Place | Where | Before | By hand, it says |
|---|---|---|---|
| Agent page | `views/agent/StartPage.tsx:45` | a page "Agent unavailable" with a link of its own words | Everything below works without one. |
| Dock Agent of Files | `views/files/FileAgent.tsx:153` | a disabled box | nothing |
| Dock Agent of Claims, Notes, Map, Reader, Library, Discover, Environments, Analysis | `views/agent/Composer.tsx:153` | a disabled box, or one that failed on Send | nothing |
| Dock Agent of a grounded question | `views/agent/AskBox.tsx:31` | a disabled box | nothing |
| Discover, A question | `views/discover/Start.tsx:508` | the box drawn, Search disabled | You can begin from works you have, or build a search yourself. |
| Review queue, empty | `views/library/ReviewQueue.tsx:472` | a button that failed | What a vocabulary you import matches with your keywords waits here too. |
| Check before submitting, Reviewer panel | `views/files/check/CheckPage.tsx:428` | a button that failed | nothing |
| A review by the panel | `views/agent/review/ReviewPage.tsx:123` | nothing said | nothing |
| Start of a project | `views/startup/Start.tsx:319` | a line of its own words | Everything below works without one. |

## Unchanged: 8

| Element | Why |
|---|---|
| Activity bar: Agent | It is the door of the place, which says what it needs. |
| The tab *Agent* of the docks | The same. Every dock opens on another tab when it has one. |
| Ctrl+K: Go to Agent, Choose the models | They are doors too. |
| Settings, all pages | Where models are set up. "Let the agent translate your text" is a choice, not a request. |
| Welcome: Connect… | The step that sets a model up. |
| What the agent wrote and waits for a person: suggestions, tags, cards, keywords, drafts | Deciding them needs no model. |
| Marks and filters of what the agent wrote | They tell who wrote it. |
| Search by meaning | Its model is another one, on this computer: not a language model. |

## Tests

- `packages/workbench-server/src/settings.test.ts`, `review-models.test.ts`: what `agent.status` says in each case, and `model_not_chosen`.
- `packages/workbench-app/test/agent-model.test.ts`: the state, the menus and their separators.
- `tests/ui/src/no-model.spec.ts`: every page and its menus with no model; the same walk with an agent, which must find what the first one must not; the places and their link; a model that is set up, waits for a choice, fails and comes back.
- `tests/ui/src/parity.spec.ts`: the pages of `NO_MODEL` against `?model=none` of their mockups.

## Known

- With no model the old conversations are not listed: the server reads them only when the agent can be reached. It was so before.
