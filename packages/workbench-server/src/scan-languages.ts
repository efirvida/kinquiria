/**
 * The languages a scan is read in: the data of Tesseract for each (tessdata_fast 4.1.0, Apache-2.0), pinned by size and
 * checksum. One is fetched when a person asks to read a scan in it, and kept with the other programs of the application.
 */
import type { ReleaseAsset } from "./managed-tool.js";

export const SCAN_DATA = "tessdata_fast 4.1.0";
const BASE = "https://github.com/tesseract-ocr/tessdata_fast/raw/4.1.0";

/** The code Tesseract gives a language, its bytes and its checksum, with the code every other part of the application uses. */
const DATA = {
  eng: ["en", 4113088, "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2"],
  spa: ["es", 2294433, "6f2e04d02774a18f01bed44b1111f2cd7f3ba7ac9dc4373cd3f898a40ea6b464"],
  fra: ["fr", 1130365, "ced037562e8c80c13122dece28dd477d399af80911a28791a66a63ac1e3445ca"],
  deu: ["de", 1525436, "19d219bbb6672c869d20a9636c6816a81eb9a71796cb93ebe0cb1530e2cdb22d"],
  por: ["pt", 1982756, "c4932b937207a9514b7514d518b931a99938c02a28a5a5a553f8599ed58b7deb"],
  ita: ["it", 2701314, "b8f89e1e785118dac4d51ae042c029a64edb5c3ee42ef73027a6d412748d8827"],
  cat: ["ca", 1146012, "250db73cd5b380d2798581295dc12f20d0828cdb335a65d833d12dfdbf57117d"],
  nld: ["nl", 6050296, "ced0e5e046a84c908a6aa7accbef9a232c4a5d9a8276691b81c6ee64d02963f6"],
  pol: ["pl", 4765518, "c4476cdbc0e33d898d32345122b7be1cbf85ace15f920f06c7714756e1ef79b2"],
  rus: ["ru", 3861738, "e16e5e036cce1d9ec2b00063cf8b54472625b9e14d893a169e2b0dedeb4df225"],
} as const satisfies Record<string, readonly [string, number, string]>;

export type ScanLanguage = keyof typeof DATA;
export const SCAN_LANGUAGES = Object.keys(DATA) as ScanLanguage[];
/** `es` for `spa`: the application names a language by it. */
export const languageTag = (language: ScanLanguage): string => DATA[language][0];

export function scanAsset(language: ScanLanguage): ReleaseAsset {
  const [, bytes, sha256] = DATA[language];
  const name = `${language}.traineddata`;
  return { name, url: `${BASE}/${name}`, bytes, sha256, archive: "tar.gz" };
}
