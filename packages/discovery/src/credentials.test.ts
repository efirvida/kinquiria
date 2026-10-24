import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  CREDENTIAL_NAMES,
  envCredentials,
  fileCredentials,
  redact,
  resolveCredentials,
  validateCredentialName,
  validateCredentialValue,
} from "./index.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "creds-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const SECRET = "sk-test-0123456789abcdef";

describe("names and values", () => {
  it("accepts only the credential names connectors declare", () => {
    for (const name of CREDENTIAL_NAMES) assert.equal(validateCredentialName(name), name);
    assert.throws(() => validateCredentialName("OPENAI_API_KEY"), /unknown credential/);
    assert.throws(() => validateCredentialName("../x"), /unknown credential/);
  });

  it("rejects values that are empty, short, long, or contain whitespace or control characters", () => {
    for (const bad of [
      "",
      "short",
      "has space in it 12345",
      "line\nbreak123456",
      "x".repeat(600),
    ]) {
      assert.throws(
        () => validateCredentialValue(bad),
        /invalid credential value/,
        JSON.stringify(bad.slice(0, 12)),
      );
    }
    assert.equal(validateCredentialValue(SECRET), SECRET);
  });
});

describe("fileCredentials", () => {
  it("stores a value in a file only the owner can read, and reads it back", () => {
    const store = fileCredentials(join(dir, "nested", "credentials.json"));
    store.set("SCOPUS_API_KEY", SECRET);
    assert.equal(store.get("SCOPUS_API_KEY"), SECRET);
    assert.deepEqual(store.names(), ["SCOPUS_API_KEY"]);
    assert.equal(statSync(join(dir, "nested", "credentials.json")).mode & 0o077, 0);
    assert.equal(statSync(join(dir, "nested")).mode & 0o077, 0);
  });

  it("clears a value and leaves no trace of it in the file", () => {
    const path = join(dir, "credentials.json");
    const store = fileCredentials(path);
    store.set("IEEE_XPLORE_API_KEY", SECRET);
    store.clear("IEEE_XPLORE_API_KEY");
    assert.equal(store.get("IEEE_XPLORE_API_KEY"), undefined);
    assert.equal(readFileSync(path, "utf8").includes(SECRET), false);
  });

  it("refuses to read a file others can read, and says why without printing it", () => {
    const path = join(dir, "credentials.json");
    writeFileSync(path, JSON.stringify({ SCOPUS_API_KEY: SECRET }));
    chmodSync(path, 0o644);
    assert.throws(
      () => fileCredentials(path).get("SCOPUS_API_KEY"),
      (error: Error) => /permissions/.test(error.message) && !error.message.includes(SECRET),
    );
  });

  it("is empty when the file does not exist and creates nothing on read", () => {
    const path = join(dir, "absent.json");
    assert.deepEqual(fileCredentials(path).names(), []);
    assert.equal(existsSync(path), false);
  });

  it("ignores unknown names in the file instead of exposing them", () => {
    const path = join(dir, "credentials.json");
    writeFileSync(
      path,
      JSON.stringify({ SCOPUS_API_KEY: SECRET, SOMETHING_ELSE: "leak-me-0123456789" }),
      { mode: 0o600 },
    );
    assert.deepEqual(fileCredentials(path).names(), ["SCOPUS_API_KEY"]);
  });
});

describe("resolveCredentials", () => {
  it("prefers the environment over the file and reports only the source, never the value", () => {
    const store = fileCredentials(join(dir, "credentials.json"));
    store.set("SCOPUS_API_KEY", "from-file-0123456789");
    const { values, status } = resolveCredentials(
      [
        { label: "env", store: envCredentials({ SCOPUS_API_KEY: SECRET }) },
        { label: "file", store },
      ],
      ["SCOPUS_API_KEY", "WOS_API_KEY"],
    );
    assert.equal(values.SCOPUS_API_KEY, SECRET);
    assert.deepEqual(status, [
      { name: "SCOPUS_API_KEY", set: true, source: "env" },
      { name: "WOS_API_KEY", set: false },
    ]);
    assert.equal(JSON.stringify(status).includes(SECRET), false);
  });
});

describe("redact", () => {
  it("replaces every occurrence of a secret, including inside URLs", () => {
    assert.equal(
      redact(`GET https://x.test/?apikey=${SECRET}&q=1 failed: ${SECRET}`, [SECRET]),
      "GET https://x.test/?apikey=*** &q=1 failed: ***".replace("*** &", "***&"),
    );
  });

  it("leaves text alone when there is nothing to hide", () => {
    assert.equal(redact("plain", []), "plain");
  });
});
