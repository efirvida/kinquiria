// Vite's `?worker` import of Monaco's editor worker: a constructor of a bundled worker.
declare module "monaco-editor/editor/editor.worker?worker" {
  const Worker: { new (): globalThis.Worker };
  export default Worker;
}

// The pieces of Monaco's quick fix that TextEditor.tsx registers itself (see there); the package ships no types for its internals.
declare module "monaco-editor/editor/browser/editorExtensions" {
  export function registerEditorContribution(
    id: string,
    ctor: unknown,
    instantiation: number,
  ): void;
}
declare module "monaco-editor/editor/contrib/codeAction/browser/codeActionController" {
  export const CodeActionController: { ID: string };
}
