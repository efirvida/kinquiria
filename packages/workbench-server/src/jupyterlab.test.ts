import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { createJupyterLab } from "./jupyterlab.js";
import { FAKE_LAB } from "./jupyterlab-fake.js";

const dir = mkdtempSync(join(tmpdir(), "lab-"));
after(() => rmSync(dir, { recursive: true, force: true }));

/** A stand-in for the environment's Python. */
function fakePython(name: string, body: string): string {
  const path = join(dir, name);
  writeFileSync(path, `#!${process.execPath}\n${body}`);
  chmodSync(path, 0o755);
  return path;
}
const SERVER = `
require("node:fs").appendFileSync(${JSON.stringify(join(dir, "started"))}, JSON.stringify(process.argv.slice(2)) + "\\n");
${FAKE_LAB}`;
const starts = () =>
  readFileSync(join(dir, "started"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as string[]);

test("JupyterLab opens on the notebook, once for the project, on this computer only, and ends with the application", {
  skip: process.platform === "win32" && "the stand-in program is a script of the shell",
}, async () => {
  const lab = createJupyterLab({ projectDir: dir });
  const place = { name: "fatigue-fe", python: fakePython("python", SERVER) };
  const [first, second] = await Promise.all([
    lab.open(place, "analysis/S–N fit #2.ipynb"),
    lab.open(place, "b.ipynb"),
  ]);
  const url = new URL(first ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(decodeURIComponent(url.pathname), "/lab/tree/analysis/S–N fit #2.ipynb");
  assert.equal(new URL(second ?? "").port, url.port, "the same server");
  assert.equal(
    await (await fetch(first ?? "")).text(),
    `JupyterLab /lab/tree/analysis/S–N fit #2.ipynb of ${dir}`,
  );
  assert.equal((await fetch(`${url.origin}${url.pathname}`)).status, 403);
  const [only, ...rest] = starts();
  assert.equal(rest.length, 0);
  // The key is not in what other people of the computer can see.
  assert.doesNotMatch(only?.join(" ") ?? "", new RegExp(url.searchParams.get("token") ?? "x"));
  await lab.close();
  await assert.rejects(fetch(first ?? ""));
});

test("a JupyterLab that cannot start says why, without its key, and is tried again the next time", {
  skip: process.platform === "win32" && "the stand-in program is a script of the shell",
}, async () => {
  const lab = createJupyterLab({ projectDir: dir });
  const python = fakePython(
    "broken",
    'process.stderr.write("starting\\nImportError: no lab, token=" + process.env.JUPYTER_TOKEN + "\\n"); process.exit(1);',
  );
  await assert.rejects(lab.open({ name: "x", python }, "a.ipynb"), {
    message: /^JupyterLab did not start: ImportError: no lab, token=…$/,
  });
  writeFileSync(python, readFileSync(fakePython("python", SERVER)));
  assert.match(await lab.open({ name: "x", python }, "a.ipynb"), /\/lab\/tree\/a\.ipynb/);
  await lab.close();
});
