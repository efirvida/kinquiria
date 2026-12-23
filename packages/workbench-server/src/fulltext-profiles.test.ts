import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { profilesFor, rulesFor } from "./fulltext.js";

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "fulltext-profiles-"));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const put = (dir: string, file: string, text: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, file), text);
};
const PROFILE = (id: string, extra = "") =>
  `id: ${id}\nname: ${id}\ndoiPrefixes: ["10.9999"]\n${extra}`;

test("a pass reads the shipped profiles, the person's beside the credentials, and the project's", () => {
  const project = join(base, "project");
  const appData = join(base, "app");
  put(join(appData, "publisher-profiles"), "mine.yaml", PROFILE("mine"));
  put(layoutPath(project, "applicationFolder", "publisher-profiles"), "ours.yaml", PROFILE("ours"));
  const problems: string[] = [];
  const { profiles } = profilesFor({
    projectDir: project,
    credentialsPath: join(appData, "credentials.json"),
    report: (problem) => problems.push(problem.path),
  });
  const origins = Object.fromEntries(profiles.map((p) => [p.id, p.origin]));
  assert.equal(origins.ours, "project");
  assert.equal(origins.mine, "user");
  assert.equal(origins["elsevier-sciencedirect"], "shipped");
  assert.deepEqual(problems, []);
});

test("an invalid file is reported once with its path and the shipped profiles stay", () => {
  const project = join(base, "project");
  const folder = layoutPath(project, "applicationFolder", "publisher-profiles");
  put(folder, "wiley.yaml", PROFILE("wiley", "version: 0\n"));
  const reported: { path: string; reason: string }[] = [];
  const { profiles } = profilesFor({
    projectDir: project,
    credentialsPath: join(base, "app", "credentials.json"),
    report: (problem) => reported.push(problem),
  });
  assert.deepEqual(
    reported.map((r) => r.path),
    [join(folder, "wiley.yaml")],
  );
  assert.match(reported[0]?.reason ?? "", /version/);
  assert.equal(profiles.find((p) => p.id === "wiley")?.origin, "shipped");
});

test("Settings lists the person's own files, good or not, and only counts the included ones", () => {
  const project = join(base, "project");
  const appData = join(base, "app");
  const mine = join(appData, "publisher-profiles");
  const ours = layoutPath(project, "applicationFolder", "publisher-profiles");
  put(mine, "mine.yaml", PROFILE("mine"));
  put(ours, "bad.yaml", PROFILE("bad", "version: 0\n"));
  const rules = rulesFor({
    projectDir: project,
    credentialsPath: join(appData, "credentials.json"),
  });
  assert.equal(rules.folder, mine);
  assert.ok(rules.included > 0);
  assert.deepEqual(rules.own, [
    { path: join(mine, "mine.yaml"), name: "mine", scope: "everywhere" },
    {
      path: join(ours, "bad.yaml"),
      problem: "version must be a whole number from 1",
      scope: "project",
    },
  ]);
});
