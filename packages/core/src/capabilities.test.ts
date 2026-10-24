import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  CAPABILITY_ID_PATTERN,
  CAPABILITY_KINDS,
  CAPABILITY_NAMESPACES,
  DETERMINISM_VALUES,
  EMITS_DERIVATION_VALUES,
  isValidCapability,
  MODEL_TIERS,
  MONEY_LEVELS,
  NAMESPACE_PATTERN,
  NETWORK_VALUES,
  ORACLE_KINDS,
  THINKING_LEVELS,
  validateCapability,
} from "./capabilities.js";
import { ALL_ENTITY_KINDS } from "./entities.js";

function validManifest(): Record<string, unknown> {
  return {
    capability: "lit.search",
    namespace: "lit",
    version: "1.0.0",
    description: "Multi-source bibliographic search",
    kind: "primitive",
    produces: ["source"],
    consumes: ["question"],
    emitsDerivation: "required",
    determinism: "deterministic",
    network: "required",
  };
}

function paths(value: unknown): string[] {
  return validateCapability(value).map((problem) => problem.path);
}

function without(key: string): Record<string, unknown> {
  const manifest = validManifest();
  delete manifest[key];
  return manifest;
}

describe("validateCapability", () => {
  it("accepts a minimal valid manifest", () => {
    assert.deepEqual(validateCapability(validManifest()), []);
    assert.equal(isValidCapability(validManifest()), true);
  });

  it("accepts a manifest with every optional field", () => {
    const manifest = {
      ...validManifest(),
      capability: "evidence.extract_claims",
      namespace: "evidence",
      auth: ["openalex.key"],
      cost: { model: "cheap", tokens: 0, wallSeconds: 1.5, money: "low" },
      modelProfile: {
        default: { model: "fast", thinking: "low" },
        on_retry: { model: "balanced", thinking: "max" },
      },
      oracle: { kind: "checksum", description: "hash compare" },
      fallbackWhenUnavailable: "record not_run",
      limitations: "STEM only",
    };
    assert.deepEqual(validateCapability(manifest), []);
  });

  it("rejects a well-formed namespace outside the §10.3 taxonomy (#15 criterion 2)", () => {
    assert.deepEqual(validateCapability({ ...validManifest(), namespace: "brand-new" }), [
      { path: "$.namespace", message: "unknown namespace: brand-new" },
    ]);
  });

  it("accepts every namespace of the §10.3 taxonomy", () => {
    for (const namespace of CAPABILITY_NAMESPACES) {
      assert.deepEqual(validateCapability({ ...validManifest(), namespace }), [], namespace);
    }
  });

  it("accepts a three-segment capability id", () => {
    assert.deepEqual(validateCapability({ ...validManifest(), capability: "a.b.c" }), []);
  });

  it("accepts a hyphenated namespace segment and underscored name segments", () => {
    assert.deepEqual(
      validateCapability({ ...validManifest(), capability: "my-ns.do_thing", namespace: "lit" }),
      [],
    );
  });

  describe("#15 criterion 2: unknown namespace", () => {
    for (const bad of ["Lit", "1lit", "-lit", "li t", "lit.sub", "lit_x", "", "LIT"]) {
      it(`rejects namespace ${JSON.stringify(bad)}`, () => {
        assert.deepEqual(paths({ ...validManifest(), namespace: bad }), ["$.namespace"]);
      });
    }

    it("rejects a non-string namespace", () => {
      assert.deepEqual(paths({ ...validManifest(), namespace: 7 }), ["$.namespace"]);
    });

    it("rejects a namespace with a trailing newline", () => {
      assert.deepEqual(paths({ ...validManifest(), namespace: "lit\n" }), ["$.namespace"]);
    });
  });

  describe("#15 criterion 2: malformed capability id", () => {
    const malformed: Record<string, string> = {
      "no dot": "search",
      "empty string": "",
      "leading dot": ".search",
      "trailing dot": "lit.",
      "double dot": "lit..search",
      "uppercase namespace": "Lit.search",
      "uppercase name": "lit.Search",
      "digit-leading namespace": "1lit.search",
      "digit-leading name": "lit.1search",
      "underscore in namespace segment": "li_t.search",
      "hyphen in name segment": "lit.sea-rch",
      space: "lit.sea rch",
      "trailing newline": "lit.search\n",
      "slash separator": "lit/search",
    };
    for (const [label, bad] of Object.entries(malformed)) {
      it(`rejects ${label}: ${JSON.stringify(bad)}`, () => {
        assert.deepEqual(paths({ ...validManifest(), capability: bad }), ["$.capability"]);
      });
    }

    it("rejects a non-string id", () => {
      assert.deepEqual(paths({ ...validManifest(), capability: null }), ["$.capability"]);
    });
  });

  describe("#15 criterion 2: determinism", () => {
    it("rejects a missing determinism", () => {
      assert.deepEqual(validateCapability(without("determinism")), [
        { path: "$.determinism", message: "is required" },
      ]);
    });

    it("rejects an invalid determinism value", () => {
      assert.deepEqual(paths({ ...validManifest(), determinism: "external_snapshot" }), [
        "$.determinism",
      ]);
    });

    it("rejects a non-string determinism", () => {
      assert.deepEqual(paths({ ...validManifest(), determinism: true }), ["$.determinism"]);
    });
  });

  describe("required fields", () => {
    for (const key of [
      "capability",
      "namespace",
      "version",
      "description",
      "kind",
      "produces",
      "consumes",
      "emitsDerivation",
      "determinism",
      "network",
    ]) {
      it(`reports a missing ${key} (and only that)`, () => {
        assert.deepEqual(validateCapability(without(key)), [
          { path: `$.${key}`, message: "is required" },
        ]);
      });
    }

    it("treats an explicit undefined as missing", () => {
      assert.deepEqual(paths({ ...validManifest(), kind: undefined }), ["$.kind"]);
    });
  });

  describe("types and values", () => {
    it("rejects empty version and description", () => {
      assert.deepEqual(paths({ ...validManifest(), version: "", description: "" }), [
        "$.version",
        "$.description",
      ]);
    });

    it("rejects non-string version and description", () => {
      assert.deepEqual(paths({ ...validManifest(), version: 1, description: {} }), [
        "$.version",
        "$.description",
      ]);
    });

    it("rejects unknown kind, emitsDerivation and network", () => {
      assert.deepEqual(
        paths({ ...validManifest(), kind: "tool", emitsDerivation: "always", network: "maybe" }),
        ["$.kind", "$.emitsDerivation", "$.network"],
      );
    });

    it("rejects produces/consumes that are not arrays", () => {
      assert.deepEqual(paths({ ...validManifest(), produces: "source", consumes: null }), [
        "$.produces",
        "$.consumes",
      ]);
    });

    it("rejects unknown entity kinds inside produces/consumes by index", () => {
      assert.deepEqual(
        paths({ ...validManifest(), produces: ["source", "SourceRef"], consumes: [3] }),
        ["$.produces[1]", "$.consumes[0]"],
      );
    });

    it("accepts empty produces and consumes", () => {
      assert.deepEqual(validateCapability({ ...validManifest(), produces: [], consumes: [] }), []);
    });

    it("rejects auth that is not an array of strings", () => {
      assert.deepEqual(paths({ ...validManifest(), auth: "key" }), ["$.auth"]);
      assert.deepEqual(paths({ ...validManifest(), auth: ["ok", 2] }), ["$.auth[1]"]);
    });

    it("rejects non-string fallbackWhenUnavailable and limitations", () => {
      assert.deepEqual(paths({ ...validManifest(), fallbackWhenUnavailable: 1, limitations: [] }), [
        "$.fallbackWhenUnavailable",
        "$.limitations",
      ]);
    });

    it("rejects a bad cost block field by field", () => {
      assert.deepEqual(
        paths({
          ...validManifest(),
          cost: { model: "huge", tokens: 1.5, wallSeconds: -1, money: "lots" },
        }),
        ["$.cost.model", "$.cost.tokens", "$.cost.wallSeconds", "$.cost.money"],
      );
    });

    it("rejects negative tokens, a non-numeric wallSeconds and a non-object cost", () => {
      assert.deepEqual(paths({ ...validManifest(), cost: { tokens: -1, wallSeconds: "5" } }), [
        "$.cost.tokens",
        "$.cost.wallSeconds",
      ]);
      assert.deepEqual(paths({ ...validManifest(), cost: [] }), ["$.cost"]);
    });

    it("rejects a non-finite wallSeconds", () => {
      assert.deepEqual(paths({ ...validManifest(), cost: { wallSeconds: Number.NaN } }), [
        "$.cost.wallSeconds",
      ]);
    });

    it("accepts zero tokens and zero wallSeconds", () => {
      assert.deepEqual(
        validateCapability({ ...validManifest(), cost: { tokens: 0, wallSeconds: 0 } }),
        [],
      );
    });

    it("rejects a bad modelProfile entry", () => {
      assert.deepEqual(
        paths({
          ...validManifest(),
          modelProfile: { default: { model: 1, thinking: "extreme" }, other: "x" },
        }),
        ["$.modelProfile.default.model", "$.modelProfile.default.thinking", "$.modelProfile.other"],
      );
      assert.deepEqual(paths({ ...validManifest(), modelProfile: [] }), ["$.modelProfile"]);
    });

    it("rejects a bad oracle", () => {
      assert.deepEqual(paths({ ...validManifest(), oracle: { kind: "vibes", description: 1 } }), [
        "$.oracle.kind",
        "$.oracle.description",
      ]);
      assert.deepEqual(paths({ ...validManifest(), oracle: null }), ["$.oracle"]);
    });
  });

  describe("additionalProperties: false", () => {
    it("rejects an unknown top-level property", () => {
      assert.deepEqual(validateCapability({ ...validManifest(), emits_derivation: "required" }), [
        { path: "$.emits_derivation", message: "is not an allowed property" },
      ]);
    });

    it("rejects unknown properties in cost, oracle and modelProfile entries", () => {
      assert.deepEqual(
        paths({
          ...validManifest(),
          cost: { wall_s: 5 },
          oracle: { extra: 1 },
          modelProfile: { default: { effort: "x" } },
        }),
        ["$.cost.wall_s", "$.modelProfile.default.effort", "$.oracle.extra"],
      );
    });

    it("allows arbitrary profile names in modelProfile", () => {
      assert.deepEqual(
        validateCapability({ ...validManifest(), modelProfile: { anything: {}, goes: {} } }),
        [],
      );
    });
  });

  describe("#15 criterion 1: reports every problem rather than throwing", () => {
    it("returns the exact list for a manifest with several defects", () => {
      const manifest = {
        capability: "Lit-Search",
        namespace: "Bad NS",
        version: "",
        kind: "tool",
        produces: ["source", "nope"],
        consumes: "question",
        emitsDerivation: "required",
        network: "none",
        cost: { tokens: -3 },
        surprise: true,
      };
      assert.deepEqual(validateCapability(manifest), [
        { path: "$.description", message: "is required" },
        { path: "$.determinism", message: "is required" },
        {
          path: "$.capability",
          message: `must match ${CAPABILITY_ID_PATTERN}, for example lit.search`,
        },
        { path: "$.namespace", message: `must match ${NAMESPACE_PATTERN}` },
        { path: "$.version", message: "must be a non-empty string" },
        { path: "$.kind", message: "must be one of: primitive, method, chain" },
        { path: "$.produces[1]", message: `unknown entity kind: nope` },
        { path: "$.consumes", message: "must be an array of entity kinds" },
        { path: "$.cost.tokens", message: "must be an integer >= 0" },
        { path: "$.surprise", message: "is not an allowed property" },
      ]);
    });

    it("does not throw on hostile input", () => {
      for (const input of [undefined, null, 0, "x", [], () => 1, Symbol("s"), 10n]) {
        assert.doesNotThrow(() => validateCapability(input));
      }
      const circular: Record<string, unknown> = { ...validManifest() };
      circular.self = circular;
      assert.doesNotThrow(() => validateCapability(circular));
    });
  });

  describe("non-object input", () => {
    for (const [label, input] of [
      ["null", null],
      ["undefined", undefined],
      ["a string", "lit.search"],
      ["a number", 1],
      ["an array", [validManifest()]],
    ] as const) {
      it(`rejects ${label}`, () => {
        assert.deepEqual(validateCapability(input), [
          { path: "$", message: "capability manifest must be an object" },
        ]);
        assert.equal(isValidCapability(input), false);
      });
    }
  });
});

