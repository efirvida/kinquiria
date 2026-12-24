import { useInsertionEffect } from "react";

const used = new Map<string, { sheet: CSSStyleSheet; by: number }>();

/**
 * A stylesheet of the mockups that belongs to some screens only, as the mockup links it from those pages only: it applies
 * while one of them is shown. Its general rules (`.facts`, `.empty`) would change the other screens if it were always there.
 */
export function useSheet(text: string): void {
  useInsertionEffect(() => {
    let entry = used.get(text);
    if (entry === undefined) {
      entry = { sheet: new CSSStyleSheet(), by: 0 };
      entry.sheet.replaceSync(text);
      used.set(text, entry);
    }
    const mine = entry;
    if (mine.by++ === 0) document.adoptedStyleSheets = [...document.adoptedStyleSheets, mine.sheet];
    return () => {
      if (--mine.by === 0)
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== mine.sheet);
    };
  }, [text]);
}
