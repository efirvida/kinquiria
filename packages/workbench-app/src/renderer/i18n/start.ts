import { getAppearance, subscribeAppearance } from "../appearance/appearance";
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
}

/** The first catalog, before the first paint, and then every change of the setting. */
export async function startLanguage(): Promise<void> {
  subscribeAppearance(() => {
    if (wanted() !== i18n.locale) void show(wanted());
  });
  window.addEventListener("languagechange", () => void show(wanted()));
  await show(wanted()).catch(() => undefined);
}
