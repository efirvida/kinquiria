import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { connectorTools } from "@kinquiria/harness";
import { connectorProgram, serveConnector } from "./connector-fixture.js";
import { targetOf, variablesOf } from "./connector-target.js";
import { createConnectors } from "./connectors.js";
import type { WorkbenchEvent } from "./protocol.js";

type Signed = { signedIn?: boolean; problem?: string };

async function withConnectors(
  run: (rig: {
    connectors: ReturnType<typeof createConnectors>;
    dir: string;
    events: WorkbenchEvent[];
    /** The next time that a sign-in ends. */
    signed(): Promise<Signed>;
  }) => Promise<void>,
  more: { idleMs?: number } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "kq-connectors-"));
  const events: WorkbenchEvent[] = [];
  let tell: (data: Signed) => void = () => undefined;
  const connectors = createConnectors({
    configDir: join(dir, "config"),
    secretsPath: join(dir, "keys", "connector-keys.json"),
    online: () => false,
    emit(event) {
      events.push(event);
      const data = event.data as Signed;
      if (event.event === "connectors.changed" && data.signedIn !== undefined) tell(data);
    },
    ...more,
  });
  try {
    await run({
      connectors,
      dir,
      events,
      signed: () =>
        new Promise((resolve) => {
          tell = resolve;
        }),
    });
  } finally {
    await connectors.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
const kept = (dir: string) => readFileSync(join(dir, "keys", "connector-keys.json"), "utf8");
const list = ({ handlers }: ReturnType<typeof createConnectors>) =>
  handlers["connectors.list"]().connectors;

test("what a person writes is a command with its words, or an address", () => {
  assert.deepEqual(targetOf(`uvx  "my tool" --at='a b' c\\d`), {
    where: "here",
    command: "uvx",
    args: ["my tool", "--at=a b", "c\\d"],
  });
  assert.equal(targetOf("https://example.org/mcp").where, "web");
  assert.equal(targetOf("http://127.0.0.1:8000/mcp").where, "web");
  for (const [said, why] of [
    ["http://example.org/mcp", /https/],
    ["ftp://example.org", /https/],
    ["https://me:secret@example.org/mcp", /own field/],
    ['uvx "tool', /quote/],
    ["  ", /command/],
  ] as const)
    assert.throws(() => targetOf(said), why, said);
  assert.deepEqual(variablesOf("A=1\n\n B_2=x=y \n"), { A: "1", B_2: "x=y" });
  assert.throws(() => variablesOf("just a word"), /NAME=value/);
});

test("a program of this computer is tried, kept, used and removed", async () => {
  await withConnectors(async ({ connectors, dir }) => {
    assert.equal(connectors.port(), undefined);
    const target = connectorProgram(dir);
    const added = await connectors.handlers["connectors.add"]({
      name: "Materials",
      target,
      variables: "TOKEN=abcdefgh1234",
    });
    assert.equal(added.state, "ready");
    const [row] = list(connectors);
    assert.deepEqual(
      [row?.name, row?.where, row?.tools, row?.hasKey],
      ["Materials", "here", ["find_material", "fail", "picture"], true],
    );
    // Its variables are only in the file that the person alone reads.
    assert.doesNotMatch(readFileSync(join(dir, "config", "connectors.json"), "utf8"), /abcdefgh/);
    assert.doesNotMatch(JSON.stringify(list(connectors)), /abcdefgh/);
    assert.match(kept(dir), /abcdefgh1234/);
    if (process.platform !== "win32")
      assert.equal(statSync(join(dir, "keys", "connector-keys.json")).mode & 0o777, 0o600);

    const port = connectors.port();
    assert.ok(port && row);
    const seen = await port.read(undefined);
    assert.deepEqual(seen[0]?.tools[0], {
      name: "find_material",
      about: "Properties of a material by its name.",
    });
    const answer = await port.call(row.id, "find_material", { name: "epoxy" }, undefined);
    assert.match(answer.text, /E = 3\.1 GPa. Asked: \{"name":"epoxy"\}/);
    // It starts outside the project, with no key of the application, and a secret that it repeats does not go on.
    assert.ok(answer.text.includes(`cwd=${homedir()}`));
    assert.match(answer.text, /token=… other=none/);
    await assert.rejects(
      port.call(row.id, "fail", {}, undefined),
      /^Error: The name is missing\. cwd=.* token=… other=none$/,
    );
    assert.deepEqual(await port.call(row.id, "picture", {}, undefined), {
      text: "",
      notShown: ["image (image/png)"],
    });

    await assert.rejects(
      connectors.handlers["connectors.add"]({ name: "materials", target: "other" }),
      /already a connector named/,
    );
    assert.deepEqual(connectors.handlers["connectors.remove"]({ id: row.id }), { removed: true });
    assert.deepEqual(list(connectors), []);
    assert.doesNotMatch(kept(dir), /abcdefgh/);
    assert.equal(connectors.port(), undefined);
  });
});

test("one that cannot be used is not added, and says why", async () => {
  await withConnectors(async ({ connectors }) => {
    const add = (target: string) => connectors.handlers["connectors.add"]({ name: "X", target });
    await assert.rejects(add("no-such-program-anywhere"), /no-such-program-anywhere is not on/);
    await assert.rejects(
      add(`"${process.execPath}" -e "console.error('needs a licence'); process.exit(1)"`),
      /It said: needs a licence/,
    );
    await assert.rejects(add("https://example.org/mcp"), /no network/);
    await assert.rejects(add("http://127.0.0.1:9/mcp"), /does not answer as a connector/);
    assert.deepEqual(list(connectors), []);
  });
});

test("an address that asks for a key takes the right one", async () => {
  const site = await serveConnector("key");
  try {
    await withConnectors(async ({ connectors, dir }) => {
      const add = (key?: string) =>
        connectors.handlers["connectors.add"]({
          name: "Site",
          target: site.address,
          ...(key === undefined ? {} : { key }),
        });
      await assert.rejects(add("a wrong key"), /did not accept the key/);
      // With no key it is asked where to sign in, and it does not say.
      await assert.rejects(add(), /A key may work/);
      assert.equal((await add(site.key)).state, "ready");
      assert.match(kept(dir), new RegExp(site.key));
    });
  } finally {
    await site.close();
  }
});

test("an address with an account opens its page, and is added when the person finishes", async () => {
  const site = await serveConnector("account");
  try {
    await withConnectors(async ({ connectors, dir, signed }) => {
      const asked = await connectors.handlers["connectors.add"]({
        name: "Archive",
        target: site.address,
      });
      assert.equal(asked.state, "sign-in");
      assert.ok(asked.url);
      assert.deepEqual(list(connectors), []);
      const redirect = new URL(asked.url).searchParams.get("redirect_uri") ?? "";
      // Another page cannot answer in place of the one that was opened.
      assert.equal((await fetch(`${redirect}?code=x&state=y`)).status, 404);
      const done = signed();
      assert.match(await (await fetch(asked.url)).text(), /go back to Kinquiria/);
      assert.deepEqual(await done, { signedIn: true });
      const [row] = list(connectors);
      assert.deepEqual([row?.name, row?.tools.length, row?.hasKey], ["Archive", 3, true]);
      // What the service gave is renewed by itself.
      const before = kept(dir);
      site.expire();
      const port = connectors.port();
      assert.ok(port && row);
      assert.match((await port.call(row.id, "find_material", {}, undefined)).text, /Epoxy/);
      assert.notEqual(kept(dir), before);
      // One that cannot be renewed says what to do, there and in the list, also when it was open.
      site.revoke();
      await assert.rejects(port.call(row.id, "find_material", {}, undefined), /sign in again/);
      assert.match(list(connectors)[0]?.problem ?? "", /sign in again/);
    });
  } finally {
    await site.close();
  }
});

test("a sign-in that the person leaves adds nothing", async () => {
  const site = await serveConnector("account");
  try {
    await withConnectors(async ({ connectors, events }) => {
      const { url = "" } = await connectors.handlers["connectors.add"]({
        name: "Archive",
        target: site.address,
      });
      connectors.handlers["connectors.cancel"]();
      await assert.rejects(fetch(url));
      assert.deepEqual([list(connectors), events], [[], []]);
    });
  } finally {
    await site.close();
  }
});

test("one that stops answering says so in the list, and works again when it is back", async () => {
  const site = await serveConnector();
  await withConnectors(
    async ({ connectors }) => {
      await connectors.handlers["connectors.add"]({ name: "Site", target: site.address });
      await site.close();
      const [seen] = (await connectors.port()?.read(undefined)) ?? [];
      assert.match(seen?.problem ?? "", /does not answer as a connector/);
      assert.match(list(connectors)[0]?.problem ?? "", /does not answer as a connector/);
      assert.equal(list(connectors)[0]?.tools.length, 3);
    },
    { idleMs: 1 },
  );
});

test("one that is slow to start is not waited for when the application closes, nor when the person stops", async () => {
  await withConnectors(async ({ connectors, dir }) => {
    const target = connectorProgram(dir);
    await connectors.handlers["connectors.add"]({ name: "Slow", target });
    writeFileSync(join(dir, "materials program.mjs"), "setTimeout(() => undefined, 60_000);");
    const id = list(connectors)[0]?.id ?? "";
    const stopped = new AbortController();
    const call = connectors.port()?.call(id, "fail", {}, stopped.signal);
    stopped.abort(new Error("stopped"));
    await assert.rejects(call as Promise<unknown>, /stopped/);
    const began = Date.now();
    await connectors.close();
    assert.ok(Date.now() - began < 5_000);
    assert.equal(list(connectors)[0]?.problem, undefined);
  });
});

test("the agent sees the tools, asks before using one, and is told where the answer comes from", async () => {
  await withConnectors(async ({ connectors, dir }) => {
    await connectors.handlers["connectors.add"]({
      name: "Materials",
      target: connectorProgram(dir),
    });
    const port = connectors.port();
    assert.ok(port);
    const tools = Object.fromEntries(connectorTools(port).map((tool) => [tool.name, tool]));
    const connector = list(connectors)[0]?.id ?? "";
    const text = async (name: string, params: object, answer = true) => {
      const asked: unknown[] = [];
      const result = await tools[name]?.execute(params as Record<string, unknown>, {
        ui: {
          hasUI: true,
          confirm: async () => false,
          permit: async (_title, _message, permission) => {
            asked.push(permission);
            return answer;
          },
        },
      });
      return { said: result?.content[0]?.text ?? "", asked };
    };
    assert.match(
      tools.connectors_read?.description ?? "",
      /“Materials” \(find_material, fail, picture\)/,
    );
    assert.match((await text("connectors_read", {})).said, /find_material/);
    assert.match(
      (await text("connectors_read", { connector, tool: "find_material" })).said,
      /"takes":\{"type":"object"/,
    );
    const call = { connector, tool: "find_material", arguments: { name: "epoxy" } };
    const { said, asked } = await text("connectors_call", call);
    assert.match(said, /^\{"from":"Materials\. From another program/);
    assert.deepEqual(asked, [
      {
        kind: "connector",
        connector,
        name: "Materials",
        tool: "find_material",
        sent: '{\n  "name": "epoxy"\n}',
      },
    ]);
    assert.equal((await text("connectors_call", call, false)).said, '{"status":"declined"}');
    const none = await text("connectors_call", { ...call, tool: "nothing" });
    assert.match(none.said, /not_found/);
    assert.deepEqual(none.asked, []);
  });
});
