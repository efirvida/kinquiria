import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { GENERATED_MARK } from "./bibliography.js";
import type { Harness } from "./test-support.js";
import { withHarness } from "./test-support.js";

/**
 * A latexmk that is a shell script: it copies the `refs.bib` it finds beside the manuscript to `seen-refs.bib` in the
 * output folder (so the test sees what existed when the tool ran), writes a PDF, and exits with $FAKE_EXIT.
 */
async function fakeLatexmk(): Promise<string> {
  const bin = await mkdtemp(join(tmpdir(), "wb-fake-bin-"));
  const script = join(bin, "latexmk");
  await writeFile(
    script,
    `#!/bin/sh
PATH=/usr/bin:/bin
for a in "$@"; do case "$a" in -outdir=*) out="\${a#-outdir=}";; esac; done
mkdir -p "$out"
if [ -f refs.bib ]; then cp refs.bib "$out/seen-refs.bib"; else echo "no refs.bib" > "$out/seen-refs.bib"; fi
printf '%%PDF-1.5\\n' > "$out/main.pdf"
exit "\${FAKE_EXIT:-0}"
`,
  );
  await chmod(script, 0o755);
  return bin;
}

const MAIN = (h: Harness) => join(h.fixture.projectDir, h.fixture.manuscript);
const REFS = (h: Harness) => join(h.fixture.projectDir, "manuscript", "refs.bib");
const SEEN = (h: Harness) =>
  layoutPath(h.fixture.projectDir, "build", "manuscript", "main", "seen-refs.bib");

async function withBuild(
  run: (h: Harness) => Promise<void>,
  env: Record<string, string | undefined> = {},
) {
  const bin = await fakeLatexmk();
  return withHarness(run, { env: { PATH: bin, ...env } });
}

const THESIS_ADAPTIVE = [
  "@article{adaptive,",
  "  author = {Lovelace, Ada},",
  "  title = {Adaptive mesh refinement for wave propagation},",
  "  year = {2019},",
  "  journal = {Journal of Meshes},",
  "  doi = {10.5555/thesis.1}",
  "}",
].join("\n");

test("rows of library.sources carry one citation key each, unique across libraries and stored in the project", () =>
  withHarness(async (h) => {
    const { rows } = await h.call("library.sources", { limit: 100 });
    assert.equal(rows.length, 18);
    const keys = rows.map((row) => row.citeKey.toLowerCase());
    assert.equal(new Set(keys).size, 18);
    const byRef = new Map(rows.map((row) => [row.qualifiedRef, row.citeKey]));
    // The fixture's .bib keys, as imported; the same source id in two libraries has two keys.
    assert.equal(byRef.get("thesis:S-0001"), "adaptive");
    assert.equal(byRef.get("lab-shared:S-0001"), "lab1");
    assert.equal(byRef.get("thesis:S-0002"), "galerkin");
    // The same rows again, and a request for one library, give the same keys.
    const again = await h.call("library.sources", { libraryId: "lab-shared" });
    for (const row of again.rows) assert.equal(row.citeKey, byRef.get(row.qualifiedRef));
    const stored = JSON.parse(
      readFileSync(layoutPath(h.fixture.projectDir, "citationKeys"), "utf8"),
    ) as { keys: Record<string, { key: string }> };
    assert.equal(stored.keys["thesis:S-0001"]?.key, "adaptive");
    assert.equal(Object.keys(stored.keys).length, 18);
  }));

test("library.sources finds a source by a part of its citation key, as it does by title and author words", () =>
  withHarness(async (h) => {
    const { rows } = await h.call("library.sources", { limit: 100 });
    const byRef = new Map(rows.map((row) => [row.qualifiedRef, row.citeKey]));
    const prefix = await h.call("library.sources", { filter: "adapt", limit: 8 });
    assert.ok(prefix.rows.some((row) => row.qualifiedRef === "thesis:S-0001"));
    // A key that no title or author word contains: only the key can match it.
    const lab = await h.call("library.sources", { filter: "lab1", limit: 8 });
    assert.deepEqual(
      lab.rows.map((row) => row.qualifiedRef),
      ["lab-shared:S-0001"],
    );
    assert.equal(byRef.get("lab-shared:S-0001"), "lab1");
    // Title words still work, and a key part matching nothing finds nothing.
    assert.ok((await h.call("library.sources", { filter: "mesh", limit: 8 })).rows.length > 0);
    assert.equal((await h.call("library.sources", { filter: "zzqq", limit: 8 })).total, 0);
  }));

