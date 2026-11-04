import { expect, type Page } from "@playwright/test";
import type { AgentScript, LibraryApp } from "./library-app.ts";

/** The first message of the grounded parity session: the app titles a session by it, and agent.html's is this. */
export const GROUNDED_TITLE = "What do my sources say about the Basquin exponent?";

const FRAGMENT = "http://tools.ietf.org/rfc/rfc3778";
/** The text assets the fixture library `thesis` holds for its first sources (deterministic: same PDFs every run). */
export const ASSETS: Record<string, string> = {
  "S-0001": "sha256:b72e9c779185fe4e31cc21ca7277c6adba64e98318dc5cbeb4a0e9391897c92a",
  "S-0002": "sha256:abc9f783f77c512e65cd21566f88d84467f7a522f000a777a10d5a3891b532a8",
  "S-0003": "sha256:4dad090c064ae44e9df79a798218401cd7179f398187f1b1c7a187daf6dd4865",
  "S-0004": "sha256:9e96b21cbf5d45b9dfc7df201cf03126e8c0e63f7019afd4dcae708140fc3d22",
};

/** A passage hit as a search over the scope returns it (handle, label, stored text, and where it is). */
export function hit(options: {
  n: number;
  source: string;
  label: string;
  quote: string;
  page: number;
  section?: string;
  asset?: string;
}) {
  const asset = options.asset ?? ASSETS[options.source] ?? "sha256:" + "0".repeat(64);
  return {
    handle: `[[h:${options.n}]]`,
    kind: "passage",
    label: options.label,
    text: options.quote,
    score: 1,
    libraryId: "thesis",
    sourceId: options.source,
    qualifiedRef: `thesis:${options.source}`,
    textAssetId: asset,
    page: options.page,
    ...(options.section === undefined ? {} : { section: options.section }),
    locator: {
      assetId: asset,
      selectors: [
        { type: "FragmentSelector", conformsTo: FRAGMENT, value: `page=${options.page}` },
        { type: "TextQuoteSelector", exact: options.quote },
      ],
    },
  };
}

export const OKONKWO = hit({
  n: 1,
  source: "S-0001",
  label: "Okonkwo et al. 2019 · p. 7 · §4.1",
  page: 7,
  section: "4.1",
  quote: "…Table 3 gives σ′f = 548 MPa and b = −0.092 for the quasi-isotropic laminate at R = 0.1…",
});
export const REYES = hit({
  n: 2,
  source: "S-0002",
  label: "Reyes & Lindqvist 2021 · p. 4 · §3.2",
  page: 4,
  section: "3.2",
  quote: "…a Basquin exponent of −0.087 was obtained for the [0/90]s glass/epoxy coupons…",
});
export const SURESH = hit({
  n: 3,
  source: "S-0003",
  label: "Suresh 1998, Fatigue of Materials · ch. 4 · p. 135",
  page: 135,
  quote:
    "…the stress amplitude is related to the reversals to failure by a power law whose exponent b is a material constant…",
});
const EXTRA_A = hit({ n: 4, source: "S-0004", label: "Chen 2020 · p. 2", page: 2, quote: "…fatigue life of the laminate…" });
const EXTRA_B = hit({ n: 5, source: "S-0001", label: "Okonkwo et al. 2019 · p. 9", page: 9, quote: "…the S–N data of Fig. 5…" });

const QUERY = "Basquin exponent, glass/epoxy";

/** One scripted turn of the agent: a search with these hits, then this text. */
export function turn(options: {
  hits?: readonly object[] | undefined;
  text: string;
  query?: string;
  /** No search at all in the turn (an answer from memory). */
  search?: boolean;
}): AgentScript["steps"] {
  const search = options.search !== false;
  return [
    { action: "prompt", text: "*" },
    { action: "event", event: { type: "turn_start" } },
    ...(search
      ? ([
          {
            action: "event",
            event: { type: "tool_start", id: "t1", name: "library_retrieve", input: { query: options.query ?? QUERY } },
          },
          {
            action: "event",
            event: {
              type: "tool_end",
              id: "t1",
              name: "library_retrieve",
              result: { content: [{ type: "text", text: "passages" }], details: { hits: options.hits ?? [] } },
              isError: false,
            },
          },
        ] as AgentScript["steps"])
      : []),
    { action: "event", event: { type: "text", text: options.text } },
    { action: "event", event: { type: "turn_end" } },
  ] as AgentScript["steps"];
}

