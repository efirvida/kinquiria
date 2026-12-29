/** What the editor of text being written in can do, for the one list of commands of the application (ADR-0109). */
export interface EditorCommand {
  id: string;
  name: string;
  keys?: string;
  run(): void;
}

interface Source {
  focused(): boolean;
  commands(): EditorCommand[];
}

const editors = new Set<Source>();

/** An editor says that it is there; what it returns takes it away. */
export function offerCommands(source: Source): () => void {
  editors.add(source);
  return () => void editors.delete(source);
}

/** The commands of the editor that has the keyboard; none when it is elsewhere. */
export const editorCommands = (): EditorCommand[] =>
  [...editors].find((source) => source.focused())?.commands() ?? [];

/** Asks for the list of commands, as Ctrl+Shift+P does. */
export const openCommands = () => window.dispatchEvent(new Event("kinquiria-commands"));
