import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CapabilityManifest } from "@kinquiria/core";
import {
  type CapabilityEntry,
  capabilityExtension,
  type PiLike,
  type ToolContext,
} from "./index.js";

interface FakeTool {
  name: string;
  description: string;
  parameters: unknown;
  defaultActive?: boolean;
  exposure?: string;
  annotations?: { readOnlyHint?: boolean };
  execute?: (
    id: string,
    params: Record<string, unknown>,
    signal?: AbortSignal,
    onUpdate?: unknown,
    ctx?: ToolContext,
  ) => Promise<{ details: Record<string, unknown> }>;
}

function fakePi(): PiLike & { tools: Map<string, FakeTool> } {
  const tools = new Map<string, FakeTool>();
  let active = new Set<string>();
  return {
    tools,
    registerTool(tool) {
      const t = tool as unknown as FakeTool;
      tools.set(t.name, t);
      if (t.defaultActive !== false) active.add(t.name);
    },
    getAllTools: () =>
      [...tools.values()].map(({ name, description, parameters, annotations }) => ({
        name,
        description,
        parameters,
        ...(annotations && { annotations }),
      })),
    getActiveTools: () => [...active],
    setActiveTools(names) {
      active = new Set(names.filter((name) => tools.has(name)));
    },
  };
}

function entry(capability: string): CapabilityEntry {
  const manifest: CapabilityManifest = {
    capability,
    namespace: capability.split(".")[0] as string,
    version: "1.0.0",
    description: `does ${capability}`,
    kind: "primitive",
    produces: ["claim"],
    consumes: ["source"],
    emitsDerivation: "optional",
    determinism: "deterministic",
    network: "none",
  };
  return { manifest, tool: capability.replace(".", "_") };
}

/** Register the capability tools the way an extension would: present, but inactive. */
function install(pi: ReturnType<typeof fakePi>, entries: readonly CapabilityEntry[]): void {
  for (const e of entries) {
    pi.registerTool({
      name: e.tool,
      label: e.tool,
      description: `Tool for ${e.manifest.capability}. ${"Long usage text. ".repeat(20)}`,
      parameters: {
        type: "object",
        properties: { input: { type: "string" } },
        required: ["input"],
      },
      defaultActive: false,
    } as never);
  }
  capabilityExtension(entries)(pi);
}

const declared = (pi: ReturnType<typeof fakePi>) =>
  pi
    .getAllTools()
    .filter((t) => pi.getActiveTools().includes(t.name))
    .reduce((sum, t) => sum + JSON.stringify(t).length, 0);
const run = (pi: ReturnType<typeof fakePi>, tool: string, params: Record<string, unknown>) =>
  (pi.tools.get(tool) as FakeTool).execute?.("call", params) as Promise<{
    details: Record<string, unknown>;
  }>;

