import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { latexPageOf, lookedAgain } from "../src/renderer/views/settings/latex-model.ts";

const tool = (name: string, version?: string) => ({
  name,
  path: `/usr/bin/${name}`,
  ...(version === undefined ? {} : { version }),
});
const live = { name: "TeX Live", year: 2026 } as const;

describe("the Editor and LaTeX page, from what manuscript.toolchain reports", () => {
  it("has no environment when the report has no route (#none)", () => {
    const none = { engines: [], drivers: [], bibliography: [] };
    assert.deepEqual(latexPageOf(none), { state: "none" });
    // A bibliography tool alone builds nothing.
    assert.deepEqual(latexPageOf({ ...none, bibliography: [tool("bibtex")] }), { state: "none" });
  });

  it("names the environment, where it was found and the six tools (#found)", () => {
    const page = latexPageOf({
      engines: [tool("pdflatex"), tool("xelatex"), tool("lualatex")],
      drivers: [],
      bibliography: [tool("bibtex")],
      distribution: live,
      route: { tool: "pdflatex", path: "/usr/bin/pdflatex" },
    });
    assert.equal(page.state, "found");
    if (page.state !== "found") return;
    assert.equal(page.title, "TeX Live 2026 found");
    assert.deepEqual(
      [page.environment, page.foundAt, page.installedBy, page.usedForBuilds],
      ["TeX Live 2026", "/usr/bin", "Your system", "Yes"],
    );
    assert.deepEqual(
      page.rows.map((row) => [row.name, row.found]),
      [
        ["latexmk", false],
        ["pdfLaTeX", true],
        ["XeLaTeX", true],
        ["LuaLaTeX", true],
        ["BibTeX", true],
        ["Biber", false],
      ],
    );
    assert.equal(
      page.rows[0]?.does,
      "Runs the engine and the bibliography tool as many times as a build needs",
    );
    assert.equal(page.rows[5]?.does, "Bibliography tool for biblatex");
  });

  it("says what is missing in the sentence under the table, and nothing when nothing is", () => {
    const base = {
      engines: [tool("pdflatex"), tool("xelatex"), tool("lualatex")],
      drivers: [tool("latexmk")],
      bibliography: [tool("bibtex"), tool("biber")],
      distribution: live,
      route: { tool: "latexmk", path: "/usr/bin/latexmk" },
    };
    const whole = latexPageOf(base);
    assert.equal(whole.state === "found" && whole.note, undefined);
    const mockup = latexPageOf({ ...base, drivers: [], bibliography: [tool("bibtex")] });
    assert.equal(
      mockup.state === "found" && mockup.note,
      "latexmk was not found, so a build runs the engine and BibTeX itself, in turn. Biber was not found: a document that uses biblatex with Biber cannot be built until Biber is installed.",
    );
    const noBibtex = latexPageOf({ ...base, drivers: [], bibliography: [] });
    assert.match(
      (noBibtex.state === "found" && noBibtex.note) || "",
      /^latexmk was not found, so a build runs the engine itself, in turn\./,
    );
    assert.match(
      (noBibtex.state === "found" && noBibtex.note) || "",
      /BibTeX was not found: a document with a BibTeX bibliography cannot be built until BibTeX is installed\./,
    );
    // Tectonic runs the build and fetches what it needs: nothing is said of latexmk or BibTeX.
    const tectonic = latexPageOf({
      engines: [],
      drivers: [tool("tectonic")],
      bibliography: [],
      distribution: { name: "Tectonic" },
      route: { tool: "tectonic", path: "/usr/bin/tectonic" },
    });
    assert.equal(tectonic.state === "found" && tectonic.title, "Tectonic found");
    assert.equal(tectonic.state === "found" && tectonic.note?.includes("latexmk"), false);
  });

  it("does not say a distribution that no tool stated", () => {
    const page = latexPageOf({
      engines: [tool("pdflatex")],
      drivers: [],
      bibliography: [],
      route: { tool: "pdflatex", path: "/opt/tex/bin/pdflatex" },
    });
    assert.equal(page.state === "found" && page.title, "LaTeX found");
    assert.equal(page.state === "found" && page.foundAt, "/opt/tex/bin");
    const year = latexPageOf({
      engines: [tool("pdflatex")],
      drivers: [],
      bibliography: [],
      distribution: { name: "MiKTeX" },
      route: { tool: "pdflatex", path: "/x/pdflatex" },
    });
    assert.equal(year.state === "found" && year.title, "MiKTeX found");
  });

  it("offers an engine to choose only where the engine is found", () => {
    const page = latexPageOf({
      engines: [tool("pdflatex"), tool("lualatex")],
      drivers: [],
      bibliography: [],
      route: { tool: "pdflatex", path: "/usr/bin/pdflatex" },
    });
    assert.deepEqual(
      page.state === "found" && page.engines.map((e) => [e.value, e.label, e.found]),
      [
        ["pdflatex", "pdfLaTeX", true],
        ["xelatex", "XeLaTeX", false],
        ["lualatex", "LuaLaTeX", true],
      ],
    );
  });

  it("says what Look again found, as the mockup does", () => {
    const none = latexPageOf({ engines: [], drivers: [], bibliography: [] });
    const found = latexPageOf({
      engines: [tool("pdflatex")],
      drivers: [],
      bibliography: [],
      distribution: live,
      route: { tool: "pdflatex", path: "/usr/bin/pdflatex" },
    });
    assert.equal(lookedAgain(none, none), "Looked again: no LaTeX environment found.");
    assert.equal(
      lookedAgain(found, found),
      "Looked again: TeX Live 2026 at /usr/bin is still the environment in use.",
    );
    assert.equal(
      lookedAgain(none, found),
      "Looked again: TeX Live 2026 at /usr/bin is now the environment in use.",
    );
  });
});
