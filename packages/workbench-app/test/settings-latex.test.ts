import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  confirmOf,
  failureOf,
  fetchingOf,
  latexPageOf,
  lookedAgain,
  megabytes,
} from "../src/renderer/views/settings/latex-model.ts";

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

// ---- the managed Tectonic: confirm, fetching, failed, offline, managed (M0) ----------------------------------------------

const release = { version: "0.17.0", host: "github.com", bytes: 10151914, programBytes: 26401904 };
const managedBase = {
  installed: false,
  inUse: false,
  keptIn: "/home/ada/.kinquiria/tools/tectonic",
  cacheDir: "/home/ada/.kinquiria/tools/tectonic/cache",
  release,
};
const nothing = { engines: [], drivers: [], bibliography: [] };

describe("sizes", () => {
  it("are decimal megabytes, whole, never zero for something, and gigabytes from a thousand of them", () => {
    assert.equal(megabytes(10151914), "10 MB");
    assert.equal(megabytes(26401904), "26 MB");
    assert.equal(megabytes(0), "0 MB");
    assert.equal(megabytes(1), "1 MB");
    assert.equal(megabytes(499999), "1 MB");
    assert.equal(megabytes(1_500_000_000), "1.5 GB");
  });
});

describe("the choices, with the real size of the Tectonic download (#none)", () => {
  it("carries what the release says: the size to download and the program's size when it was measured", () => {
    const page = latexPageOf({ ...nothing, managed: managedBase });
    assert.equal(page.state, "none");
    if (page.state !== "none") return;
    assert.deepEqual(page.tectonic, { download: "10 MB", onDisk: "26 MB" });
  });

  it("does not make up the size on disk for a platform where nobody measured the program", () => {
    const { programBytes: _, ...bare } = release;
    const page = latexPageOf({ ...nothing, managed: { ...managedBase, release: bare } });
    assert.deepEqual(page.state === "none" && page.tectonic, {
      download: "10 MB",
      onDisk: undefined,
    });
  });

  it("offers nothing to set up when the release has no build for this computer", () => {
    const { release: _, ...without } = managedBase;
    assert.deepEqual(latexPageOf({ ...nothing, managed: without }), { state: "none" });
  });
});

describe("the confirmation (#confirm)", () => {
  it("says from where, how large, how big on disk, and where it is kept: the real values", () => {
    const sure = confirmOf({ ...nothing, managed: managedBase });
    assert.deepEqual(sure, {
      from: "github.com",
      download: "about 10 MB",
      onDisk: "about 26 MB",
      keptIn: "/home/ada/.kinquiria/tools/tectonic",
    });
  });

  it("says the size on disk is not estimated when it is not known", () => {
    const { programBytes: _, ...bare } = release;
    assert.equal(
      confirmOf({ ...nothing, managed: { ...managedBase, release: bare } })?.onDisk,
      "Not estimated",
    );
  });

  it("is nothing when there is nothing to download", () => {
    assert.equal(confirmOf(nothing), undefined);
  });
});

const task = (change: object) => ({
  id: "T-0001",
  kind: "managed_tool" as const,
  owner: "app" as const,
  state: "running" as const,
  tool: "tectonic" as const,
  host: "github.com",
  ...change,
});

describe("the download in progress (#fetching)", () => {
  it("shows the percent and the bytes the server counted, in megabytes", () => {
    const view = fetchingOf(task({ progress: { done: 3_858_727, total: 10_151_914 } }));
    assert.deepEqual(view, {
      percent: 38,
      text: "Downloading from github.com · 4 of 10 MB. Nothing is installed until the download is complete, so builds stay unavailable until then.",
      valueText: "38 percent, 4 of 10 MB",
    });
  });

  it("is 0 percent before the first byte, and never more than 100", () => {
    assert.equal(fetchingOf(task({})).percent, 0);
    assert.equal(fetchingOf(task({ progress: { done: 20, total: 10 } })).percent, 100);
  });
});

describe("a download that ended badly (#failed, #offline)", () => {
  it("is offline when the server says the host could not be reached at all", () => {
    assert.deepEqual(
      failureOf(
        task({ state: "failed", offline: true, error: "The application cannot reach github.com." }),
      ),
      { kind: "offline", host: "github.com" },
    );
  });

  it("is a failure with the reason the server gave, otherwise", () => {
    assert.deepEqual(
      failureOf(
        task({ state: "failed", error: "The connection to github.com closed after 4 of 10 MB." }),
      ),
      { kind: "failed", reason: "The connection to github.com closed after 4 of 10 MB." },
    );
    assert.equal(
      failureOf(task({ state: "failed" })).kind === "failed" &&
        (failureOf(task({ state: "failed" })) as { reason: string }).reason,
      "The download failed.",
    );
  });
});

describe("Tectonic kept by the application (#managed)", () => {
  const installed = {
    ...nothing,
    drivers: [],
    distribution: { name: "Tectonic" as const },
    route: { tool: "tectonic", path: "/home/ada/.kinquiria/tools/tectonic/bin/tectonic" },
    managed: {
      ...managedBase,
      installed: true,
      inUse: true,
      version: "0.17.0",
      path: "/home/ada/.kinquiria/tools/tectonic/bin/tectonic",
      programBytes: 26401904,
      cacheBytes: 42915419,
    },
  };

  it("names the version, where it is kept, the program and the cache", () => {
    const page = latexPageOf(installed);
    assert.deepEqual(page, {
      state: "managed",
      title: "Tectonic 0.17.0",
      version: "0.17.0",
      keptIn: "/home/ada/.kinquiria/tools/tectonic",
      program: "26 MB",
      cache: "43 MB",
    });
  });

  it("does not claim a version the tool did not state", () => {
    const { version: _, ...bare } = installed.managed;
    const page = latexPageOf({ ...installed, managed: bare });
    assert.equal(page.state === "managed" && page.title, "Tectonic");
    assert.equal(page.state === "managed" && page.version, "Not stated");
  });

  it("is not the page when an environment found on the computer wins: that is #found", () => {
    const page = latexPageOf({
      engines: [tool("pdflatex")],
      drivers: [],
      bibliography: [],
      route: { tool: "pdflatex", path: "/usr/bin/pdflatex" },
      managed: { ...installed.managed, inUse: false },
    });
    assert.equal(page.state, "found");
  });
});