describe("capabilityExtension", () => {
  it("activates only the three discovery tools; capability tools stay registered but inactive", () => {
    const pi = fakePi();
    install(pi, [entry("lit.search"), entry("math.sympy")]);
    assert.deepEqual([...pi.getActiveTools()].sort(), [
      "capability_call",
      "capability_describe",
      "capability_search",
    ]);
    assert.ok(pi.tools.has("lit_search"));
  });

  it("names the namespaces in the discovery tool, not the capabilities", () => {
    const pi = fakePi();
    install(pi, [entry("lit.search"), entry("math.sympy")]);
    const description = (pi.tools.get("capability_search") as FakeTool).description;
    assert.match(description, /lit/);
    assert.match(description, /math/);
    assert.doesNotMatch(description, /lit\.search|math\.sympy/);
  });

  it("capability_search with no arguments lists namespaces; with a namespace lists summaries", async () => {
    const pi = fakePi();
    install(pi, [entry("lit.search"), entry("lit.resolve"), entry("math.sympy")]);
    assert.deepEqual((await run(pi, "capability_search", {})).details.namespaces, ["lit", "math"]);
    const found = (await run(pi, "capability_search", { namespace: "lit" })).details
      .capabilities as { capability: string }[];
    assert.deepEqual(
      found.map((c) => c.capability),
      ["lit.resolve", "lit.search"],
    );
  });

  it("finds a capability by its tool name first and reports the tool without activating it", async () => {
    const pi = fakePi();
    const drift = { ...entry("prov.drift"), tool: "ledger_drift" };
    const other = {
      ...entry("lit.other"),
      manifest: { ...entry("lit.other").manifest, description: "Mentions ledger_drift" },
    };
    install(pi, [other, drift]);
    const active = pi.getActiveTools();
    const found = (await run(pi, "capability_search", { query: "ledger_drift" })).details
      .capabilities;
    assert.deepEqual(found, [
      {
        capability: "prov.drift",
        namespace: "prov",
        kind: "primitive",
        description: "does prov.drift",
        tool: "ledger_drift",
      },
      {
        capability: "lit.other",
        namespace: "lit",
        kind: "primitive",
        description: "Mentions ledger_drift",
        tool: "lit_other",
      },
    ]);
    assert.deepEqual(pi.getActiveTools(), active);
    assert.deepEqual(
      (await run(pi, "capability_search", { query: "ledger", namespace: "prov" })).details
        .capabilities,
      [
        {
          capability: "prov.drift",
          namespace: "prov",
          kind: "primitive",
          description: "does prov.drift",
          tool: "ledger_drift",
        },
      ],
    );
  });

  it("advertises search by tool name", () => {
    const pi = fakePi();
    install(pi, [entry("prov.drift")]);
    assert.match((pi.tools.get("capability_search") as FakeTool).description, /tool name/);
  });

  it("capability_describe returns manifest and parameter schema, and exposes that one tool", async () => {
    const pi = fakePi();
    install(pi, [entry("lit.search"), entry("math.sympy")]);
    const { details } = await run(pi, "capability_describe", { capability: "lit.search" });
    assert.equal((details.manifest as CapabilityManifest).capability, "lit.search");
    assert.deepEqual((details.parameters as { required: string[] }).required, ["input"]);
    assert.equal(details.tool, "lit_search");
    assert.deepEqual([...pi.getActiveTools()].sort(), [
      "capability_call",
      "capability_describe",
      "capability_search",
      "lit_search",
    ]);
    await run(pi, "capability_describe", { capability: "lit.search" });
    assert.equal(pi.getActiveTools().filter((n) => n === "lit_search").length, 1);
  });

  it("capability_describe enables several at once and says to call them now, not later", async () => {
    const pi = fakePi();
    install(pi, [entry("lit.search"), entry("math.sympy")]);
    const { details } = await run(pi, "capability_describe", {
      capabilities: ["lit.search", "math.sympy"],
    });
    assert.deepEqual(
      (details.capabilities as { tool: string }[]).map((c) => c.tool),
      ["lit_search", "math_sympy"],
    );
    assert.match(
      String(details.next),
      /call lit_search, math_sympy in your next step; do not wait for the person/,
    );
    assert.ok(pi.getActiveTools().includes("math_sympy"));
    const tool = pi.getAllTools().find((t) => t.name === "capability_describe");
    assert.doesNotMatch(String(tool?.description), /next turn/);
  });

  it("capability_describe rejects an unknown capability and exposes nothing", async () => {
    const pi = fakePi();
    install(pi, [entry("lit.search")]);
    await assert.rejects(
      run(pi, "capability_describe", { capability: "lit.nope" }),
      /unknown capability: lit\.nope/,
    );
    assert.equal(pi.getActiveTools().includes("lit_search"), false);
  });

  it("declared payload is constant in the number of capabilities, and grows by one tool per describe", async () => {
    const sizes: number[] = [];
    for (const n of [4, 20, 200]) {
      const pi = fakePi();
      const names = ["lit", "math", "data", "doc"];
      // Same four namespaces at every N: only the capability count changes.
      install(
        pi,
        Array.from({ length: n }, (_, i) => entry(`${names[i % 4]}.cap_${i}`)),
      );
      sizes.push(declared(pi));
    }
    assert.equal(sizes[0], sizes[1]);
    assert.equal(sizes[1], sizes[2]);
    const pi = fakePi();
    install(
      pi,
      Array.from({ length: 200 }, (_, i) => entry(`lit.cap_${i}`)),
    );
    const before = declared(pi);
    await run(pi, "capability_describe", { capability: "lit.cap_7" });
    const one = JSON.stringify(pi.getAllTools().find((t) => t.name === "lit_cap_7")).length;
    assert.equal(declared(pi), before + one);
  });
  describe("capability_call", () => {
    const readOnly = { readOnlyHint: true };
    const input = {
      type: "object",
      properties: { input: { type: "string" } },
      required: ["input"],
    };

    /** What Pi's `ctx.executeTool` does: only a callable tool runs, with its schema checked first. */
    function context(pi: ReturnType<typeof fakePi>) {
      const calls: { name: string; args: unknown }[] = [];
      const ctx: ToolContext = {
        async executeTool(name, args) {
          calls.push({ name, args });
          const tool = pi.tools.get(name);
          const text = (message: string) => ({
            result: { content: [{ type: "text", text: message }] },
            isError: true as const,
          });
          if (!tool || !(tool.exposure === "deferred" || pi.getActiveTools().includes(name)))
            return text(`Tool ${name} not found`);
          const given = args as Record<string, unknown>;
          if (typeof given.input !== "string") return text("input must be a string");
          return {
            result: (await (tool as Required<FakeTool>).execute("nested", given)) as never,
            isError: false,
          };
        },
      };
      return { ctx, calls };
    }
    const call = (
      pi: ReturnType<typeof fakePi>,
      params: Record<string, unknown>,
      ctx?: ToolContext,
    ) =>
      (pi.tools.get("capability_call") as Required<FakeTool>).execute(
        "call",
        params,
        undefined,
        undefined,
        ctx,
      );
    /** A read-only capability tool the way the extensions register it: deferred, inactive. */
    function lazy(pi: ReturnType<typeof fakePi>, name: string, extra: Partial<FakeTool> = {}) {
      const executed: unknown[] = [];
      pi.registerTool({
        name,
        label: name,
        description: name,
        parameters: input,
        defaultActive: false,
        exposure: "deferred",
        annotations: readOnly,
        async execute(_id: string, params: Record<string, unknown>) {
          executed.push(params);
          return { content: [{ type: "text", text: `ran ${name}` }], details: { ran: name } };
        },
        ...extra,
      } as never);
      return executed;
    }

    it("says where the project is when the call leaves it out, and only to a tool that asks for it", async () => {
      const pi = fakePi();
      install(pi, [entry("lit.search"), entry("math.sympy")]);
      const properties = { ...input.properties, workspace: { type: "string" } };
      const executed = lazy(pi, "lit_search", { parameters: { ...input, properties } });
      const plain = lazy(pi, "math_sympy");
      const ctx = { ...context(pi).ctx, cwd: "/project" };
      await call(pi, { tool: "lit_search", arguments: { input: "a" } }, ctx);
      await call(pi, { tool: "lit_search", arguments: { input: "a", workspace: "/x" } }, ctx);
      await call(pi, { tool: "math_sympy", arguments: { input: "a" } }, ctx);
      assert.deepEqual(executed, [
        { workspace: "/project", input: "a" },
        { workspace: "/x", input: "a" },
      ]);
      assert.deepEqual(plain, [{ input: "a" }]);
    });

    it("runs an inactive read-only capability tool through Pi and returns its result unchanged", async () => {
      const pi = fakePi();
      const executed = lazy(pi, "lit_search");
      capabilityExtension([entry("lit.search")])(pi);
      const { ctx, calls } = context(pi);
      const out = (await call(pi, { tool: "lit_search", arguments: { input: "x" } }, ctx)) as {
        details: { ran: string };
        content: unknown[];
      };
      assert.deepEqual(out, {
        content: [{ type: "text", text: "ran lit_search" }],
        details: { ran: "lit_search" },
      });
      assert.deepEqual(calls, [{ name: "lit_search", args: { input: "x" } }]);
      assert.deepEqual(executed, [{ input: "x" }]);
      assert.equal(pi.getActiveTools().includes("lit_search"), false, "calling does not activate");
    });

    it("accepts the capability id instead of the tool name", async () => {
      const pi = fakePi();
      lazy(pi, "lit_search");
      capabilityExtension([entry("lit.search")])(pi);
      const { ctx, calls } = context(pi);
      await call(pi, { capability: "lit.search", arguments: { input: "x" } }, ctx);
      assert.equal(calls[0]?.name, "lit_search");
    });

    it("needs exactly one of tool and capability, and arguments default to an empty object", async () => {
      const pi = fakePi();
      lazy(pi, "lit_search");
      capabilityExtension([entry("lit.search")])(pi);
      const { ctx, calls } = context(pi);
      await assert.rejects(call(pi, { arguments: {} }, ctx), /name a tool or a capability/);
      await assert.rejects(
        call(pi, { tool: "lit_search", capability: "lit.search" }, ctx),
        /only one of tool and capability/,
      );
      assert.equal(calls.length, 0);
    });

    it("refuses an unknown tool or capability without calling anything", async () => {
      const pi = fakePi();
      lazy(pi, "lit_search");
      lazy(pi, "outside_tool"); // registered and read-only, but not one of this extension's capabilities
      capabilityExtension([entry("lit.search")])(pi);
      const { ctx, calls } = context(pi);
      await assert.rejects(
        call(pi, { tool: "nope", arguments: {} }, ctx),
        /unknown capability tool: nope/,
      );
      await assert.rejects(
        call(pi, { capability: "lit.nope" }, ctx),
        /unknown capability: lit\.nope/,
      );
      await assert.rejects(
        call(pi, { tool: "outside_tool", arguments: {} }, ctx),
        /unknown capability tool/,
      );
      await assert.rejects(
        call(pi, { tool: "capability_describe", arguments: {} }, ctx),
        /unknown capability tool/,
      );
      assert.equal(calls.length, 0);
    });

    it("runs a tool that is not declared read-only through Pi, once it was described and not before", async () => {
      for (const annotations of [{ readOnlyHint: false }, {}, undefined]) {
        const pi = fakePi();
        const executed = lazy(pi, "lit_write", { annotations: annotations as never });
        capabilityExtension([{ ...entry("lit.write"), tool: "lit_write" }])(pi);
        const { ctx, calls } = context(pi);
        await assert.rejects(
          call(pi, { tool: "lit_write", arguments: { input: "x" } }, ctx),
          /not read-only/,
        );
        assert.equal(calls.length, 0);
        assert.equal(executed.length, 0);
        // Pi runs it as any call: its schema, its hooks and its question to the person.
        await run(pi, "capability_describe", { capability: "lit.write" });
        await call(pi, { capability: "lit.write", arguments: { input: "x" } }, ctx);
        assert.deepEqual(calls, [{ name: "lit_write", args: { input: "x" } }]);
        assert.equal(executed.length, 1);
      }
    });

    it("surfaces a schema validation failure from Pi's pipeline as an error and the tool does not run", async () => {
      const pi = fakePi();
      const executed = lazy(pi, "lit_search");
      capabilityExtension([entry("lit.search")])(pi);
      const { ctx } = context(pi);
      await assert.rejects(
        call(pi, { tool: "lit_search", arguments: { input: 5 } }, ctx),
        /input must be a string/,
      );
      assert.equal(executed.length, 0);
    });

    it("fails clearly when the host cannot run nested tools", async () => {
      const pi = fakePi();
      lazy(pi, "lit_search");
      capabilityExtension([entry("lit.search")])(pi);
      await assert.rejects(
        call(pi, { tool: "lit_search", arguments: {} }, {}),
        /nested tool calls/,
      );
      await assert.rejects(call(pi, { tool: "lit_search", arguments: {} }), /nested tool calls/);
    });

    it("refuses a registered tool that Pi reports as missing", async () => {
      const pi = fakePi();
      capabilityExtension([entry("lit.search")])(pi);
      const { ctx, calls } = context(pi);
      await assert.rejects(call(pi, { tool: "lit_search", arguments: {} }, ctx), /not registered/);
      assert.equal(calls.length, 0);
    });

    it("is declared with a bounded payload and capability_describe points to it", async () => {
      const pi = fakePi();
      lazy(pi, "lit_search");
      lazy(pi, "lit_write", { annotations: { readOnlyHint: false } });
      capabilityExtension([entry("lit.search"), { ...entry("lit.write"), tool: "lit_write" }])(pi);
      const tool = pi.getAllTools().find((t) => t.name === "capability_call");
      assert.ok(JSON.stringify(tool).length < 1200, "one small always-on tool");
      const read = await run(pi, "capability_describe", { capability: "lit.search" });
      assert.match(String(read.details.next), /capability_call/);
      const write = await run(pi, "capability_describe", { capability: "lit.write" });
      assert.match(String(write.details.next), /capability_call/);
      assert.doesNotMatch(String(write.details.next), /next message/);
    });
  });
});
