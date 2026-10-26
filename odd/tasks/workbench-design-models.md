# Mockups for model routing and LLM provider connections (ADR-0013 decision 21)

The spec is ADR-0013 **decision 21** (`docs/decisions/0013-desktop-workbench.md`, section "Models and providers"), plus decisions 14, 17 and 20. Read them first. Work in `/home/efirvida/Desktop/dev/gs-wt/models` (branch `feat/workbench-models`).

## Pages

1. **Edit `docs/design/mockups/settings-models.html`.** The owner asked for this change.
   - **Providers section.** Rows in the exact form of decision 21: state label (*Connected*, *Not connected*, *Checking…* or *Error* with its reason), auth method, model count, *Test connection*, *Refresh models*, *Edit* and *Disconnect*. Show four rows:
     - Anthropic, signed in with an account;
     - OpenRouter, with an API key set;
     - a local Ollama endpoint at `http://127.0.0.1:11434`, in *Error · endpoint unreachable*;
     - an OpenAI-compatible endpoint, *Not connected*.

     *Connect a provider…* links to the new page.
   - **Tasks table.** Add a **Code** group, collapsed by default and shown expanded in this mockup, with the five code kinds of decision 21, each with a model select and a thinking select.
     - Add the warning on *independent code judgment* when both judges share one model family.
     - Mark at least one value *overridden*, with the teal tag on the value itself.
     - Remove the `GS_CODE_MODEL`/`GS_CODE_THINKING` note only if it contradicts decision 21, where the app is the truth. If you keep it, word it as an environment override.
   - **No-provider state.** Add a second static state, reachable by a `#no-provider` hash with the same pattern as `library-manager.html#same-work`. Every provider is disconnected and a banner reads *Connect a provider to use the agent*, with a note that everything else in the app still works.
   - **Naming.** Nothing on the page may name gentle-pi, a subagent or a posture. Use kinds of work only.
2. **New `docs/design/mockups/settings-providers.html` (and a `.css` file if needed).** This is the *Connect a provider…* flow, in the settings shell.
   - A provider picker, then a form with the four methods as a radio group.
   - **API key:** a masked input, or an *Environment variable* name field. The note says *stored in an owner-only file, never shown again, never sent to a model or written to a log*.
   - **Subscription sign-in:** a button that opens the provider's login, marked *Not yet verified in this app*.
   - **Local endpoint:** a base URL field.
   - **OpenAI-compatible:** a base URL and an optional key.
   - Then *Test connection*, with one shown result for success (*12 models found*) and one for error (*401 · key rejected*), and *Save*.
3. **`docs/design/mockups/index.html`:** add `settings-providers.html` under Settings, and update the line for `settings-models.html` if it describes the page.

## Rules

- **Same rules as `odd/tasks/workbench-design.md`:**
  - tokens only, and no hard-coded colours;
  - every `<use>` and `var()` must resolve;
  - classic scripts only;
  - state never shown by colour alone;
  - app state is teal or neutral, warnings use the inconclusive tokens and errors the refuted tokens;
  - **zero serious or critical axe violations in light and dark.** Do not copy the axe failures the old mockups have.
- **Do not edit other mockups** beyond the three files named above.

## Checks

From `/home/efirvida/Desktop/dev/gs-wt/models`:

```sh
pnpm --filter @gentle-science/ui-tests exec playwright test src/mockups.spec.ts \
  --grep "settings-models|settings-providers|index.html" --update-snapshots=changed
```

The snapshots are refreshed here because the pages changed on purpose. Read the written `tests/ui/aria/*/settings-*.aria.yml` and `index-html.aria.yml` diffs before keeping them.

Then run the same command **without** `--update-snapshots`. It must pass in both projects: axe, links, tokens, aria and console.

The global setup builds the app first. If that build fails with `TS2307` on `workbench-server/protocol`, run `node_modules/.bin/tsc --build` once first and say so.

## Allowed edit surfaces

docs/design/mockups/settings-models.html
docs/design/mockups/settings-providers.html
docs/design/mockups/settings-providers.css
docs/design/mockups/settings.css
docs/design/mockups/index.html
tests/ui/aria/light/settings-models-html.aria.yml
tests/ui/aria/dark/settings-models-html.aria.yml
tests/ui/aria/light/settings-providers-html.aria.yml
tests/ui/aria/dark/settings-providers-html.aria.yml
tests/ui/aria/light/index-html.aria.yml
tests/ui/aria/dark/index-html.aria.yml
odd/tasks/workbench-design-models.md

## Observed

- **Build:** the global setup failed with `TS2307` on `workbench-server/protocol`, as the spec predicted. I ran `node_modules/.bin/tsc --build` once, and the build then passed.
- **Checks:** the snapshot-update run passed 6 of 6 (`light` and `dark`, three pages). The re-run **without** `--update-snapshots` passed 6 of 6 too. Axe, links, tokens, aria and console all passed.
- **Extra axe runs, outside the suite, in both themes, with zero serious or critical violations:**
  - `settings-models.html#no-provider`;
  - `settings-providers.html#local`, `#compatible`, and the subscription method after choosing it.
  
  I also looked at screenshots of the default, no-provider, Code group and subscription states. The temporary spec file used for this is deleted.
- **`settings-models.html`:**
  - The Providers rows now follow decision 21: state, auth method, model count, and the four buttons. The *Error · endpoint unreachable* state carries an icon and text. Buttons that do not apply to a disconnected row are `disabled`.
  - A **Code** group has five rows, with a toggle (`aria-expanded`). It is shown expanded.
  - *Code verification* has the teal `overridden` tag on its model value, plus a *Reset* button.
  - A third row in Blind panels warns when both reviewers are Claude models. The warning says "reviewers", not "judges", because judge is a posture name (decision 17).
  - The `GS_CODE_MODEL` and `GS_CODE_THINKING` note is **removed**. The five code kinds replace the old single Code row, and decision 21 says the app is the truth. The usage row is now *Code (all kinds)*.
  - `#no-provider` shows the banner, swaps in four disconnected rows, disables the task selects and changes the side-panel tag to *none connected*.
- **`settings-providers.html` and `settings-providers.css`:**
  - The page has a provider select, the four methods as a radio group, and the matching fields.
  - The API key panel has a masked field, an environment-variable field and the secrecy note.
  - Subscription sign-in has the *Not yet verified in this app* chip.
  - *Test connection* shows both results, *Connected · 12 models found* and *Error · 401 · key rejected*. It says that the app shows one.
  - Methods the chosen provider does not support are disabled.
  - There is no scope bar, because credentials are never project settings.
- **`index.html`:** I added the providers card and updated the Models line.
- **Reviewed and kept:** the `index-html` snapshots **also picked up two entries that were already missing** (*Library manager* and *Folder import*). The committed snapshots had drifted from `index.html`.
- **Judgment calls:**
  - The *May raise* and *Panel size* values for the code kinds are my own, because the ADR does not say.
  - I left `GS_MAX_THINKING` in the thinking ceiling card.
  - The Connect button sits in the banner during `#no-provider`, and the section's copy of it is hidden.