// A loose view of the schema: the drift test navigates it by known property names.
// biome-ignore lint/suspicious/noExplicitAny: schema nodes are navigated dynamically
type SchemaNode = any;

describe("capability validator and capability.schema.json cannot drift", () => {
  const schema = JSON.parse(
    readFileSync(new URL("../schemas/capability.schema.json", import.meta.url), "utf8"),
  ) as {
    required: string[];
    properties: Record<string, SchemaNode>;
    $defs: { entityKindArray: { items: { enum: string[] } } };
  };
  const sorted = (values: readonly string[]) => [...values].sort();

  it("uses the schema's id and namespace patterns", () => {
    assert.equal(CAPABILITY_ID_PATTERN, schema.properties.capability.pattern);
    assert.equal(NAMESPACE_PATTERN, schema.properties.namespace.pattern);
  });

  it("uses the schema's namespace enum", () => {
    assert.deepEqual(sorted(CAPABILITY_NAMESPACES), sorted(schema.properties.namespace.enum));
  });

  it("uses the schema's enums", () => {
    assert.deepEqual(sorted(DETERMINISM_VALUES), sorted(schema.properties.determinism.enum));
    assert.deepEqual(sorted(CAPABILITY_KINDS), sorted(schema.properties.kind.enum));
    assert.deepEqual(
      sorted(EMITS_DERIVATION_VALUES),
      sorted(schema.properties.emitsDerivation.enum),
    );
    assert.deepEqual(sorted(NETWORK_VALUES), sorted(schema.properties.network.enum));
    assert.deepEqual(sorted(MODEL_TIERS), sorted(schema.properties.cost.properties.model.enum));
    assert.deepEqual(sorted(MONEY_LEVELS), sorted(schema.properties.cost.properties.money.enum));
    assert.deepEqual(sorted(ORACLE_KINDS), sorted(schema.properties.oracle.properties.kind.enum));
    assert.deepEqual(
      sorted(THINKING_LEVELS),
      sorted(schema.properties.modelProfile.additionalProperties.properties.thinking.enum),
    );
    assert.deepEqual(sorted(ALL_ENTITY_KINDS), sorted(schema.$defs.entityKindArray.items.enum));
  });

  it("requires exactly the schema's required fields", () => {
    const missing = validateCapability({}).map((problem) => problem.path.replace("$.", ""));
    assert.deepEqual(sorted(missing), sorted(schema.required));
  });

  it("allows exactly the schema's top-level properties", () => {
    const probes = Object.keys(schema.properties).filter((key) => !schema.required.includes(key));
    for (const key of probes) {
      const problems = validateCapability({ ...validManifest(), [key]: undefined });
      assert.ok(
        problems.every((problem) => problem.message !== "is not an allowed property"),
        `${key} is a schema property but the validator calls it unknown`,
      );
    }
    assert.deepEqual(paths({ ...validManifest(), notInSchema: 1 }), ["$.notInSchema"]);
  });

  it("agrees with the schema's example values on the pattern boundary", () => {
    const id = new RegExp(schema.properties.capability.pattern);
    for (const ok of ["lit.search", "evidence.extract_claims"]) {
      assert.ok(id.test(ok));
      assert.deepEqual(validateCapability({ ...validManifest(), capability: ok }), []);
    }
  });
});
