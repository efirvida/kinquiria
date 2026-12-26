import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { latexOf, ownLatexOf } from "../src/renderer/views/settings/latex-model.ts";

const tool = (name: string, folder = "/usr/bin") => ({ name, path: `${folder}/${name}` });
const none = { engines: [], drivers: [], bibliography: [] };

describe("the LaTeX Settings › Writing shows, from what manuscript.toolchain reports", () => {
  it("is none when a build has no route: a bibliography tool alone builds nothing", () => {
    assert.deepEqual(latexOf(none), { state: "none" });
    assert.deepEqual(latexOf({ ...none, bibliography: [tool("bibtex")] }), { state: "none" });
  });

  it("is the person's own, with its name, its folder and the programs it has", () => {
    const own = latexOf({
      engines: [tool("pdflatex"), tool("xelatex")],
      drivers: [tool("latexmk")],
      bibliography: [tool("bibtex")],
      distribution: { name: "TeX Live", year: 2026 },
      route: tool("latexmk") as never,
    });
    assert.equal(own.state, "found");
    if (own.state !== "found") return;
    assert.deepEqual([own.name, own.at, own.whole], ["TeX Live 2026", "/usr/bin", false]);
    assert.deepEqual([...own.has].sort(), ["bibtex", "latexmk", "pdflatex", "xelatex"]);
  });

  it("does not guess a distribution no tool stated", () => {
    const own = latexOf({
      ...none,
      engines: [tool("pdflatex", "C:\\texlive\\bin")],
      route: { tool: "pdflatex", path: "C:\\texlive\\bin\\pdflatex.exe" },
    });
    assert.ok(own.state === "found" && !("name" in own));
    assert.equal(own.at, "C:\\texlive\\bin");
  });

  it("is still known when the person chose Tectonic over it", () => {
    const report = {
      engines: [tool("pdflatex")],
      drivers: [tool("latexmk")],
      bibliography: [tool("bibtex")],
      own: { name: "TeX Live", year: 2026 } as const,
      distribution: { name: "Tectonic" } as const,
      route: { tool: "tectonic", path: "/app/tectonic" },
      managed: { installed: true, inUse: true, keptIn: "/app", cacheDir: "/app/cache" },
    };
    assert.equal(latexOf(report).state, "managed");
    const own = ownLatexOf(report);
    assert.deepEqual([own?.name, own?.at, own?.whole], ["TeX Live 2026", "/usr/bin", false]);
  });

  it("knows a Tectonic of the person's own does the whole build", () => {
    const own = latexOf({
      ...none,
      drivers: [tool("tectonic")],
      route: { tool: "tectonic", path: "/usr/bin/tectonic" },
    });
    assert.ok(own.state === "found" && own.whole);
  });
});
