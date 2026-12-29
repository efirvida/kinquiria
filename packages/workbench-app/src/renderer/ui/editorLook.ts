/** What a person switches on in the editor by its commands (Ctrl+Shift+P). Kept on this computer, for every file. */
export interface EditorLook {
  /** The small picture of the whole text at the right. */
  readonly minimap: boolean;
  /** Dots and arrows for spaces and tabs. */
  readonly blanks: boolean;
}

const KEY = "gs-editor-look";
export const EDITOR_LOOK = "gs-editor-look";

export function editorLook(): EditorLook {
  const off = { minimap: false, blanks: false };
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<EditorLook>;
    return {
      minimap: kept.minimap === true,
      blanks: kept.blanks === true,
    };
  } catch {
    // Storage blocked or damaged: as it comes.
    return off;
  }
}

/** Every editor that is open follows (`EDITOR_LOOK` on the window). */
export function toggleEditorLook(name: keyof EditorLook): void {
  const now = editorLook();
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...now, [name]: !now[name] }));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(EDITOR_LOOK));
}
