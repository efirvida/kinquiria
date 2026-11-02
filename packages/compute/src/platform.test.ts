import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { condaLayout, condaPlatform, pythonPath } from "./platform.js";

describe("conda platform and layout", () => {
  it("names the conda platform of each supported OS and architecture", () => {
    assert.equal(condaPlatform("linux", "x64"), "linux-64");
    assert.equal(condaPlatform("linux", "arm64"), "linux-aarch64");
    assert.equal(condaPlatform("darwin", "x64"), "osx-64");
    assert.equal(condaPlatform("darwin", "arm64"), "osx-arm64");
    assert.equal(condaPlatform("win32", "x64"), "win-64");
  });

  it("refuses a platform conda does not publish for, rather than guessing", () => {
    assert.throws(() => condaPlatform("win32", "arm64"), /no conda platform/);
    assert.throws(() => condaPlatform("freebsd", "x64"), /no conda platform/);
  });

  it("puts python and the executables where each OS keeps them", () => {
    assert.deepEqual(condaLayout("linux"), {
      python: "bin/python",
      bin: "bin",
      micromamba: "micromamba",
    });
    assert.deepEqual(condaLayout("darwin"), {
      python: "bin/python",
      bin: "bin",
      micromamba: "micromamba",
    });
    assert.deepEqual(condaLayout("win32"), {
      python: "python.exe",
      bin: "Scripts",
      micromamba: "micromamba.exe",
    });
  });

  it("joins a prefix to its interpreter with the separator of the OS", () => {
    assert.equal(pythonPath("/opt/envs/a", "linux"), "/opt/envs/a/bin/python");
    assert.equal(pythonPath("C:\\envs\\a", "win32"), "C:\\envs\\a\\python.exe");
  });
});
