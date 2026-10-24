import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatQuery, parseQuery } from "./index.js";

describe("parseQuery", () => {
  it("parses terms, phrases, AND, OR, NOT and parentheses with NOT > AND > OR", () => {
    const query = parseQuery('"finite element" AND (mesh OR grid) NOT linear');
    assert.equal(formatQuery(query), '("finite element" AND (mesh OR grid) AND NOT linear)');
  });

  it("treats adjacency as AND and OR as the loosest operator", () => {
    assert.equal(formatQuery(parseQuery("a b OR c")), "((a AND b) OR c)");
  });

  it("reads field prefixes", () => {
    const query = parseQuery("title:mesh author:Zienkiewicz");
    assert.equal(formatQuery(query), "(title:mesh AND author:Zienkiewicz)");
  });

  it("rejects what it cannot read instead of guessing", () => {
    for (const bad of ["", "   ", "(a OR b", "a AND", "NOT", '"unterminated', "a OR OR b", ")"]) {
      assert.throws(() => parseQuery(bad), /invalid query/, JSON.stringify(bad));
    }
  });

  it("is case-sensitive for operators so a lowercase 'and' is just a word", () => {
    assert.equal(formatQuery(parseQuery("salt and pepper")), "(salt AND and AND pepper)");
  });
});
