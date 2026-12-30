import { readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import type { Page } from "@playwright/test";
import { PRODUCT_NAME } from "../../../packages/workbench-app/src/renderer/product.ts";
import { root } from "./fixtures.ts";

export interface Item {
  role: string;
  name: string;
  region: string;
  states: Record<string, unknown>;
  icons: string[];
  order: number;
  /** Evidence only: never part of structural identity or an allowlist item. */
  unavailableReason?: string;
}
export interface HonestUnavailable { item: string; reason: string }
export interface Difference { kind: "missing" | "extra"; item: string }
export interface Allowance extends Difference { screen: string; adr: string; reason: string }
export type Symbols = Record<string, string>;

export function normalize(text: string, projectName: string): string {
  for (const name of [projectName, "Blade fatigue study", "Kinquiria", "kinquiria", PRODUCT_NAME]) {
    if (name) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "gu"), name === projectName || name === "Blade fatigue study" ? "<project>" : "<product>");
    }
  }
  // A library's name is data, like the project's: the mockups call theirs "thesis"; the empty one of the parity project is "New work".
  return text.replace(/(?<![\p{L}\p{N}])(?:[Tt]hesis|New work)(?![\p{L}\p{N}])/gu, "<library>").replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
}

/** A trailing count or version badge (`318`, `v3`) is live data, not the structural identity of a row. */
export function withoutBadge(name: string): string {
  return name.replace(/ v?#$/, "");
}

/** Chromium computes accessible names (including labels, hidden references and native semantics).
 * DOM metadata supplements, rather than approximates, that accessibility tree. */
export async function inventory(page: Page, projectName: string, symbols: Symbols = {}): Promise<{ items: Item[]; symbols: Symbols }> {
  // A page that is written in draws again what others write on it, and the marks of this inventory would go: a copy stands in its place.
  await page.evaluate(() => {
    const held = window as Window & { parityBack?: () => void };
    const sheets = [...document.querySelectorAll(".ProseMirror")].map((sheet) => {
      const copy = sheet.cloneNode(true) as Element;
      sheet.replaceWith(copy);
      return () => copy.replaceWith(sheet);
    });
    held.parityBack = () => sheets.forEach((back) => back());
  });
  const dom = await page.evaluate((known) => {
    const signature = (el: Element) => [...el.querySelectorAll("path,rect,circle,ellipse,line,polyline,polygon")].map((shape) =>
      `${shape.localName}:${[...shape.attributes].filter((a) => !["style", "class", "fill", "stroke", "stroke-width", "data-parity-id"].includes(a.name)).map((a) => `${a.name}=${a.value}`).sort().join(";")}`).join("|");
    const dictionary = { ...known };
    for (const symbol of document.querySelectorAll("symbol[id]")) dictionary[signature(symbol)] = symbol.id;
    const metadata: Record<string, { excluded: boolean; datum: boolean; icons: string[]; order: number; title: string; fold?: string; open?: boolean }> = {};
    let index = 0;
    const visit = (scope: Document | ShadowRoot) => {
      for (const el of scope.querySelectorAll("*")) {
        const id = String(index++);
        el.setAttribute("data-parity-id", id);
        // Record bodies are data, not chrome. Keep containers and column headers, even
        // when a table uses row headers or interactive controls inside its records.
        const row = el.closest("tbody tr, [role=row]");
        // Settings catalogs and package-source rows are configuration chrome, not
        // demo records: their controls must remain in the inventory.
        const configuration = el.closest('main[aria-label="Settings"], .settings, .settings-main');
        const dataRow = row && !configuration && !row.querySelector("th[scope=col], [role=columnheader]") && !row.closest("thead");
        const record = el.closest("[role=treeitem], [role=option], [role=listitem], li, .sess, .msg, .react-flow__node, .map-node, .nd, .nd-group, .react-flow__edge");
        const inRecords = record && !configuration && !record.closest("nav, [role=navigation], [role=menu], .settings-nav");
        // The claims, maps and manuscripts a reference is used in are records, like table rows.
        const used = el.closest('[aria-labelledby="used-label"] dd, .claim-chip');
        // What a card of a map can be made of: the notes, references, claims and files of the project.
        const choice = el.closest(".np-pick .np-choice");
        // The nodes of a network figure are records, like table rows: how many there are depends on the works.
        const graphNode = el.closest("#net-chart svg [role=button], .country-labels .chip, #km-links button");
        // "Show all N" is there only when a ranking has more rows than it shows: how many it has is data.
        const longList = el.matches(".rank-disclosure");
        // The selected reference's title is data: it names the dock's heading and the sections under it.
        // So is the file an answer of Search in files is in, as the answers under it are.
        const hitFile = el.matches(".fx-hit-file") || (el.matches("ul") && el.closest(".fx-search") !== null);
        // The keywords or references a picker offers, and the ones picked, are records (keyword-picker.js).
        const picked = el.closest(".kt-pick, .kt-picked .tag");
        // A fold is compared by its title. How long the list in it is, and whether there is one, is data.
        const fold = el.matches("summary") ? el.querySelector(":scope > .label")?.textContent?.trim() : undefined;
        const inFold = el.closest("details") !== null && ((el.matches("ul, ol") && !el.matches("[aria-label], [aria-labelledby]")) || (el.matches("button") && /^Show all\b/.test(el.textContent?.trim() ?? "")));
        const datum = el.matches(".ref-title") || el.matches('[aria-labelledby="ref-title"], [aria-labelledby="other-title"], [aria-labelledby="km-title"]');
        const control = el.matches('button, a, input, select, textarea, [role=button], [role=tab], [role=switch], [role=checkbox], [role=radio], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox]');
        metadata[id] = {
          order: Number(id),
          title: el.getAttribute("title") ?? "",
          ...(fold === undefined ? {} : { fold, open: (el.parentElement as HTMLDetailsElement).open && !el.parentElement!.hasAttribute("data-parity-shut") }),
          excluded: Boolean(hitFile || dataRow || inRecords || used || choice || graphNode || longList || picked || inFold),
          datum,
          icons: (control ? [...el.querySelectorAll("svg")].filter((svg) => svg.getClientRects().length && getComputedStyle(svg).visibility !== "hidden") : []).map((svg) => {
            const use = svg.querySelector("use");
            const href = use?.getAttribute("href") ?? use?.getAttribute("xlink:href");
            return href ? href.split("#").at(-1)! : dictionary[signature(svg)] ?? `drawing:${signature(svg)}`;
          }),
        };
        if (el.shadowRoot) visit(el.shadowRoot);
      }
    };
    visit(document);
    return { metadata, symbols: dictionary };
  }, symbols);
  const session = await page.context().newCDPSession(page);
  try {
    const snapshot = await session.send("DOMSnapshot.captureSnapshot", { computedStyles: [] });
    const ids = new Map<number, string>();
    for (const doc of snapshot.documents) {
      (doc.nodes.backendNodeId ?? []).forEach((backend, index) => {
        const attrs = doc.nodes.attributes?.[index] ?? [];
        for (let i = 0; i < attrs.length; i += 2) {
          if (snapshot.strings[attrs[i]!] === "data-parity-id") ids.set(backend, snapshot.strings[attrs[i + 1]!]!);
        }
      });
    }
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    const landmarks = new Set(["banner", "navigation", "complementary", "main", "contentinfo", "region"]);
    const roles = new Set([...landmarks, "tablist", "tab", "button", "link", "menu", "menuitem", "menuitemradio", "menuitemcheckbox", "heading", "textbox", "combobox", "checkbox", "radio", "switch", "searchbox", "slider", "table", "grid", "tree", "list", "listbox", "columnheader", "separator", "fold"]);
    const orders = new Map<string, number>();
    const items: Item[] = [];
    // CDP emits breadth-first AX nodes. Compare DOM order, not tree transport order.
    nodes.sort((a, b) => Number(ids.get(a.backendDOMNodeId ?? -1) ?? Infinity) - Number(ids.get(b.backendDOMNodeId ?? -1) ?? Infinity));
    for (const node of nodes) {
      const meta = dom.metadata[ids.get(node.backendDOMNodeId ?? -1) ?? ""];
      const role = meta?.fold === undefined ? (node.role?.value as string) : "fold";
      if (node.ignored || !roles.has(role) || (role === "region" && !node.name?.value)) continue;
      if (meta?.excluded) continue;
      const path: string[] = [];
      let parent = byId.get(node.parentId ?? "");
      while (parent) {
        const r = parent.role?.value as string;
        if (landmarks.has(r) || r === "tablist" || r === "menu") {
          const shown = dom.metadata[ids.get(parent.backendDOMNodeId ?? -1) ?? ""]?.datum ? "<reference title>" : normalize(String(parent.name?.value ?? ""), projectName);
          path.unshift(`${r} ${JSON.stringify(shown)}`);
        }
        // An open menu lies over the page, wherever its element is: the application draws every menu at the end of the document.
        if (r === "menu") break;
        parent = byId.get(parent.parentId ?? "");
      }
      const region = role === "menu" ? "over the page" : path.join(" > ") || "page";
      const order = orders.get(region) ?? 0;
      orders.set(region, order + 1);
      const states = Object.fromEntries((node.properties ?? []).filter((p) => ["disabled", "pressed", "expanded", "selected", "checked", "level"].includes(p.name)).map((p) => [p.name, p.value.value]));
      const unavailableReason = [meta?.title ?? "", String(node.description?.value ?? "")]
        .map((text) => text.replace(/\s+/g, " ").trim())
        .find((text) => /\bnot (?:yet )?available\b/i.test(text)) ?? "";
      // A status-bar item is live data (a count, a digest, the library's name): the item is compared
      // by its role, its icon and its place, not by its text.
      const statusItem = region.startsWith("contentinfo") && (role === "button" || role === "link");
      items.push({ role, name: statusItem ? "<status item>" : meta?.datum ? "<reference title>" : normalize(meta?.fold ?? String(node.name?.value ?? ""), projectName), region, states: role === "fold" ? { expanded: meta?.open === true } : states, icons: meta?.icons ?? [], order, unavailableReason });
    }
    return { items, symbols: dom.symbols };
  } finally {
    await session.detach();
    await page.evaluate(() => (window as Window & { parityBack?: () => void }).parityBack?.());
  }
}

export function describe(item: Item): string {
  return `${item.role} ${JSON.stringify(item.name)} in ${item.region} ${JSON.stringify(item.states)} icons=${JSON.stringify(item.icons)}`;
}

/** Multiset subtraction preserves duplicate controls. Order is compared separately so
 * an insertion does not misleadingly report every following control as changed. */
export function compare(mock: Item[], app: Item[], unavailable: HonestUnavailable[] = []): Difference[] {
  const remaining = [...app];
  const unmatched: Item[] = [];
  const differences: Difference[] = [];
  const effectiveApp = [...app];
  // Reserve exact matches first so an enabled duplicate cannot consume a disabled
  // control that already exactly matches a different mockup item.
  for (const item of mock) {
    const index = remaining.findIndex((candidate) => describe(candidate) === describe(item));
    if (index < 0) unmatched.push(item);
    else remaining.splice(index, 1);
  }
  const withoutDisabled = (item: Item): string => describe({
    ...item,
    name: withoutBadge(item.name),
    states: Object.fromEntries(Object.entries(item.states).filter(([key]) => key !== "disabled").sort(([a], [b]) => a.localeCompare(b))),
  });
  for (const item of unmatched) {
    const index = remaining.findIndex((candidate) =>
      item.states.disabled !== true && candidate.states.disabled === true &&
      /\bnot (?:yet )?available\b/i.test(candidate.unavailableReason ?? "") &&
      withoutDisabled(candidate) === withoutDisabled(item));
    if (index < 0) differences.push({ kind: "missing", item: describe(item) });
    else {
      const candidate = remaining.splice(index, 1)[0]!;
      unavailable.push({ item: describe(candidate), reason: candidate.unavailableReason! });
      // Only the accepted disabled difference is neutralized for ordering. The
      // control remains in its actual app position, so reordering still fails.
      effectiveApp[effectiveApp.indexOf(candidate)] = { ...candidate, states: item.states };
    }
  }
  differences.push(...remaining.map((item) => ({ kind: "extra" as const, item: describe(item) })));
  for (const region of new Set(mock.map((item) => item.region))) {
    const shared = new Set(mock.filter((i) => i.region === region).map(describe).filter((key) => effectiveApp.some((i) => describe(i) === key)));
    const expected = mock.filter((i) => i.region === region && shared.has(describe(i))).map(describe);
    const actual = effectiveApp.filter((i) => i.region === region && shared.has(describe(i))).map(describe);
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      differences.push({ kind: "missing", item: `ordering in ${region}: ${JSON.stringify(expected)}` }, { kind: "extra", item: `ordering in ${region}: ${JSON.stringify(actual)}` });
    }
  }
  return differences;
}

