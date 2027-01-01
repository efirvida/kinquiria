# Translations

The interface is written in English in the code and translated with [Lingui](https://lingui.dev). English
and Spanish ship (ADR-0076). The catalogs are gettext files:

```text
packages/workbench-app/src/renderer/i18n/locales/
  en.po       the source; each sentence is its own key
  es.po       Spanish
  pseudo.po   a made-up language used to find text that is cut or was never marked
```

## If you are not a programmer

You can help with translations without writing code.

**Spanish exists, and you can correct it today.**

- With a pull request: open
  [`es.po`](../../packages/workbench-app/src/renderer/i18n/locales/es.po) on GitHub, press the pencil, find
  the English sentence (`msgid`) and change the line under it (`msgstr`). Keep every `{name}` exactly as it
  is in English. GitHub makes the pull request for you.
- Without one: [open an issue](https://github.com/efirvida/kinquiria/issues/new/choose) and write, for each
  correction, the sentence as the application shows it, where you saw it, and how it should read.

**A new language needs a programmer first.** The catalogue of a language that is not built does not exist
yet, so there is nothing to translate until someone adds the language in the six places listed under
[Adding a language](#adding-a-language). If you want to translate Kinquiria to your language, open an issue
that says which language and that you will translate it, and ask for those six places to be prepared. Once
they are, your work is one file, `<language>.po`, filled in the same way as `es.po`.

The manual and the tutorials of the website are translated in another repository:
[kinquiria-web](https://github.com/efirvida/kinquiria-web/blob/main/CONTRIBUTING.md).

## Correcting a translation

Edit the `msgstr` of the sentence in `es.po` and check:

```sh
pnpm --filter @kinquiria/workbench-app i18n:check
```

Keep every `{name}` of the English sentence in the translation, spelled the same. In a plural, the words of
each branch are yours; the names are not. A test compares them
(`packages/workbench-app/test/i18n.test.ts`).

## Adding or changing text in the interface

1. Write the text in English with a macro:

   ```tsx
   import { msg } from "@lingui/core/macro";
   import { Trans, useLingui } from "@lingui/react/macro";

   const { t } = useLingui();

   <button title={t`Only the desktop application can do this.`}>
     <Trans>Open it there</Trans>
   </button>

   <Trans>{name}, {size}. The application of your system may open it.</Trans>
   ```

   - `<Trans>` for text inside JSX, `t` for a string in a component, `msg` for a sentence declared outside
     a component (a table of labels) and written later with `i18n._(...)`.
   - Plurals use `plural`: `` plural({ count }, { one: "# line", other: "# lines" }) ``.
   - Write whole sentences. Do not build one from pieces: the order of words changes between languages.
   - Lists of words go through `listOf` (`i18n/list.ts`); dates and numbers through `Intl` with the active
     locale.

2. Extract:

   ```sh
   pnpm --filter @kinquiria/workbench-app i18n:extract
   ```

   The script (`packages/workbench-app/scripts/i18n.mjs`) rewrites the three `.po` files from the code and
   prints the sentences that Spanish lacks.

3. Write the Spanish `msgstr` for each new sentence in `es.po`.

4. Check. This is what a pull request must pass:

   ```sh
   pnpm --filter @kinquiria/workbench-app i18n:check
   ```

   It fails when a catalog is not what the code says, or when Spanish lacks a sentence.

The product name is not translated and is not written in a sentence: it comes from
`packages/workbench-app/src/renderer/product.ts`.

## Sentences that the server writes

A refusal of the server is a sentence too. The server writes it in English with `{names}`:

```ts
throw refusal("not_found", "unknown source: {ref}", { ref: qualifiedRef });
```

and sends the sentence and its values beside the English message. `i18n:extract` scans
`packages/workbench-server/src/` for every `refusal(...)` and writes the sentences into
`packages/workbench-app/src/renderer/i18n/server-sentences.ts` (a generated file: do not edit it), so they
appear in the catalogs with the rest. At run time `i18n/server-said.ts` looks the sentence up and writes it
in the person's language; a sentence it does not know is shown in English.

A sentence that is not a refusal, such as a line of the draft of a voice, is marked with
`toSay("...")` (`packages/workbench-server/src/errors.ts`), and the page says it with `sayHere`.

For this to work the sentence must be **one literal string** as the second argument of `refusal`, or the only one
of `toSay`. The script stops with the file and the line when it finds one that is built from parts.

## Seeing the interface in a language

- Settings › Appearance has the language: the system's, English or Spanish.
- `?lang=es`, `?lang=en` or `?lang=pseudo` in the address chooses one for that load only (browser mode; see
  [Debugging](debugging.md)). `pseudo` makes unmarked text stand out: anything still in plain English was
  not written with a macro.

## Adding a language

No language beyond English and Spanish is built. Adding one touches these places:

| Where | What |
| --- | --- |
| `packages/workbench-app/lingui.config.ts` | Add the locale to `locales`. `i18n:extract` then creates its `.po` file. |
| `packages/workbench-app/src/renderer/i18n/language.ts` | `LANGUAGES`, the `Locale` type and `systemLocale`. |
| `packages/workbench-app/src/renderer/i18n/start.ts` | The `?lang=` pattern. |
| `packages/workbench-server/src/settings-methods.ts` | `INTERFACE_LANGUAGES`, the values the setting accepts. |
| `packages/workbench-app/src/renderer/views/settings/Appearance.tsx` | The option in Settings, following its mockup. |
| `packages/workbench-app/scripts/i18n.mjs` | Today it requires only Spanish to be complete. |

The language of the interface is separate from the language of a manuscript, which is a property of each
document (ADR-0022).
