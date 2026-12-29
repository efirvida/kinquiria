import { useEffect, useRef } from "react";
import { go, type Route } from "../route";
import type { AgentModel } from "./agent-model";
import { rowsWith } from "./agent-model";
import type { MenuAction, MenuRow, MenuRows } from "./Menu";

/** What a menu of the place on screen offers, for the list of commands and the help: nobody has to find the menu first. */
export interface MenuCommand {
  /** As the menu says it; a row of a submenu has the name of the submenu before. */
  readonly name: string;
  /** Of what it is: "Library", "This file". */
  readonly where: string;
  readonly keys?: string;
  readonly reason?: string | undefined;
  /** It is on or off, and not something that is done. */
  readonly checked?: boolean;
  run(): void;
}

interface Source {
  readonly where: string;
  readonly rows: MenuRows;
}
const sources = new Set<{ readonly current: Source | undefined }>();

/** Offers these rows as commands while who calls it is on screen; nothing with no `where`. */
export function useMenuCommands(where: string | undefined, rows: MenuRows): void {
  const latest = useRef<Source | undefined>(undefined);
  useEffect(() => {
    latest.current = where === undefined ? undefined : { where, rows };
  });
  useEffect(() => {
    sources.add(latest);
    return () => void sources.delete(latest);
  }, []);
}

function flat(rows: readonly MenuRow[], where: string, before = ""): MenuCommand[] {
  return rows.flatMap((row): MenuCommand[] => {
    if (typeof row === "string" || "note" in row) return [];
    const name = before + row.label;
    if (row.sub !== undefined && row.reason === undefined)
      return flat(row.sub, where, `${row.label}: `);
    const { keys, reason, checked, href } = row;
    const run =
      row.run ??
      (href === undefined
        ? undefined
        : () => {
            window.location.href = href;
          });
    if (run === undefined && reason === undefined) return [];
    return [
      {
        name,
        where,
        ...(keys === undefined ? {} : { keys }),
        ...(checked === undefined ? {} : { checked }),
        reason,
        run: () => run?.(),
      },
    ];
  });
}

/** What the menus on screen offer now, each name once. With a model, only what can be asked of it (ADR-0075). */
export function menuCommands(model?: AgentModel): MenuCommand[] {
  const all = new Map<string, MenuCommand>();
  for (const { current } of sources) {
    if (current === undefined) continue;
    const rows = typeof current.rows === "function" ? current.rows() : current.rows;
    for (const one of flat(model === undefined ? rows : rowsWith(model, rows), current.where))
      if (!all.has(one.name)) all.set(one.name, one);
  }
  return [...all.values()];
}

const LOOK_EVERY_MS = 60;
const LOOK_FOR_MS = 8000;
let looking: ReturnType<typeof setInterval> | undefined;

/** Does what a menu of another place does: goes there, and runs the row of that name when the place has it. */
export function runThere(route: Route, name: string): void {
  const run = (): boolean => {
    const found = menuCommands().find((one) => one.name === name && one.reason === undefined);
    found?.run();
    return found !== undefined;
  };
  clearInterval(looking);
  if (run()) return;
  go(route);
  const until = Date.now() + LOOK_FOR_MS;
  looking = setInterval(() => {
    if (run() || Date.now() > until) clearInterval(looking);
  }, LOOK_EVERY_MS);
}

/** The name of a row of a submenu, as the list of commands says it. */
export const inMenu = (menu: string, row: MenuAction["label"]): string => `${menu}: ${row}`;
