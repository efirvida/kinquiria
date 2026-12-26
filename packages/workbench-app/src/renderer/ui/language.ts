/** The name of a language in the language of the interface: "English". */
export const languageName = (code: string, locale: string): string =>
  new Intl.DisplayNames([locale === "" ? "en" : locale], { type: "language" }).of(code) ?? code;