export function validateAllowlist(value: unknown): Allowance[] {
  if (!Array.isArray(value)) throw new Error("Parity allowlist must be an array");
  const seen = new Set<string>();
  for (const entry of value) {
    if (!entry || typeof entry.screen !== "string" || typeof entry.item !== "string" || !["missing", "extra"].includes(entry.kind) || typeof entry.reason !== "string" || !entry.reason.trim() || typeof entry.adr !== "string" || !/^docs\/(?:decisions\/\d{4}-[\w-]+|design\/identity)\.md#[\w-]+$/.test(entry.adr)) throw new Error(`Invalid parity allowance: ${JSON.stringify(entry)}`);
    const [file, anchor] = entry.adr.split("#");
    const path = resolve(root, file);
    if (!path.startsWith(resolve(root, "docs/decisions") + sep) && path !== resolve(root, "docs/design/identity.md")) throw new Error(`Invalid ADR path: ${entry.adr}`);
    const text = readFileSync(path, "utf8");
    const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s/g, "-");
    const headings = [...text.matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => slug(m[1]!));
    // Numbered decision paragraphs can be addressed by their explicit decision-N anchor.
    const decision = /^decision-(\d+)$/.exec(anchor!);
    if (!headings.includes(anchor!) && !(decision && new RegExp(`^${decision[1]}\\. \\*\\*`, "m").test(text))) throw new Error(`ADR anchor/decision does not exist: ${entry.adr}`);
    const key = JSON.stringify([entry.screen, entry.kind, entry.item]);
    if (seen.has(key)) throw new Error(`Duplicate parity allowance: ${key}`);
    seen.add(key);
  }
  return value as Allowance[];
}

export function applyAllowlist(screen: string, differences: Difference[], entries: Allowance[]): { remaining: Difference[]; stale: Allowance[] } {
  const applicable = entries.filter((entry) => entry.screen === screen);
  return {
    remaining: differences.filter((diff) => !applicable.some((entry) => entry.kind === diff.kind && entry.item === diff.item)),
    stale: applicable.filter((entry) => !differences.some((diff) => entry.kind === diff.kind && entry.item === diff.item)),
  };
}
