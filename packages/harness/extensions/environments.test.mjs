import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { decidePackageProposal, listPackageProposals } from "../dist/index.js";
import environments from "./environments.js";

const toolOf = () => {
  const tools = [];
  environments({ registerTool: (tool) => tools.push(tool) });
  return tools[0];
};

test("a suggestion of packages is recorded once, for the project's environment, and installs nothing", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "kq-packages-"));
  try {
    const tool = toolOf();
    assert.equal(tool.defaultActive, false);
    assert.ok(!("model" in tool.parameters.properties));
    const ask = (params, model = { id: "m" }) => tool.execute("c", params, undefined, undefined, { cwd, model });
    const asked = { packages: ["meshio"], reason: "It reads `mesh.msh`." };
    const { details } = await ask(asked);
    assert.equal(details.environment, "default");
    assert.equal(details.state, "pending");
    assert.equal((await ask(asked)).details.id, details.id);
    assert.equal(listPackageProposals(cwd).length, 1);
    decidePackageProposal(cwd, details.id, "rejected", { person: "p", now: new Date(0) });
    await assert.rejects(ask(asked), /rejected these packages/);
    await assert.rejects(ask({ ...asked, packages: ["--manifest-path=x"] }), /not a package/);
    await assert.rejects(ask({ ...asked, packages: ["git+https://example.org/x"] }), /not a package/);
    await assert.rejects(ask({ ...asked, environment: "../x" }), /not an environment/);
    await assert.rejects(ask({ packages: ["scipy"], reason: "x" }, null), /which model is working/);
    assert.equal(listPackageProposals(cwd).length, 1);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
