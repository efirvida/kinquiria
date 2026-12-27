import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { fullTextAddresses, matchProfile } from "@kinquiria/discovery";
import {
  loadPublisherProfiles,
  PROFILE_FIELDS,
  projectProfilesDir,
  shippedProfilesDir,
  validateProfile,
} from "./publisher-profiles.js";

const MINIMAL = `id: demo
name: Demo
doiPrefixes: ["10.9999"]
`;
let base: string;
const dirs = () => ({
  shipped: join(base, "shipped"),
  user: join(base, "user"),
  project: join(base, "project"),
});
const put = (dir: string, file: string, text: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, file), text);
};
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "profiles-"));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe("validateProfile", () => {
  it("takes the minimum: id, name and one matcher; version is 1 and verified null by default", () => {
    assert.deepEqual(validateProfile({ id: "demo", name: "Demo", hosts: ["a.example"] }), {
      id: "demo",
      name: "Demo",
      version: 1,
      verified: null,
      hosts: ["a.example"],
    });
  });

  const bad: [string, unknown, RegExp][] = [
    ["not a mapping", [], /mapping/],
    ["no id", { name: "x", hosts: ["a.example"] }, /id/],
    ["a bad id", { id: "Has Space", name: "x", hosts: ["a.example"] }, /id/],
    ["no name", { id: "x", hosts: ["a.example"] }, /name/],
    ["no matcher", { id: "x", name: "x" }, /doiPrefixes or hosts/],
    ["an empty matcher", { id: "x", name: "x", hosts: [] }, /doiPrefixes or hosts/],
    ["an unknown field", { id: "x", name: "x", hosts: ["a.example"], proxy: "p" }, /proxy/],
    ["a bad DOI prefix", { id: "x", name: "x", doiPrefixes: ["doi:10.1/x"] }, /doiPrefixes/],
    ["a host with a scheme", { id: "x", name: "x", hosts: ["https://a.example"] }, /hosts/],
    ["a bad version", { id: "x", name: "x", hosts: ["a.example"], version: 0 }, /version/],
    [
      "a bad verified",
      { id: "x", name: "x", hosts: ["a.example"], verified: "yesterday" },
      /verified/,
    ],
    [
      "an id regex with no group",
      { id: "x", name: "x", hosts: ["a.example"], ids: { pii: "/pii/S" } },
      /ids\.pii/,
    ],
    [
      "an id regex that does not compile",
      { id: "x", name: "x", hosts: ["a.example"], ids: { pii: "(" } },
      /ids\.pii/,
    ],
    [
      "a plain http address",
      {
        id: "x",
        name: "x",
        hosts: ["a.example"],
        fullText: [{ url: "http://a.example/{doi}", expect: "pdf" }],
      },
      /https/,
    ],
    [
      "a placeholder nothing defines",
      {
        id: "x",
        name: "x",
        hosts: ["a.example"],
        fullText: [{ url: "https://a.example/{pii}", expect: "pdf" }],
      },
      /\{pii\}/,
    ],
    [
      "an unknown expect",
      {
        id: "x",
        name: "x",
        hosts: ["a.example"],
        fullText: [{ url: "https://a.example/{doi}", expect: "html" }],
      },
      /expect/,
    ],
    [
      "a bad interval",
      { id: "x", name: "x", hosts: ["a.example"], minIntervalMs: -1 },
      /minIntervalMs/,
    ],
    ["a bad timeout", { id: "x", name: "x", hosts: ["a.example"], timeoutMs: "slow" }, /timeoutMs/],
    ["a non-boolean checks", { id: "x", name: "x", hosts: ["a.example"], checks: "yes" }, /checks/],
  ];
  for (const [name, value, reason] of bad)
    it(`refuses ${name}`, () => assert.throws(() => validateProfile(value), reason));

  it("accepts every field, with a `*.domain` host and ids used by a template", () => {
    const profile = validateProfile({
      id: "full",
      name: "Full",
      version: 3,
      verified: "2026-12-10",
      doiPrefixes: ["10.1016"],
      hosts: ["www.a.example", "*.b.example"],
      ids: { pii: "/pii/(S[0-9A-Z]+)" },
      fullText: [{ url: "https://www.a.example/{pii}/{doi}", expect: "pdf" }],
      checks: true,
      minIntervalMs: 15000,
      timeoutMs: 60000,
    });
    assert.equal(profile.version, 3);
    assert.equal(profile.verified, "2026-12-10");
  });

  it("the schema file lists the same fields as the validator", () => {
    const schema = JSON.parse(
      readFileSync(
        join(shippedProfilesDir(), "..", "schemas", "publisher-profile.schema.json"),
        "utf8",
      ),
    );
    assert.deepEqual(Object.keys(schema.properties).sort(), [...PROFILE_FIELDS].sort());
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual([...schema.required].sort(), ["id", "name"]);
  });
});

