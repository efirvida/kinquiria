# Adding a server method

The interface reads and changes things only through methods of the server. A method has a name
(`family.verb`), a schema for its parameters and one for its result, and a handler. This guide follows
`reader.open`, which opens a PDF for the reader.

All paths are under `packages/workbench-server/src/`.

## 1. Declare the method

Every family of methods has its file, `<family>-methods.ts`, with its methods, its events and the schemas
that only it uses. The reader's is `reader-methods.ts`:

```ts
import { int, nonEmpty, object, str } from "./schema.js";

const where = { qualifiedRef: nonEmpty(), path: nonEmpty(), byteHash: nonEmpty() };

export const READER_METHODS = {
  "reader.open": {
    params: object({}, where),
    result: object(
      { handle: nonEmpty(), byteHash: nonEmpty(), bytes: int(), name: str() },
      { title: str() },
    ),
  },
};
```

- `object(required, optional)` is strict: a field that is not declared is an error.
- The builders are in `schema.ts`: `str`, `nonEmpty`, `int`, `num`, `bool`, `lit`, `oneOf`, `array`,
  `record`, `nullable`, `object`.
- A new family file is spread into the `METHODS` table in `methods.ts` (`...READER_METHODS`). Nothing else is
  declared there; a schema that several families need goes in `common-schemas.ts`.
- A `*-methods.ts` file must stay free of Node imports: the renderer imports the protocol.

The types follow by themselves: `Methods["reader.open"]["params"]` and `["result"]` are inferred from the
schemas.

## 2. Write the handler in a service

A service is a function `create…Service(options)` that returns an object of handlers. The reader's is
`createReaderService` in `reader.ts`. A handler takes the validated parameters and returns the result:

```ts
async function open(params: Methods["reader.open"]["params"]) {
  // resolve the file, confined to the project or to a library
  // ...
  return { handle, byteHash, bytes, name };
}
```

Rules for a handler:

- **Confine paths.** A path from the client is resolved with `workspacePath` (from `@kinquiria/harness`) or
  the service's `confine`; never join it to the project root by hand.
- **Name project paths through the layout.** Use `layoutPath(projectDir, "notes")` from `@kinquiria/core`.
- **Refuse in words.** When the person can do something about it, throw a refusal:

  ```ts
  throw refusal("not_found", "unknown source: {ref}", { ref: qualifiedRef });
  ```

  The sentence must be one literal string, with `{names}` for its values. Any other exception reaches the
  client as `internal error`, with no detail.
- **Do the domain work in the domain package.** The service adapts; the rule about duplicates belongs in
  `@kinquiria/library`, the rule about checks in `@kinquiria/ledger`.

## 3. Put it in the table

`createWorkbenchServer` in `server.ts` builds the services and the dispatch table:

```ts
const reader = createReaderService(/* ... */);

const table: Table = {
  // ...
  "reader.open": (params) => reader.open(params),
};
```

`Table` is typed from `Methods`, so a declared method with no handler does not compile.

A method that must work with no project open (settings, providers) goes in the table of `application.ts`
instead.

## 4. Emit an event when something changes

If the method changes what other views show, emit an event. Events are declared beside the methods
of the family (`<FAMILY>_EVENTS`), and `methods.ts` puts them together:

```ts
"annotations.changed": object({}),
```

and emitted by the service through the `emit` it was given:

```ts
emit({ event: "annotations.changed", data: {} });
```

## 5. Test it

- A unit test beside the service, `reader.test.ts`, calls the handler over a temporary project. Create one
  with `createFixtureProject` (`fixture.ts`).
- `contract.test.ts` calls methods through the real dispatcher and checks every response and every event
  against its schema. Add a call of the new method there.

```sh
pnpm --filter @kinquiria/workbench-server test
```

## 6. Use it from the interface

In the renderer (`packages/workbench-app/src/renderer/`):

```tsx
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";

const opened = useRequest("reader.open", { path });          // { data, error, loading, reload }
useEvent("annotations.changed", notes.reload);               // reload when the server says so

const bridge = useBridge();
const chunk = await bridge.request("reader.read", { handle, offset, length });
```

Passing `null` as the parameters asks nothing. `error` is already a sentence in the person's language.

There is one way to read and one way to act:

- **To read what a page shows**, use `useRequest`; when the answer takes several methods, `useReading(key, read)`
  with a function that calls them. Both drop a late answer, ask again when the project changes, and keep the
  previous answer on screen meanwhile. Do not write that by hand with `useEffect` and `useState`.
- **To do something** (a click, a save, a check that starts), call `bridge.request` and say its failure with
  `messageOf`.

## 7. Translate the refusals

If you added or changed a `refusal(...)` sentence:

```sh
pnpm --filter @kinquiria/workbench-app i18n:extract
```

This rewrites `packages/workbench-app/src/renderer/i18n/server-sentences.ts` and adds the sentence to the
catalogs. Translate it in `locales/es.po`. See [Translations](translations.md).

## Checklist

- [ ] Schemas for parameters and result; optional fields in the second argument of `object`.
- [ ] Handler in a service; paths confined; refusals with `refusal(...)`.
- [ ] Entry in the table of `server.ts` (or `application.ts`).
- [ ] Event declared and emitted, if other views must reload.
- [ ] Unit test and a call in `contract.test.ts`.
- [ ] `i18n:extract` run and Spanish written, if a sentence was added.
