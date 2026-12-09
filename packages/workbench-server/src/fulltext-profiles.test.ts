import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { profilesFor } from "./fulltext.js";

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
