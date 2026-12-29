/**
 * The person signs in to Google from the interface (ADR-0108). Google's own program does it: it says the address of a page
 * of Google, the person signs in there in their browser, and the code that the page shows is given to the program, which
 * keeps what Google answers in the keyring of the system. Neither the code nor the key is kept or written here.
 */
import { MethodError, refusal } from "./errors.js";
import type { Running } from "./remote-shell.js";

/** The page waits for a person, who may have to look for their telephone. */
const WAIT_MS = 10 * 60_000;
const PAGE_MS = 30_000;
/** Nothing else is ever opened. */
const PAGE = /https:\/\/accounts\.google\.com\/\S+/;

export interface SignIn {
  /** Begins, and gives the page to open; nothing when the person is signed in already. */
  begin(): Promise<string | undefined>;
  /** Gives the code that the page shows. */
  finish(code: string): Promise<void>;
  /** The person left it. */
  cancel(): void;
}

export function colabSignIn(
  start: (signal: AbortSignal, heard: (text: string) => void) => Running,
): SignIn {
  let going: { readonly program: Running; readonly stop: AbortController } | undefined;
  const cancel = () => {
    going?.stop.abort();
    going = undefined;
  };
  const silent = () => refusal("rejected", "Google did not give a page to sign in. Try it again.");
  return {
    cancel,
    async begin() {
      cancel();
      const stop = new AbortController();
      let said = "";
      let open: (url: string) => void = () => undefined;
      const page = new Promise<string>((resolve) => {
        open = resolve;
      });
      const program = start(
        AbortSignal.any([stop.signal, AbortSignal.timeout(WAIT_MS)]),
        (text) => {
          said += text;
          // The address may come in two pieces: it is whole when something is written after it.
          const url = new RegExp(`(${PAGE.source})\\s`).exec(said)?.[1];
          if (url !== undefined) open(url);
        },
      );
      going = { program, stop };
      let late: NodeJS.Timeout | undefined;
      try {
        return await Promise.race([
          page,
          program.ended.then(({ code }) => {
            if (code !== 0) throw silent();
            if (going?.program === program) going = undefined;
            return undefined;
          }),
          new Promise<never>((_, reject) => {
            late = setTimeout(() => reject(silent()), PAGE_MS);
          }),
        ]);
      } catch (error) {
        if (going?.program === program) cancel();
        throw error;
      } finally {
        clearTimeout(late);
      }
    },
    async finish(code) {
      const mine = going;
      if (mine === undefined)
        throw refusal("rejected", "This page of Google is not waiting any more. Open it again.");
      going = undefined;
      mine.program.stdin.end(`${code.trim()}\n`);
      const answer = await mine.program.ended.catch((error: unknown) => {
        if (error instanceof MethodError) throw error;
        throw refusal("rejected", "This page of Google is not waiting any more. Open it again.");
      });
      if (/could not save the oauth token/i.test(answer.err))
        throw refusal(
          "rejected",
          "Google knows you, but the keyring of this computer did not keep it. Unlock the keyring, and sign in again.",
        );
      if (answer.code !== 0)
        throw refusal(
          "rejected",
          "Google did not take that code. Each code is good once: open the page again and copy the new one.",
        );
    },
  };
}