describe("loadPublisherProfiles", () => {
  it("reads the three folders; a missing folder is not a problem", () => {
    put(dirs().shipped, "a.yaml", MINIMAL.replace("demo", "shipped-one"));
    put(dirs().user, "b.yaml", MINIMAL.replace("demo", "user-one").replace("9999", "9998"));
    const found = loadPublisherProfiles(dirs());
    assert.deepEqual(found.problems, []);
    assert.deepEqual(
      found.profiles.map((p) => [p.id, p.origin]),
      [
        ["user-one", "user"],
        ["shipped-one", "shipped"],
      ],
    );
  });

  it("precedence by id is project, then user, then shipped; the order is the matching order", () => {
    put(dirs().shipped, "a.yaml", `${MINIMAL}version: 1\n`);
    put(dirs().shipped, "z.yaml", MINIMAL.replace("demo", "other").replace("9999", "9997"));
    put(dirs().user, "a.yaml", `${MINIMAL}version: 2\n`);
    put(dirs().project, "a.yaml", `${MINIMAL}version: 3\n`);
    const found = loadPublisherProfiles(dirs());
    assert.deepEqual(
      found.profiles.map((p) => [p.id, p.origin, p.version]),
      [
        ["demo", "project", 3],
        ["other", "shipped", 1],
      ],
    );
    assert.equal(matchProfile(found.profiles, { doi: "10.9999/x" })?.origin, "project");
  });

  it("an invalid file is reported with its path and reason, ignored, and never disables the shipped profile", () => {
    put(dirs().shipped, "a.yaml", MINIMAL);
    put(dirs().project, "broken.yaml", "id: demo\nname: Demo\nversion: 0\nhosts: [a.example]\n");
    put(dirs().user, "notyaml.yaml", "id: [unclosed\n");
    put(dirs().user, "ok.yaml", MINIMAL.replace("demo", "fine").replace("9999", "9996"));
    const found = loadPublisherProfiles(dirs());
    assert.deepEqual(
      found.profiles.map((p) => [p.id, p.origin]),
      [
        ["fine", "user"],
        ["demo", "shipped"],
      ],
    );
    assert.equal(found.problems.length, 2);
    const byPath = new Map(found.problems.map((p) => [p.path, p.reason]));
    assert.match(byPath.get(join(dirs().project, "broken.yaml")) ?? "", /version/);
    assert.ok(byPath.has(join(dirs().user, "notyaml.yaml")));
  });

  it("two files of one folder with the same id: the first by file name serves, the other is reported", () => {
    put(dirs().user, "a.yaml", `${MINIMAL}version: 1\n`);
    put(dirs().user, "b.yaml", `${MINIMAL}version: 2\n`);
    const found = loadPublisherProfiles(dirs());
    assert.equal(found.profiles.length, 1);
    assert.equal(found.profiles[0]?.version, 1);
    assert.match(found.problems[0]?.reason ?? "", /demo/);
  });

  it("only .yaml and .yml files are read", () => {
    put(dirs().user, "notes.txt", "id: x");
    put(dirs().user, "a.yml", MINIMAL);
    assert.equal(loadPublisherProfiles(dirs()).profiles.length, 1);
  });

  it("the project folder is under the application folder of the layout", () => {
    assert.match(
      projectProfilesDir("/p"),
      /^[\\/]p[\\/]\.(kinquiria|workbench)[\\/]publisher-profiles$/,
    );
  });
});

/** One synthetic work per shipped profile: its DOI, the page its DOI lands on, and the addresses it must give. */
const FIXTURES: Record<
  string,
  { doi: string; landing: string; host: string; addresses: string[]; checks: boolean }
