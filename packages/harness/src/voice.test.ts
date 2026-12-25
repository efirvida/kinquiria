import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { DelegationService } from "./delegation/service.js";
import {
  isProseHeading,
  readVoiceText,
  renderVoice,
  VOICE_RULE,
  voicePath,
  voiceSectionOf,
} from "./voice.js";

test("a heading names its kind of section in English and in Spanish, or none", () => {
  assert.equal(voiceSectionOf("1. Introduction"), "introduction");
  assert.equal(voiceSectionOf("2 Materials and Methods"), "methods");
  assert.equal(voiceSectionOf("EXPERIMENTAL PROCEDURE"), "methods");
  assert.equal(voiceSectionOf("Results and discussion"), "results");
  assert.equal(voiceSectionOf("4. Conclusions"), "discussion");
  assert.equal(voiceSectionOf("Introducción"), "introduction");
  assert.equal(voiceSectionOf("Materiales y métodos"), "methods");
  assert.equal(voiceSectionOf("Resultados"), "results");
  assert.equal(voiceSectionOf("Discusión"), "discussion");
  assert.equal(voiceSectionOf("Fatigue of bonded joints"), undefined);
  assert.equal(voiceSectionOf("References"), undefined);
  assert.equal(isProseHeading("Acknowledgements"), false);
  assert.equal(isProseHeading("Agradecimientos"), false);
  assert.equal(isProseHeading("Appendix A. Methods of the fit"), false);
  assert.equal(isProseHeading("Fatigue of bonded joints"), true);
});

const project = (record: unknown) => {
  const root = mkdtempSync(join(tmpdir(), "voice-"));
  if (record !== undefined) {
    mkdirSync(dirname(voicePath(root)), { recursive: true });
    writeFileSync(voicePath(root), typeof record === "string" ? record : JSON.stringify(record));
  }
  return root;
};

test("the voice read is the one the person saved, and a manuscript's own takes its place", () => {
  const root = project({
    kind: "voice",
    version: 3,
    text: " Short sentences. ",
    sections: { methods: "Past tense, passive.", results: "  ", other: "ignored" },
    manuscripts: { "paper/main.tex": { text: "First person.", sections: {} }, "b.tex": {} },
  });
  try {
    assert.deepEqual(readVoiceText(root), {
      version: 3,
      text: "Short sentences.",
      sections: { methods: "Past tense, passive." },
    });
    assert.deepEqual(readVoiceText(root, "paper/main.tex"), {
      version: 3,
      text: "First person.",
      sections: {},
    });
    // A manuscript with nothing of its own has the project's.
    assert.equal(readVoiceText(root, "b.tex")?.text, "Short sentences.");
    assert.equal(readVoiceText(root, "other.tex")?.text, "Short sentences.");
    const said = renderVoice(readVoiceText(root) ?? { text: "", sections: {} });
    assert.ok(said.startsWith(VOICE_RULE));
    assert.match(said, /Whole text:\nShort sentences\.\n\nMethods:\nPast tense, passive\.$/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("no file, a file that is not a voice, and a voice nobody wrote are no voice", () => {
  for (const record of [undefined, "{ not json", { kind: "other", text: "x" }, { kind: "voice" }]) {
    const root = project(record);
    try {
      assert.equal(readVoiceText(root), undefined);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("the writer is given the voice after its brief, and no other helper is", async () => {
  const root = project({ kind: "voice", version: 1, text: "Short sentences.", sections: {} });
  try {
    const briefs: string[] = [];
    const runtime = {
      launch: async (request: { brief: string }) => {
        briefs.push(request.brief);
        return { runId: `R-${briefs.length}` };
      },
    };
    const service = new DelegationService(runtime as never, {
      ceiling: "medium",
      artifactDir: root,
    });
    const ask = (posture: string) =>
      service.delegate({
        posture,
        brief: "Draft the methods.",
        thinking: "low",
        context: "fresh",
        background: true,
        cwd: root,
      } as never);
    await ask("writer");
    await ask("scout");
    assert.equal(briefs[0], `Draft the methods.\n\n${VOICE_RULE}\n\nWhole text:\nShort sentences.`);
    assert.equal(briefs[1], "Draft the methods.");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
