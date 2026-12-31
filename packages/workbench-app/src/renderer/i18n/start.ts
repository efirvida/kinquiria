import { msg } from "@lingui/core/macro";
import { getAppearance, subscribeAppearance } from "../appearance/appearance";
import { desktop, isDesktop } from "../bridge/native";
import { saysWith } from "../bridge/refusal";
import { i18n, type Locale, localeOf } from "./language";
import { sayHere } from "./server-said";

// The sentences of the server are written in the person's language from now on (ADR-0076 decision 5).
saysWith(sayHere);

declare global {
  interface ImportMeta {
    /** Vite replaces this with one dynamic import for each file that matches. */
    glob<T>(pattern: string): Record<string, () => Promise<T>>;
    glob<T>(
      pattern: string,
      now: { eager: true; import: string; query: string },
    ): Record<string, T>;
  }
}

const catalogs = import.meta.glob<{ messages: Record<string, string> }>("./locales/*.po");

/** `?lang=pseudo` shows the made-up language for this load only: the tests look for cut and untranslated text with it. */
const asked = (): Locale | undefined =>
  /[?&]lang=(en|es|pseudo)\b/.exec(location.search)?.[1] as Locale | undefined;

const wanted = (): Locale => asked() ?? localeOf(getAppearance().language, navigator.languages);

async function show(locale: Locale): Promise<void> {
  const load = catalogs[`./locales/${locale}.po`];
  if (load === undefined) return;
  const { messages } = await load();
  // The person may have chosen another one while this catalog was on its way.
  if (wanted() !== locale) return;
  i18n.loadAndActivate({ locale, messages });
  document.documentElement.lang = locale === "pseudo" ? "en" : locale;
  sayWriting();
}

/** The desktop draws the menu of a text and looks at its spelling: both are in the language of the interface. */
function sayWriting(): void {
  if (!isDesktop() || window.workbench === undefined) return;
  const words = {
    cut: i18n._(msg`Cut`),
    copy: i18n._(msg`Copy`),
    paste: i18n._(msg`Paste`),
    selectAll: i18n._(msg`Select all`),
    addWord: i18n._(msg`Add to dictionary`),
    references: i18n._(msg`References`),
    fullTexts: i18n._(msg`Full texts`),
    vocabularies: i18n._(msg`Vocabularies`),
    reviewFiles: i18n._(msg`Copies to review`),
    libraries: i18n._(msg`Libraries`),
    allFiles: i18n._(msg`All files`),
  };
  void desktop(window.workbench)
    .request("window.writing", { language: document.documentElement.lang, words })
    .catch(() => undefined);
}

/** The first catalog, before the first paint, and then every change of the setting. */
export async function startLanguage(): Promise<void> {
  subscribeAppearance(() => {
    if (wanted() !== i18n.locale) void show(wanted());
  });
  window.addEventListener("languagechange", () => void show(wanted()));
  await show(wanted()).catch(() => undefined);
}
