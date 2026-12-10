/**
 * Grammar and spelling (settings-latex.html, `g=` states): the page's words and numbers come from what
 * `manuscript.ltex.status` measured and from the task that fetches LTeX+, never from the mockup's samples.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  grammarConfirmOf,
  grammarFetchingOf,
  grammarPageOf,
  type LtexStatus,
  languageFamilies,
} from "../src/renderer/views/settings/grammar-model.ts";
import { failureOf, fetchingOf } from "../src/renderer/views/settings/latex-model.ts";

const release = {
  version: "19.0.0",
  host: "github.com",
  bytes: 321_007_604,
  programBytes: 353_924_495,
};
const none: LtexStatus = {
  installed: false,
  keptIn: "/home/ada/.kinquiria/tools/ltex-plus",
  release,
};
const there: LtexStatus = {
  installed: true,
  version: "19.0.0",
  path: "/home/ada/.kinquiria/tools/ltex-plus/ltex-ls-plus-19.0.0/bin/ltex-ls-plus",
  diskBytes: 353_900_000,
  keptIn: none.keptIn,
  languages: [
    { code: "en-US", name: "English (US)" },
    { code: "en-GB", name: "English (UK)" },
    { code: "es", name: "Spanish" },
    { code: "de-DE", name: "German" },
    { code: "de-AT", name: "German (Austria)" },
  ],
  release,
};
const task = (change: object) => ({
  id: "L-0001",
  kind: "managed_tool" as const,
  owner: "app" as const,
  state: "running" as const,
  tool: "ltex-plus" as const,
  host: "github.com",
  ...change,
});

describe("the grammar section, from what manuscript.ltex.status measured", () => {
  it("is installed (g=installed) with the version, where it is kept and the size on disk, measured", () => {
    assert.deepEqual(grammarPageOf(there), {
      state: "installed",
      title: "LTeX+ 19.0.0",
      version: "19.0.0",
      keptIn: "/home/ada/.kinquiria/tools/ltex-plus",
      size: "354 MB",
      languages: there.languages ?? [],
      languageList: "English, Spanish, German",
    });
  });

  it("lists the languages the installation can check, each family once; none when the server listed none", () => {
    const { languages: _l, ...bare } = there;
    const page = grammarPageOf(bare);
    assert.equal(page.state === "installed" && page.languageList, undefined);
    assert.deepEqual(page.state === "installed" && page.languages, []);
    assert.equal(
      languageFamilies([{ name: "Portuguese (Brazil)" }, { name: "Portuguese" }]),
      "Portuguese",
    );
  });

  it("does not claim a version or a size that was not measured", () => {
    const { version: _v, diskBytes: _d, ...bare } = there;
    assert.deepEqual(grammarPageOf(bare), {
      state: "installed",
      title: "LTeX+",
      version: "Not stated",
      keptIn: none.keptIn,
      size: "Not measured",
      languages: there.languages ?? [],
      languageList: "English, Spanish, German",
    });
  });

  it("is not installed (g=none) with the real sizes of the download and on disk", () => {
    assert.deepEqual(grammarPageOf(none), {
      state: "none",
      offer: { download: "321 MB", onDisk: "354 MB" },
    });
  });

  it("does not make up the size on disk for a platform where nobody measured it", () => {
    const { programBytes: _, ...bare } = release;
    assert.deepEqual(grammarPageOf({ ...none, release: bare }), {
      state: "none",
      offer: { download: "321 MB", onDisk: undefined },
    });
  });

  it("offers nothing to set up when the release has no build for this computer", () => {
    const { release: _, ...without } = none;
    assert.deepEqual(grammarPageOf(without), { state: "none" });
  });
});

describe("the confirmation (g=confirm)", () => {
  it("says from where, how large, how big on disk, and where it is kept: the real values", () => {
    assert.deepEqual(grammarConfirmOf(none), {
      from: "github.com",
      download: "about 321 MB",
      onDisk: "about 354 MB",
      keptIn: none.keptIn,
    });
  });
  it("says the size on disk is not estimated when it is not known, and is nothing without a release", () => {
    const { programBytes: _, ...bare } = release;
    assert.equal(grammarConfirmOf({ ...none, release: bare })?.onDisk, "Not estimated");
    const { release: __, ...without } = none;
    assert.equal(grammarConfirmOf(without), undefined);
  });
});

describe("the download (g=fetching, g=failed, g=offline)", () => {
  it("counts the bytes the server counted and says manuscripts are not checked until it is done", () => {
    assert.deepEqual(
      grammarFetchingOf(task({ progress: { done: 80_000_000, total: 321_007_604 } })),
      {
        percent: 24,
        text: "Downloading from github.com · 80 of 321 MB. Nothing is installed until the download is complete, so manuscripts are not checked until then.",
        valueText: "24 percent, 80 of 321 MB",
      },
    );
  });

  it("shares the percent with the Tectonic download and differs only in the sentence that says what waits", () => {
    const running = task({ progress: { done: 5, total: 10 } });
    assert.equal(grammarFetchingOf(running).percent, fetchingOf(running).percent);
  });

  it("is told offline from failed by the same rule as Tectonic's", () => {
    assert.deepEqual(failureOf(task({ state: "failed", offline: true })), {
      kind: "offline",
      host: "github.com",
    });
    assert.deepEqual(
      failureOf(
        task({ state: "failed", error: "The connection to github.com closed after 80 of 321 MB." }),
      ),
      {
        kind: "failed",
        reason: "The connection to github.com closed after 80 of 321 MB.",
      },
    );
  });
});
