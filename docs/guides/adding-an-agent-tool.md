# Adding an agent tool

The agent acts only through tools. A tool is a small registration in a Pi extension file that calls a typed,
tested function. This guide follows `ledger_lineage`, a read-only tool, and then shows what a tool that
changes the record must add.

All paths are under `packages/harness/`.

## How the pieces fit

| Piece | File | Role |
| --- | --- | --- |
| The function | `src/ledger-tools.ts` (`queryLedger`) | The logic, in TypeScript, with unit tests. No knowledge of Pi. |
| The export | `src/index.ts` | Extensions import only from the built package entry. |
| The registration | `extensions/ledger.js` | Name, description, JSON schema of the parameters, `execute`. |
| The manifest | `src/manifests.ts` (`LEDGER_CAPABILITIES`) | What the capability is, what it costs, its limits. |
| The list of extensions | `package.json`, `pi.extensions` | Which extension files Pi loads. |

The model does not see every tool at once. It sees `capability_search` and `capability_describe`; when it
describes a capability, that capability's tool is enabled (`src/exposure.ts`). This is why each tool has a
manifest and is registered with `defaultActive: false`.

## 1. Write the function

In `src/`, with a test beside it (`src/ledger-tools.test.ts`):

```ts
export async function queryLedger(query: LedgerQuery, request: LedgerQueryRequest): Promise<unknown> {
  const root = workspacePath(request.workspace, request.ledgerRoot);
  assertLedgerTree(request.workspace, root);
  if (!existsSync(join(root, "ledger/journal"))) throw new Error("an existing ledger is required");
  const ledger = new FileLedger(root);
  // ...
}
```

Rules:

- **Confine every path** with `workspacePath(workspace, path)` (`src/pdf.ts`) before any read or write. It
  refuses a path outside the workspace and a symbolic link.
- **Bound what goes back to the model.** `queryLedger` returns at most `LEDGER_RESULT_LIMIT` items and counts
  the rest.
- **Throw a plain `Error` with a fixed sentence.** No paths or file contents in messages.
- **Say what was not done.** A tool that found nothing says so; it does not guess.

Export it from `src/index.ts`.

## 2. Register the tool

In `extensions/<family>.js` (plain JavaScript, loaded by Pi):

```js
import { LEDGER_RESULT_LIMIT, queryLedger } from "../dist/index.js";

export default function ledger(pi) {
  pi.registerTool({
    name: "ledger_lineage",
    label: "Claim lineage",
    description: "Walk from a claim to its evidence links and locators. Read-only.",
    executionMode: "sequential",
    defaultActive: false,          // enabled on demand by capability_describe
    exposure: "deferred",          // read-only: also callable through capability_call
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: { workspace: { type: "string", minLength: 1 }, ledgerRoot: { type: "string", minLength: 1 }, id: { type: "string", minLength: 1 } },
      required: ["workspace", "ledgerRoot", "id"],
      additionalProperties: false,
    },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      const details = await queryLedger("lineage", params);
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  });
}
```

The description is what the model reads: say what the tool does, what it never does, and its limits.

A new extension file is added to `pi.extensions` in `package.json`.

## 3. Add the manifest

In `src/manifests.ts`, in the table of the family:

```ts
{
  tool: "ledger_lineage",
  manifest: {
    ...ledgerRead,                       // kind, determinism, network: "none", cost
    capability: "evidence.lineage",
    namespace: "evidence",
    version: "0.0.0",
    description: "From a claim id, walk to its derivations and evidence links with their locators and pages.",
    consumes: ["claim"],
    limitations: "Reads the ledger only. At most 200 nodes are returned; the rest are counted.",
  },
},
```

The manifest is validated by `validateCapability` in `@kinquiria/core`. `limitations` is required: write
what the tool cannot establish. A new table is added to the list in `extensions/capabilities.js`.

## 4. A tool that changes something asks a person

The agent proposes; a person decides. A tool that changes the research record takes the dialog from the
context and stops without an approval. From `extensions/write.js`:

```js
const dialog = (ctx, signal) => ({
  hasUI: Boolean(ctx?.hasUI),
  confirm: (title, message) => ctx.ui.confirm(title, message, { signal }),
});

async execute(_id, params, signal, _onUpdate, ctx) {
  signal?.throwIfAborted();
  return result(await promoteDraft(params, { ui: dialog(ctx, signal) }));
}
```

and in the function (`src/write-tools.ts`):

```ts
if (!(await context.ui.confirm("Promote draft claim?", summary))) { /* record the refusal and return */ }
```

- With no interactive session (`hasUI` false) the tool refuses. It never proceeds on its own.
- The message shows the change itself, not a description of it (ADR-0046).
- Mark the tool `readOnlyHint: false`, and `destructiveHint: true` when it cannot be undone by the agent.
- A change to a file the person owns (a note, a manuscript, a map) is not written at all: record a
  **proposal** (`src/proposals.ts`) bound to the revision that was read. The person accepts or rejects it in
  the interface.
- Never take a credential as a parameter. A tool names the credential; a person types its value in Settings.

## 5. Test it

```sh
pnpm --filter @kinquiria/harness test
```

runs the unit tests of `src/` and the extension tests `extensions/*.test.mjs`. An extension test loads the
extension with a fake `pi`, checks the registered names and schemas, and executes the tool over a temporary
workspace (`extensions/ledger.test.mjs`). For a confirming tool, test three cases: approved, declined, and
no interactive session (`extensions/write.test.mjs`).

## 6. Try it in the application

A helper role sees only the tools named in its file under `agents/` (`tools:` in the front matter). The main
session reaches a tool through its capability.

To try the tool with a real model, connect a provider in Settings and ask for it. To show it in a UI test,
extend a recorded script: `ScriptedDriver` replays tool calls without a model
(`packages/workbench-server/src/fixtures/agent-demo.json` is an example of the format).
