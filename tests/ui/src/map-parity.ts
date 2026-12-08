import { appendFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import type { LibraryApp } from "./library-app.ts";
import { layoutPath, layoutRelative } from "@kinquiria/workbench-server";

const NOTES: Record<string, string> = {
  "spectrum-loading-hypotheses": `---
tags: [fatigue, spectrum-loading]
---

# Spectrum loading hypotheses

Okonkwo’s stiffness-degradation model fits constant-amplitude data well, but our joints fail earlier under block spectra than a linear damage sum predicts. Two explanations are worth testing before the next batch. The counting argument itself is in [[Rainflow counting vs cycle blocks]].

## Working hypotheses

1. **Block order.** Low–high sequences degrade the interface faster than high–low ones.
2. **Non-conservative sums.** Miner’s rule underestimates damage once the load ratio drifts, as discussed in [[Test plan B3]].

The 48-coupon batch agrees with the first hypothesis ([[C-004]]). The execution check has not passed yet, so I treat it as a lead and not as a result.

## Open question

Is *R* constant across the whole spectrum? If not, the S–N curve at *R* = 0.1 is the wrong reference.
`,
  "rainflow-counting-vs-blocks": "# Rainflow counting vs cycle blocks\n\nRainflow counting discards the order of the blocks.\n",
  "interface-failure-modes": "# Interface failure modes\n\nEarly failures cluster in batch B2, interface mode.\n",
  "okonkwo-2019-p3-load-ratio": "---\ntype: source-passage\nanchor: thesis:S-0001#p3\n---\n\n# Okonkwo 2019, p. 3\n\nStiffness loss accelerated once the load ratio drifted between blocks.\n",
  "c-004-execution-check": "# C-004 execution check\n\nThe execution check of claim C-004 has not run.\n",
  "b2-residuals": "---\ntype: cell\n---\n\n# B2 residuals\n\nResiduals of the S–N fit for batch B2.\n",
};

interface Box { id: string; x: number; y: number; width: number; height: number }
const text = (box: Box, body: string, color?: string) => ({ type: "text", text: body, ...box, ...(color ? { color } : {}) });

/** The canvas the map mockup draws, as a JSON Canvas file: free text, a reference, a claim, an anchored note and a group. */
const CANVAS = {
  nodes: [
    { id: "hyp", type: "group", label: "Hypotheses", x: 0, y: 40, width: 340, height: 216 },
    text({ id: "n-order", x: 16, y: 84, width: 150, height: 120 }, "Block order matters\nLow–high sequences degrade interface stiffness faster than high–low."),
    text({ id: "n-miner", x: 174, y: 84, width: 150, height: 120 }, "Damage sums are non-conservative\nMiner’s rule ignores load-sequence interaction in the bond line."),
    text({ id: "q", x: 270, y: 320, width: 256, height: 110 }, "Why do bonded joints fail early under spectrum loading?", "5"),
    text({ id: "n-early", x: 0, y: 332, width: 180, height: 90 }, "Early failures cluster in batch B2, interface mode."),
    text({ id: "ref", x: 588, y: 332, width: 216, height: 110 }, "Okonkwo 2019\n[[ref:thesis:S-0001]]"),
    text({ id: "claim", x: 410, y: 512, width: 236, height: 110 }, "[[C-004]]\nMean life to failure over 48 coupons, with the baseline layup for comparison."),
    text({ id: "fig", x: 410, y: 700, width: 190, height: 90 }, "Fig. 3 · S–N, 46 coupons"),
    { id: "anch", type: "file", file: layoutRelative("notes", "okonkwo-2019-p3-load-ratio.md"), x: 0, y: 700, width: 272, height: 150 },
    text({ id: "n-r", x: 16, y: 512, width: 196, height: 100 }, "Is R constant across the whole spectrum? Check the test log."),
  ],
  edges: [
    { id: "e-hyp", fromNode: "hyp", toNode: "q" },
    { id: "e-ref", fromNode: "ref", toNode: "q" },
    { id: "e-claim", fromNode: "claim", toNode: "q", label: "supports" },
    { id: "e-r", fromNode: "n-r", toNode: "q", label: "questions" },
    { id: "e-early", fromNode: "n-early", toNode: "q" },
    { id: "e-fig", fromNode: "fig", toNode: "claim", label: "evidence" },
    { id: "e-anch", fromNode: "anch", toNode: "n-r", label: "raises" },
  ],
};
const SECOND = { nodes: [text({ id: "b3", x: 0, y: 0, width: 240, height: 90 }, "Test programme B3")], edges: [] };

/**
 * Add only the data the Maps and notes mockup draws (map.html): its two maps and its six notes,
 * in place of the standard project's one map. The agent's proposed node is not seeded: the server
 * has no way to make one (ADR-0033). Call from the parity test only.
 */
export async function seedMapParity(app: LibraryApp): Promise<void> {
  const project = app.fixture.projectDir;
  await rm(join(project, "maps", "fatigue.canvas"), { force: true });
  await rm(layoutPath(project, "notes", "reading-okonkwo.md"), { force: true });
  await mkdir(join(project, "maps"), { recursive: true });
  await mkdir(layoutPath(project, "notes"), { recursive: true });
  const canvas = (value: object) => `${JSON.stringify(value, null, "\t")}\n`;
  await writeFile(join(project, "maps", "bonded-joints-early-failure.canvas"), canvas(CANVAS));
  await writeFile(join(project, "maps", "test-programme-b3.canvas"), canvas(SECOND));
  for (const [name, body] of Object.entries(NOTES)) await writeFile(layoutPath(project, "notes", `${name}.md`), body);
}

export type MapNotesState = "empty" | "editing" | "conflict" | "new";

/** map-notes.html (the agent draft): the note open for editing with an edit made, the same with its file changed on disk, the dialog, or no note open. */
export async function openMapNotesParity(page: Page, projectDir: string, state: MapNotesState): Promise<void> {
  if (state === "empty") return;
  await page.getByRole("tree", { name: "Notes", exact: true }).getByRole("treeitem", { name: /spectrum-loading-hypotheses/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Spectrum loading hypotheses" })).toBeVisible();
  if (state === "new") {
    await page.getByRole("button", { name: "New map or note" }).click();
    await page.getByRole("textbox", { name: "Note title" }).fill("Interface failure modes");
    return;
  }
  await page.getByRole("button", { name: "Editing", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "spectrum-loading-hypotheses.md", exact: true });
  await editor.waitFor({ state: "attached" });
  await editor.focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" ");
  await page.getByRole("tab", { name: /^spectrum-loading-hypotheses\.md/ }).locator(".mod-dot").waitFor();
  if (state === "editing") return;
  appendFileSync(layoutPath(projectDir, "notes", "spectrum-loading-hypotheses.md"), "\nChecked outside.\n");
  await page.getByRole("alert").filter({ hasText: "The file changed outside the app" }).waitFor({ timeout: 15_000 });
}
