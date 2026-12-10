export const FAKE_LTEX_SCRIPT: string;
/** Installs the stand-in LTeX+ in `home` (`<app data>/tools/ltex-plus`) and returns its launcher. `args` are options of `fake-ltex.mjs`. */
export function installFakeLtex(home: string, options?: { args?: readonly string[]; version?: string }): string;