test(
  "the build writes refs.bib before the tool runs: the cited sources only, from two libraries, keyed by citation key",
  { skip: process.platform === "win32" && "the stand-in program is a script of the shell" },
  () =>
    withBuild(async (h) => {
      writeFileSync(
        MAIN(h),
        "\\documentclass{article}\\begin{document}\\cite{adaptive,lab1}\\citep[p.~2]{ghost}\\end{document}\n",
      );
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(result.status, "built");
      if (result.status !== "built") return;
      assert.deepEqual(result.unresolvedCitations, [
        { key: "ghost", file: "manuscript/main.tex", line: 1 },
      ]);
      assert.equal(result.bibliographyNotes, undefined);
      const bib = readFileSync(REFS(h), "utf8");
      assert.equal(
        bib,
        `${GENERATED_MARK}\n\n${THESIS_ADAPTIVE}\n\n${[
          "@article{lab1,",
          "  author = {Lovelace, Ada},",
          "  title = {Adaptive mesh refinement for wave propagation},",
          "  year = {2020},",
          "  journal = {Journal of Meshes},",
          "  doi = {10.5555/thesis.1}",
          "}",
        ].join("\n")}\n`,
      );
      // The tool saw exactly this file: it was written before it ran.
      assert.equal(readFileSync(SEEN(h), "utf8"), bib);
    }),
);

test(
  "a manuscript that names only its own .bib is told that the cited sources print as a question mark, and no key is written twice",
  { skip: process.platform === "win32" && "the stand-in program is a script of the shell" },
  () =>
    withBuild(async (h) => {
      const text = (names: string) =>
        `\\documentclass{article}\\begin{document}\\cite{adaptive,lab1}\\bibliography{${names}}\\end{document}\n`;
      writeFileSync(
        join(h.fixture.projectDir, "manuscript", "mine.bib"),
        "@article{Lab1,\n title={Mine}\n}\n",
      );
      writeFileSync(MAIN(h), text("mine"));
      const alone = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.ok(alone.status === "built");
      assert.match((alone.bibliographyNotes ?? []).join(), /does not name refs/);
      writeFileSync(MAIN(h), text("mine,refs"));
      const both = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.ok(both.status === "built");
      assert.equal(both.bibliographyNotes, undefined);
      assert.equal(readFileSync(REFS(h), "utf8"), `${GENERATED_MARK}\n\n${THESIS_ADAPTIVE}\n`);
    }),
);