> = {
  "elsevier-sciencedirect": {
    doi: "10.1016/j.jweia.2020.104321",
    landing: "https://www.sciencedirect.com/science/article/pii/S0167610520300123",
    host: "www.sciencedirect.com",
    addresses: [
      "https://www.sciencedirect.com/science/article/pii/S0167610520300123/pdfft?isDTMRedirect=true&download=true",
    ],
    checks: true,
  },
  wiley: {
    doi: "10.1002/we.2540",
    landing: "https://onlinelibrary.wiley.com/doi/10.1002/we.2540",
    host: "onlinelibrary.wiley.com",
    addresses: ["https://onlinelibrary.wiley.com/doi/pdfdirect/10.1002/we.2540?download=true"],
    checks: true,
  },
  asme: {
    doi: "10.1115/1.4047021",
    landing: "https://asmedigitalcollection.asme.org/article.aspx?articleid=1234",
    host: "asmedigitalcollection.asme.org",
    addresses: [],
    checks: true,
  },
  ieee: {
    doi: "10.1109/TSTE.2019.2900001",
    landing: "https://ieeexplore.ieee.org/document/8629001",
    host: "ieeexplore.ieee.org",
    addresses: ["https://ieeexplore.ieee.org/stampPDF/getPDF.jsp?tp=&arnumber=8629001"],
    checks: false,
  },
  ssrn: {
    doi: "10.2139/ssrn.3456789",
    landing: "https://papers.ssrn.com/sol3/papers.cfm?abstract_id=3456789",
    host: "papers.ssrn.com",
    addresses: ["https://papers.ssrn.com/sol3/Delivery.cfm?abstractid=3456789&mirid=1&type=2"],
    checks: true,
  },
  copernicus: {
    doi: "10.5194/wes-11-2053-2026",
    landing: "https://wes.copernicus.org/articles/11/2053/2026/",
    host: "wes.copernicus.org",
    addresses: [],
    checks: false,
  },
};

describe("the shipped profiles (ADR-0070 decision 7)", () => {
  const shipped = loadPublisherProfiles({ shipped: shippedProfilesDir() });
  it("all validate, are the six of the ADR, and only the ones checked live say verified", () => {
    assert.deepEqual(shipped.problems, []);
    assert.deepEqual(shipped.profiles.map((p) => p.id).sort(), Object.keys(FIXTURES).sort());
    // Verified live on 2026-12-09: Wiley stored through /doi/pdfdirect/, ASME and Copernicus through their own pages.
    // The others had no open article to test them with (ADR-0070 d.7): they stay unverified until a live run says so.
    const verifiedLive: Record<string, string> = {
      wiley: "2026-12-09",
      asme: "2026-12-09",
      copernicus: "2026-12-09",
    };
    for (const profile of shipped.profiles) {
      assert.equal(profile.origin, "shipped");
      assert.equal(profile.verified, verifiedLive[profile.id] ?? null, profile.id);
    }
  });
  for (const [id, fixture] of Object.entries(FIXTURES)) {
    it(`${id}: matches its DOI and its landing host, and expands the expected addresses`, () => {
      const profile = shipped.profiles.find((p) => p.id === id);
      assert.ok(profile, id);
      assert.equal(matchProfile(shipped.profiles, { doi: fixture.doi })?.id, id);
      assert.equal(matchProfile(shipped.profiles, { host: fixture.host })?.id, id);
      assert.deepEqual(
        fullTextAddresses(profile, { doi: fixture.doi, landingUrl: fixture.landing }).map(
          (a) => a.url,
        ),
        fixture.addresses,
      );
      assert.equal(profile.checks === true, fixture.checks);
    });
  }
  it("the pace and time each site needs", () => {
    const get = (id: string) => shipped.profiles.find((p) => p.id === id);
    assert.equal(get("asme")?.minIntervalMs, 15000);
    assert.equal(get("copernicus")?.timeoutMs, 60000);
    assert.equal(get("copernicus")?.checks, undefined);
  });
  it("Wiley's subdomains are its site; no address is built from the DOI of another publisher", () => {
    const wiley = shipped.profiles.find((p) => p.id === "wiley");
    assert.deepEqual(wiley?.doiPrefixes, ["10.1002", "10.1111"]);
    assert.ok(wiley?.hosts?.includes("onlinelibrary.wiley.com"));
    const elsevier = shipped.profiles.find((p) => p.id === "elsevier-sciencedirect");
    assert.deepEqual(elsevier?.hosts, [
      "www.sciencedirect.com",
      "pdf.sciencedirectassets.com",
      "linkinghub.elsevier.com",
    ]);
  });
  it("the package ships the folder", () => {
    const pkg = JSON.parse(
      readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "package.json"), "utf8"),
    );
    assert.ok(pkg.files.includes("publisher-profiles"));
  });
});
