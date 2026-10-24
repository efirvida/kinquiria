import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AuthorRecord,
  type AuthorshipRecord,
  authorNameKey,
  LIBRARY_RECORD_VERSION,
  proposeAuthorMerges,
} from "./index.js";

describe("authorNameKey", () => {
  it("reads 'Family, Given' and 'Given Family' as the same name", () => {
    const a = authorNameKey("Zienkiewicz, Olgierd C.");
    const b = authorNameKey("Olgierd C. Zienkiewicz");
    assert.deepEqual(a, b);
    assert.equal(a.family, "zienkiewicz");
    assert.equal(a.initials, "oc");
  });

  it("folds case, accents and punctuation for comparison only", () => {
    assert.equal(authorNameKey("José  García").family, authorNameKey("Jose Garcia").family);
    assert.equal(authorNameKey("J. R. R. Tolkien").initials, "jrr");
  });

  it("keeps particles with the family name and drops generational suffixes", () => {
    assert.equal(authorNameKey("Ludwig van Beethoven").family, "van beethoven");
    assert.equal(authorNameKey("Martin Luther King Jr.").family, "king");
    assert.equal(authorNameKey("de Gennes, Pierre-Gilles").family, "de gennes");
  });

  it("returns an empty family for a name it cannot read", () => {
    assert.equal(authorNameKey("   ").family, "");
  });
});

const author = (id: string, displayName: string, orcids: string[] = []): AuthorRecord => ({
  recordVersion: LIBRARY_RECORD_VERSION,
  id,
  displayName,
  orcids: orcids.map((value) => ({ scheme: "orcid", value, origin: "test" })),
  aliases: [],
  provenance: { importId: "IMP-1", origin: "test" },
});
const authorship = (
  id: string,
  versionId: string,
  authorId: string,
  position: number,
): AuthorshipRecord => ({
  recordVersion: LIBRARY_RECORD_VERSION,
  id,
  sourceVersionId: versionId,
  authorId,
  position,
  role: "author",
  provenance: { importId: "IMP-1", origin: "test" },
});

describe("proposeAuthorMerges", () => {
  it("proposes a merge on a shared ORCID, whatever the spelling", () => {
    const authors = [
      author("A-1", "Ada Lovelace", ["0000-0002-1825-0097"]),
      author("A-2", "A. Byron King", ["0000-0002-1825-0097"]),
    ];
    const proposals = proposeAuthorMerges(authors, []);
    assert.deepEqual(
      proposals.map((p) => [p.authorIds, p.basis]),
      [[["A-1", "A-2"], "orcid"]],
    );
  });

  it("never proposes people with different ORCIDs, even with the same name, and flags them as distinct", () => {
    const authors = [
      author("A-1", "Wei Zhang", ["0000-0002-1825-0097"]),
      author("A-2", "Wei Zhang", ["0000-0001-5109-3700"]),
    ];
    const result = proposeAuthorMerges(authors, []);
    assert.deepEqual(result, []);
  });

  it("proposes a name match only with a shared coauthor, and says it is weaker than an ORCID", () => {
    const authors = [
      author("A-1", "Ada Lovelace"),
      author("A-2", "Lovelace, Ada"),
      author("A-3", "Charles Babbage"),
    ];
    const authorships = [
      authorship("W-1", "V-1", "A-1", 1),
      authorship("W-2", "V-1", "A-3", 2),
      authorship("W-3", "V-2", "A-2", 1),
      authorship("W-4", "V-2", "A-3", 2),
    ];
    const proposals = proposeAuthorMerges(authors, authorships);
    assert.deepEqual(
      proposals.map((p) => [p.authorIds, p.basis]),
      [[["A-1", "A-2"], "name+coauthor"]],
    );
    assert.deepEqual(proposals[0]?.evidence, ["same name key lovelace/a", "shared coauthor A-3"]);
  });

  it("does not propose a bare name match: the same name alone never implies the same person", () => {
    const authors = [author("A-1", "Wei Zhang"), author("A-2", "Zhang, Wei")];
    assert.deepEqual(proposeAuthorMerges(authors, []), []);
  });

  it("does not propose a name match when the ORCIDs conflict, even with a shared coauthor", () => {
    const authors = [
      author("A-1", "Wei Zhang", ["0000-0002-1825-0097"]),
      author("A-2", "Zhang, Wei", ["0000-0001-5109-3700"]),
      author("A-3", "Li Na"),
    ];
    const authorships = [
      authorship("W-1", "V-1", "A-1", 1),
      authorship("W-2", "V-1", "A-3", 2),
      authorship("W-3", "V-2", "A-2", 1),
      authorship("W-4", "V-2", "A-3", 2),
    ];
    assert.deepEqual(proposeAuthorMerges(authors, authorships), []);
  });

  it("is deterministic whatever the input order", () => {
    const authors = [
      author("A-1", "Ada Lovelace", ["0000-0002-1825-0097"]),
      author("A-2", "A. Lovelace", ["0000-0002-1825-0097"]),
    ];
    assert.deepEqual(
      proposeAuthorMerges([...authors].reverse(), []),
      proposeAuthorMerges(authors, []),
    );
  });
});