test(
  "an input file's citations count, and a key typed in another case is written as typed",
  { skip: process.platform === "win32" && "the stand-in program is a script of the shell" },
  () =>
    withBuild(async (h) => {
      writeFileSync(MAIN(h), "\\input{part}\\cite{Galerkin}\n");
      writeFileSync(join(h.fixture.projectDir, "manuscript", "part.tex"), "\\textcite{spectral}\n");
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(result.status, "built");
      if (result.status !== "built") return;
      assert.equal(result.unresolvedCitations, undefined);
      const bib = readFileSync(REFS(h), "utf8");
      assert.match(bib, /@article\{spectral,/);
      assert.match(bib, /@article\{Galerkin,/);
      assert.doesNotMatch(bib, /@article\{galerkin,/);
    }),
);

test(
  "an unchanged bibliography is not written again, a changed one is",
  { skip: process.platform === "win32" && "the stand-in program is a script of the shell" },
  () =>
    withBuild(async (h) => {
      writeFileSync(MAIN(h), "\\cite{adaptive}\n");
      await h.call("manuscript.build", { path: h.fixture.manuscript });
      const old = new Date("2001-01-01T00:00:00Z");
      utimesSync(REFS(h), old, old);
      await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(statSync(REFS(h)).mtimeMs, old.getTime());
      writeFileSync(MAIN(h), "\\cite{adaptive,galerkin}\n");
      await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.notEqual(statSync(REFS(h)).mtimeMs, old.getTime());
      assert.match(readFileSync(REFS(h), "utf8"), /galerkin/);
      // No temporary file is left beside the manuscript.
      const { readdirSync } = await import("node:fs");
      assert.deepEqual(
        readdirSync(join(h.fixture.projectDir, "manuscript"))
          .filter((name) => name !== "main.tex")
          .sort(),
        ["main.pdf", "refs.bib"],
      );
    }),
);

test(
  "a refs.bib the application did not generate is never written over: nothing changes, the build runs, the result says so",
  { skip: process.platform === "win32" && "the stand-in program is a script of the shell" },
  () =>
    withBuild(async (h) => {
      const own = "@article{adaptive2019,\n  title = {The owner's own entry},\n}\n% mine\r\n";
      writeFileSync(REFS(h), own);
      writeFileSync(MAIN(h), "\\cite{adaptive,ghost}\\bibliography{refs}\n");
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(result.status, "built");
      if (result.status !== "built") return;
      assert.equal(readFileSync(REFS(h), "utf8"), own);
      assert.equal(readFileSync(SEEN(h), "utf8"), own);
      assert.equal(result.bibliographyNotes?.length, 1);
      assert.match(
        result.bibliographyNotes?.[0] ?? "",
        /refs\.bib that the application did not generate/,
      );
      assert.deepEqual(result.unresolvedCitations, [
        { key: "ghost", file: "manuscript/main.tex", line: 1 },
      ]);
    }),
);

test("a refs.bib that only mentions the mark later is still foreign", () =>
  withBuild(async (h) => {
    const own = `\n${GENERATED_MARK}\n@misc{x,}\n`;
    writeFileSync(REFS(h), own);
    writeFileSync(MAIN(h), "\\cite{adaptive}\n");
    await h.call("manuscript.build", { path: h.fixture.manuscript });
    assert.equal(readFileSync(REFS(h), "utf8"), own);
  }));

test(
  "a refs.bib that the person wrote is their list: what it holds is not missing, and nothing is said of it",
  { skip: process.platform === "win32" && "the stand-in program is a script of the shell" },
  () =>
    withBuild(async (h) => {
      writeFileSync(REFS(h), "@article{smith2019, title = {Mine}}\n");
      writeFileSync(MAIN(h), "\\cite{smith2019}\\cite{ghost}\n\\bibliography{refs}\n");
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.deepEqual(
        "unresolvedCitations" in result && result.unresolvedCitations?.map(({ key }) => key),
        ["ghost"],
      );
    }),
);

test(
  "a manuscript that cites nothing gets no refs.bib, and one already generated is brought up to date",
  { skip: process.platform === "win32" && "the stand-in program is a script of the shell" },
  () =>
    withBuild(async (h) => {
      writeFileSync(MAIN(h), "\\documentclass{article}\n");
      await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(existsSync(REFS(h)), false);
      writeFileSync(MAIN(h), "\\cite{adaptive}\n");
      await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(existsSync(REFS(h)), true);
      writeFileSync(MAIN(h), "\\documentclass{article}\n");
      await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(readFileSync(REFS(h), "utf8"), `${GENERATED_MARK}\n`);
    }),
);

test(
  "\\addbibresource{refs.bib} or \\bibliography{refs} with no citation writes the marked, empty refs.bib; another name, a comment or a foreign file does not",
  { skip: process.platform === "win32" && "the stand-in program is a script of the shell" },
  () =>
    withBuild(async (h) => {
      const run = async (text: string) => {
        rmSync(REFS(h), { force: true });
        writeFileSync(MAIN(h), text);
        await h.call("manuscript.build", { path: h.fixture.manuscript });
      };
      await run("\\addbibresource{refs.bib}\n");
      assert.equal(readFileSync(REFS(h), "utf8"), `${GENERATED_MARK}\n`);
      await run("\\addbibresource[location=local]{refs.bib}\n");
      assert.equal(readFileSync(REFS(h), "utf8"), `${GENERATED_MARK}\n`);
      await run("\\bibliography{other,refs}\n");
      assert.equal(readFileSync(REFS(h), "utf8"), `${GENERATED_MARK}\n`);
      await run("\\bibliography{other}\n% \\bibliography{refs}\n");
      assert.equal(existsSync(REFS(h)), false);
      writeFileSync(REFS(h), "% mine\n");
      writeFileSync(MAIN(h), "\\bibliography{refs}\n");
      await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(readFileSync(REFS(h), "utf8"), "% mine\n");
    }),
);

test(
  "\\nocite{*} writes every source of the project's libraries, each under its own key",
  { skip: process.platform === "win32" && "the stand-in program is a script of the shell" },
  () =>
    withBuild(async (h) => {
      writeFileSync(MAIN(h), "\\nocite{*}\n");
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(result.status, "built");
      const bib = readFileSync(REFS(h), "utf8");
      const keys = [...bib.matchAll(/^@\w+\{([^,]+),/gm)].map((m) => m[1]);
      assert.equal(keys.length, 18);
      assert.equal(new Set(keys.map((k) => k?.toLowerCase())).size, 18);
    }),
);

test(
  "a failed build still names the unresolved keys and the blocking refs.bib",
  { skip: process.platform === "win32" && "the stand-in program is a script of the shell" },
  () =>
    withBuild(
      async (h) => {
        writeFileSync(REFS(h), "% mine\n");
        writeFileSync(MAIN(h), "\\cite{ghost}\n");
        const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
        assert.equal(result.status, "failed");
        if (result.status !== "failed") return;
        assert.deepEqual(result.unresolvedCitations, [
          { key: "ghost", file: "manuscript/main.tex", line: 1 },
        ]);
        assert.equal(result.bibliographyNotes?.length, 1);
      },
      { FAKE_EXIT: "1" },
    ),
);

test(
  "a missing, cyclic or outside input is reported in words, and the build still runs",
  { skip: process.platform === "win32" && "the stand-in program is a script of the shell" },
  () =>
    withBuild(async (h) => {
      writeFileSync(MAIN(h), "\\input{gone}\\input{part}\\input{../../escape}\\cite{adaptive}\n");
      writeFileSync(join(h.fixture.projectDir, "manuscript", "part.tex"), "\\input{main}\n");
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(result.status, "built");
      if (result.status !== "built") return;
      assert.deepEqual(result.bibliographyNotes, [
        "gone.tex: not found, so its citations are not read",
        "main.tex: already read (files bring each other in), so it is not read again",
        "../../escape.tex: outside the project, so it is not read",
      ]);
    }),
);

test(
  "an unresolved citation names the first file and line that cites it, also in a file brought in",
  { skip: process.platform === "win32" && "the stand-in program is a script of the shell" },
  () =>
    withBuild(async (h) => {
      writeFileSync(
        MAIN(h),
        "\\documentclass{article}\n% \\cite{hidden}\n\\begin{document}\n\\input{part}\n\\cite{adaptive,ghost}\n\\cite{ghost}\n\\end{document}\n",
      );
      writeFileSync(
        join(h.fixture.projectDir, "manuscript", "part.tex"),
        "one\n\ntwo \\cite{other}\n",
      );
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(result.status, "built");
      if (result.status !== "built") return;
      assert.deepEqual(result.unresolvedCitations, [
        { key: "ghost", file: "manuscript/main.tex", line: 5 },
        { key: "other", file: "manuscript/part.tex", line: 3 },
      ]);
    }),
);

test("a manuscript with its own .bib is left as it was brought: nothing beside it, and none of its keys is missing", () =>
  withBuild(async (h) => {
    const folder = join(h.fixture.projectDir, "manuscript");
    await writeFile(
      MAIN(h),
      "\\documentclass{article}\\begin{document}\\cite{Mine2020,nowhere}\\bibliography{references}\\end{document}",
    );
    await writeFile(join(folder, "references.bib"), "@book{mine2020,\n title = {Mine}\n}\n");
    rmSync(REFS(h), { force: true });
    const built = await h.call("manuscript.build", { path: h.fixture.manuscript });
    assert.equal(built.status, "built");
    if (built.status !== "built") return;
    assert.deepEqual(
      built.unresolvedCitations?.map(({ key }) => key),
      ["nowhere"],
    );
    assert.equal(existsSync(REFS(h)), false);
  }));

test("a list of references written by hand, or that BibTeX wrote before, has the keys it is cited by", () =>
  withBuild(async (h) => {
    const folder = join(h.fixture.projectDir, "manuscript");
    await writeFile(
      MAIN(h),
      "\\documentclass{article}\\begin{document}\\cite{hand,old,ams,gone}\\begin{thebibliography}{9}\\bibitem[A [1] b]{hand} One.\n%\\bibitem{gone}\n\\end{thebibliography}\\input{old.bbl}\\bib{ams}{article}{title={T}}\\end{document}",
    );
    await writeFile(join(folder, "old.bbl"), "\\bibitem{old} Two.\n");
    rmSync(REFS(h), { force: true });
    const built = await h.call("manuscript.build", { path: h.fixture.manuscript });
    if (built.status !== "built") assert.fail(built.status);
    assert.deepEqual(
      built.unresolvedCitations?.map(({ key }) => key),
      ["gone"],
    );
    assert.equal(existsSync(REFS(h)), false);
  }));
