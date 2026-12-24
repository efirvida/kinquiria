import { missingIn, type TextEncoding } from "@kinquiria/formats";
import { msg } from "@lingui/core/macro";
import { i18n } from "../../i18n/language";
import type { MenuRow } from "../../ui/Menu";
import { encodingName } from "../index";
import type { DocumentHandle } from "../types";

/**
 * How the text is written on disk, for the menu of the status bar. The next save writes it the way chosen. UTF-8 with its mark is
 * offered for a file that came with one, as Excel writes them.
 */
export function encodingRow(document: DocumentHandle): MenuRow {
  const { text, encoding } = document;
  const choices: readonly TextEncoding[] =
    document.read.encoding === "utf-8-bom" ? ["utf-8", "utf-8-bom", "latin1"] : ["utf-8", "latin1"];
  return {
    label: i18n._(msg`Encoding`),
    sub: choices.map((one) => {
      const missing = text === undefined ? undefined : missingIn(text, one);
      return {
        label: encodingName(one),
        radio: true,
        checked: one === encoding,
        ...(missing === undefined
          ? { run: () => document.setEncoding(one) }
          : {
              reason: i18n._(msg`Latin 1 does not have “${{ missing }}”, which is in this text.`),
            }),
      };
    }),
  };
}
