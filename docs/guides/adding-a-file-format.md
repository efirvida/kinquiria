# Adding a file format

Files recognises a file by its **format id**. The id decides how the server reads the file, which facts it
reports and which viewer opens it. The ids are declared once, in `@kinquiria/formats`, and used by the server
and the renderer alike.

Today's ids: `text`, `markdown`, `latex`, `csv`, `ipynb`, `canvas`, `chart`, `figure`, `image`, `pdf`, `media`, `hdf5`,
`binary`.

This guide follows `hdf5`, the most recent one.

## Do you need a new format?

- **Another extension of an existing kind** (a new image type, another text file): add one line to
  `BY_EXTENSION` in `packages/formats/src/formats.ts` and stop here.
- **Another programming or markup language in the text editor**: that is syntax colouring, not a format. See
  `packages/workbench-app/src/renderer/languages/`.
- **A kind of file with its own facts and its own viewer**: go on.

## 1. Declare the format

In `packages/formats/src/formats.ts`:

```ts
export const FORMAT_IDS = [ /* ... */ "hdf5", "binary" ] as const;

const BY_EXTENSION = new Map([
  // ...
  ...kinds("hdf5", { ".h5": "application/x-hdf5", ".hdf5": "application/x-hdf5" }),
]);
```

- If the content is text a person can read, add the id to `TEXT_LIKE`. The file is then decoded, offered to
  the text viewer too, and saved as text.
- If the extension alone can lie, check the first bytes in `formatOf`. An `.h5` file that does not start
  with the HDF5 signature is `binary`:

  ```ts
  if (head !== undefined && format === "hdf5" && !startsHdf5(head)) return "binary";
  ```

This package does no I/O and imports nothing from Node, because the renderer bundles it. Parsing and
validation of the content, when they need no I/O, belong here too (see `csv.ts`, `chart-file.ts`), with
tests beside them:

```sh
pnpm --filter @kinquiria/formats test
```

## 2. Name its default viewer

`packages/formats/src/associations.ts`:

```ts
export const DEFAULT_VIEWERS: Readonly<Record<FormatId, string>> = {
  // ...
  hdf5: "hdf5",
};
```

The record is typed by `FormatId`, so a format with no viewer does not compile. Until its viewer exists a
format can point at `binary` or `facts`.

## 3. Say what the server reports

`files.read2` answers one variant per format. Add the variant to its result schema in
`packages/workbench-server/src/files-methods.ts`:

```ts
/** An HDF5 file: what it holds is asked of `hdf5.tree`, never read with the file. */
hdf5: object({ ...documentBase, facts: object({}) }, documentOptional),
```

`facts` holds what is cheap to know and worth showing before the viewer loads (the number of cells of a
notebook, the columns of a CSV). The reading itself is in `read` of
`packages/workbench-server/src/documents.ts`; add a branch there only if the format has facts or content of
its own.

If the content is large or structured, do not send it with `files.read2`. Add methods that read a part of
it, as `hdf5.tree` and `hdf5.window` do in `packages/workbench-server/src/hdf5.ts`
([Adding a server method](adding-a-server-method.md)).

## 4. Add the viewer

A folder under `packages/workbench-app/src/renderer/viewers/` and an entry in `viewers/index.ts`
([Adding a view or a viewer](adding-a-view-or-viewer.md)). Its mockup comes first.

## 5. Icon

The icon of a file in the tree is chosen by name in
`packages/workbench-app/src/renderer/ui/FileIcon.tsx`. It mirrors
`docs/design/mockups/file-icons.js`; the two must agree.

## 6. Tests

| What | Where |
| --- | --- |
| Extension, sniffing, validation | `packages/formats/src/formats.test.ts` |
| The read and its facts | `packages/workbench-server/src/documents.test.ts`, and `contract.test.ts` for the schema |
| The viewer in the application | a spec in `tests/ui/src/` (`hdf5.spec.ts`), with a small fixture file |

A binary fixture is kept small and under the package's fixtures
(`packages/workbench-server/src/fixtures/hdf5-kinds.h5`).

## 7. A dependency that is shipped

If reading the format needs a library, check its licence against ADR-0069, which records the licences of
everything shipped, and add it there. Only the files the code loads are packaged
(`packages/workbench-app/electron-builder.yml`).
