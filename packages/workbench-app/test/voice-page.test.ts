import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isWritten,
  journalKey,
  journalsOf,
  savePart,
  textsOf,
  type VoiceView,
  withPart,
} from "../src/renderer/views/settings/voice-page.ts";

const view = (version: number, text: string, sections: VoiceView["sections"] = {}): VoiceView => ({
  version,
  text,
  sections,
  manuscripts: {},
  versions: [],
});

test("a draft is said line by line, and a sentence the page does not know stays in English", () => {
  const line = (text: string, values: Record<string, string | number> = {}) => ({ text, values });
  const draft = {
    from: "own" as const,
    text: [line("About {words} words.", { words: 22 }), line("British spelling.")],
    sections: { methods: [line("Past {what}.")] },
  };
  assert.deepEqual(
    textsOf(draft, ({ text }) => (text === "British spelling." ? "Inglés británico." : undefined)),
    { text: "About 22 words.\nInglés británico.", sections: { methods: "Past {what}." } },
  );
});

test("one text changes and the others stay; a voice with only a section is written", () => {
  const before = view(1, "a", { methods: "m" });
  assert.deepEqual(withPart(before, "whole", "b"), { text: "b", sections: { methods: "m" } });
  assert.deepEqual(withPart(before, "results", "r"), {
    text: "a",
    sections: { methods: "m", results: "r" },
  });
  assert.equal(isWritten(view(0, "")), false);
  assert.equal(isWritten(view(1, "", { methods: "m" })), true);
});

test("the journals of the articles, the one with most first, whatever its capitals", () => {
  const of = (...venues: (string | undefined)[]) =>
    journalsOf(venues.map((venue) => (venue === undefined ? {} : { venue })));
  assert.deepEqual(of("PLOS ONE", "Bone", undefined, " Plos  One", "", "Acta"), [
    { key: "plos one", name: "PLOS ONE", articles: 2 },
    { key: "acta", name: "Acta", articles: 1 },
    { key: "bone", name: "Bone", articles: 1 },
  ]);
  assert.equal(journalKey(" Plos  One"), "plos one");
});

test("the text of a manuscript is saved whole, with its other sections and not those of the project", async () => {
  const first = {
    ...view(4, "a", { results: "r" }),
    manuscript: { path: "t.tex", text: "t", sections: { methods: "m" } },
  };
  let sent: unknown;
  const saved = await savePart(
    { part: "whole", text: "short", was: "t", manuscript: "t.tex" },
    {
      read: async () => first,
      save: async (content) => {
        sent = content;
        return first;
      },
    },
  );
  assert.equal(saved.saved, true);
  assert.deepEqual(sent, { text: "short", sections: { methods: "m" } });
});

/** A voice another window saves over just before each of the first saves of the page. */
function shared(first: VoiceView, meanwhile: VoiceView[]) {
  let now = first;
  return {
    current: () => now,
    read: async () => now,
    save: async (content: Pick<VoiceView, "text" | "sections">, base: number) => {
      const other = meanwhile.shift();
      if (other !== undefined) now = other;
      if (base !== now.version) return undefined;
      now = { ...now, ...content, version: now.version + 1 };
      return now;
    },
  };
}

test("a change saved meanwhile in another text stays, and one in the same text is not overwritten", async () => {
  const other = shared(view(1, "a"), [view(2, "a", { methods: "theirs" })]);
  const saved = await savePart({ part: "whole", text: "mine", was: "a" }, other);
  assert.equal(saved.saved, true);
  assert.deepEqual(other.current(), view(3, "mine", { methods: "theirs" }));

  const same = shared(view(1, "a"), [view(2, "theirs")]);
  const refused = await savePart({ part: "whole", text: "mine", was: "a" }, same);
  assert.deepEqual([refused.saved, refused.now], [false, "theirs"]);
  assert.equal(same.current().text, "theirs");
});

test("a text that already says what was written is not saved again", async () => {
  const one = shared(view(1, "a"), []);
  assert.equal((await savePart({ part: "whole", text: " a ", was: "b" }, one)).saved, true);
  assert.equal(one.current().version, 1);
});
