// Vite's `?worker` import of Monaco's editor worker: a constructor of a bundled worker.
declare module "monaco-editor/editor/editor.worker?worker" {
  const Worker: { new (): globalThis.Worker };
  export default Worker;
}
