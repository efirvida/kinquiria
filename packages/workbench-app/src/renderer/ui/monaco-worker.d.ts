// Vite's `?worker` import of Monaco's editor worker: a constructor of a bundled worker.
declare module "monaco-editor/editor/editor.worker?worker" {
  const Worker: { new (): globalThis.Worker };
  export default Worker;
}

// Monaco's own menu registry and context keys: the editor's context menu has no public API for a submenu, so the Insert submenu
// (context-menus.html) is registered here. The two modules are Monaco's internal ESM, pinned by the exact version in package.json.
declare module "monaco-editor/platform/actions/common/actions" {
  export class MenuId {
    constructor(id: string);
    static readonly EditorContext: MenuId;
  }
  export const MenuRegistry: {
    appendMenuItem(menu: MenuId, item: object): import("monaco-editor/editor/editor.api").IDisposable;
  };
}
declare module "monaco-editor/platform/contextkey/common/contextkey" {
  export const ContextKeyExpr: {
    equals(key: string, value: unknown): unknown;
    false(): unknown;
  };
}
