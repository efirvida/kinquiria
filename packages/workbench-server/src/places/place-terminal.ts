/**
 * A terminal in a folder of another computer (ADR-0108, decision 19): the shell of there, with the modules and the lines of
 * that folder. It is of the person: nothing else writes in it.
 */
import { quoted } from "../far-script.js";
import type { RemoteShell } from "../remote-shell.js";
import { type Prepared, partsBefore } from "./place-modules.js";

export interface Size {
  readonly cols: number;
  readonly rows: number;
}
export interface OpenTerminal {
  write(text: string): void;
  resize(size: Size): void;
  /** While it is stopped, what is printed there waits. */
  pause(): void;
  resume(): void;
  close(): void;
}
export interface PlaceTerminal {
  open(
    name: string,
    from: { readonly folder: string; readonly prepared: Prepared; readonly size: Size },
    on: { said(text: string): void; ended(): void },
  ): Promise<OpenTerminal>;
}

/** As a terminal that the person opens there, and then what is loaded before a run. What fails is seen, and it goes on. */
export const terminalLine = (folder: string, prepared: Prepared): string => {
  const begin = `[ -r /etc/profile ] && . /etc/profile
for one in ~/.bash_profile ~/.bash_login ~/.profile; do [ -r "$one" ] && { . "$one"; break; }; done
unset one
cd ${quoted(folder)}
${partsBefore(prepared).join("\n")}
`;
  return `exec bash -c ${quoted(`exec bash --init-file <(printf %s ${quoted(begin)}) -i`)}`;
};

export const terminalBySsh = (shell: RemoteShell): PlaceTerminal => ({
  open: (name, { folder, prepared, size }, on) =>
    shell.terminal(name, terminalLine(folder, prepared), size, on),
});