export const ANSWER =
  "Two sources in your libraries give a Basquin exponent for glass/epoxy laminates. Okonkwo et al. report `b = −0.092` at R = 0.1 [[h:1]]; Reyes and Lindqvist fit `b = −0.087` on a different layup [[h:2]]. The values are close, but they are not for the same laminate. Suresh defines the relation and gives no GFRP value [[h:3]].\n\nNot found in the selected sources: the exponent under variable-amplitude loading — I will not assume one.";

/** agent.html's answer: three cited passages among five found, and the gap. */
export const mainScript: AgentScript = {
  version: 1,
  steps: turn({ hits: [OKONKWO, REYES, SURESH, EXTRA_A, EXTRA_B], text: ANSWER }),
};
/** The first citation's source has changed since: its text asset no longer matches. */
export const staleScript: AgentScript = {
  version: 1,
  steps: turn({
    hits: [hit({ n: 1, source: "S-0001", label: OKONKWO.label, page: 7, section: "4.1", quote: OKONKWO.text, asset: "sha256:" + "a".repeat(64) }), REYES, SURESH],
    text: ANSWER,
  }),
};
/** A handle that no search returned. */
export const unresolvedScript: AgentScript = {
  version: 1,
  steps: turn({
    hits: [OKONKWO],
    text: "Okonkwo et al. report `b = −0.092` at R = 0.1 [[h:1]]; a made-up source says more [[h:999]].",
  }),
};
/** An answer with no search over the scope. */
export const ungroundedScript: AgentScript = {
  version: 1,
  steps: turn({ search: false, text: "The Basquin exponent is usually between −0.05 and −0.12 for GFRP." }),
};
/** A search that finds nothing: the gap line, and no citation. */
export const nothingScript: AgentScript = {
  version: 1,
  steps: turn({ hits: [], query: "creep of carbon fibre", text: "I could not answer this from the selected sources." }),
};

/** A grounded Research session, made through the server as a session started from the UI would be, and its first turn. */
export async function seedGrounded(app: LibraryApp, prompt = GROUNDED_TITLE): Promise<string> {
  const { sessionId } = (await app.call("agent.session.create", { kind: "research", grounded: {} })) as { sessionId: string };
  await app.call("agent.prompt", { sessionId, text: prompt });
  for (let attempt = 0; attempt < 300; attempt++) {
    const { sessions } = (await app.call("agent.sessions", {})) as { sessions: { id: string; state: string }[] };
    if (sessions.find((s) => s.id === sessionId)?.state === "idle") return sessionId;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("the grounded session did not settle");
}

/** Select, in the first answer, from "Okonkwo" to the end of its first citation (agent.html's selection). */
export async function selectFirstStatement(page: Page): Promise<void> {
  await page.locator('.msg-agent .msg-body[data-message] a.cite-n[data-n="1"]').waitFor();
  await page.evaluate(() => {
    const body = document.querySelector(".msg-agent .msg-body[data-message]");
    const mark = body?.querySelector('a.cite-n[data-n="1"]');
    if (!body || !mark) throw new Error("no answer with a first citation");
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    let start: Text | undefined;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.textContent?.includes("Okonkwo et al. report")) {
        start = node as Text;
        break;
      }
    }
    if (!start) throw new Error("the statement is not in the answer");
    const range = document.createRange();
    range.setStart(start, start.textContent?.indexOf("Okonkwo et al. report") ?? 0);
    range.setEndAfter(mark);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
  await expect(selectionBar(page)).toBeVisible();
}

export const selectionBar = (page: Page) => page.getByRole("toolbar", { name: "Selected text", exact: true });

/** The dialog as the person fills it in agent.html: a title of their own, and a tag from the vocabulary. */
async function fillNote(page: Page): Promise<void> {
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("Basquin exponent, Okonkwo 2019");
  const tag = page.getByRole("combobox", { name: "Tags", exact: true });
  await tag.fill("fatigue");
  await tag.press("Enter");
}

/** What a person does to reach agent.html's state: a note made, then another being made, the statement selected. */
export async function openGroundedParity(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 1, name: GROUNDED_TITLE, exact: true })).toBeVisible();
  await expect(page.locator("a.cite-n")).toHaveCount(3);
  await selectFirstStatement(page);
  await selectionBar(page).getByRole("button", { name: "Make a note", exact: true }).click();
  await fillNote(page);
  await page.getByRole("button", { name: "Create note", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Created/ })).toBeVisible();
  await selectFirstStatement(page);
  await selectionBar(page).getByRole("button", { name: "Make a note", exact: true }).click();
  await expect(page.getByRole("group", { name: "Make a note from the selected text", exact: true })).toBeVisible();
  await fillNote(page);
  await selectFirstStatement(page);
}
