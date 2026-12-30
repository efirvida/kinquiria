import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AuthorDecisionRecord,
  type AuthorRecord,
  type AuthorshipRecord,
  authorNameKey,
  bibliometrics,
  type CatalogState,
  LIBRARY_RECORD_VERSION,
  proposeAuthorMerges,
  withPeople,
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
    assert.deepEqual(proposals[0]?.evidence, [
      "same name key lovelace/a",
      "shared coauthor Charles Babbage",
    ]);
  });

  it("does not propose a bare name match: the same name alone never implies the same person", () => {
    const authors = [author("A-1", "Wei Zhang"), author("A-2", "Zhang, Wei")];
    assert.deepEqual(proposeAuthorMerges(authors, []), []);
  });

  it("proposes records with one number in OpenAlex when their names agree, and never by the number alone", () => {
    const numbered = (id: string, name: string, number: string, orcids: string[] = []) => ({
      ...author(id, name, orcids),
      providerIds: [{ scheme: "openalex" as const, value: number, origin: "test" }],
    });
    const [proposal, ...rest] = proposeAuthorMerges(
      [
        numbered("A-1", "Wei Zhang", "A5001"),
        numbered("A-2", "W. Zhang", "A5001"),
        numbered("A-3", "Wen Zhang", "A5002"),
        numbered("A-4", "Zhang, Lin", "A5001"),
      ],
      [],
    );
    assert.deepEqual(proposal?.authorIds, ["A-1", "A-2"]);
    assert.equal(proposal?.basis, "name+openalex");
    assert.deepEqual(rest, []);
    // Another ORCID says more than the number.
    assert.deepEqual(
      proposeAuthorMerges(
        [
          numbered("A-1", "Wei Zhang", "A5001", ["0000-0002-1825-0097"]),
          numbered("A-2", "Wei Zhang", "A5001", ["0000-0001-5109-3700"]),
        ],
        [],
      ),
      [],
    );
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

/** Works signed by the given names, each author with a record of their own, as an import without ORCIDs makes them. */
function works(...signed: readonly (readonly string[])[]) {
  const authors: AuthorRecord[] = [];
  const authorships: AuthorshipRecord[] = [];
  signed.forEach((names, work) => {
    names.forEach((name, at) => {
      const id = `P-${String(authors.length + 1).padStart(4, "0")}`;
      authors.push(author(id, name));
      authorships.push(authorship(`H-${authors.length}`, `V-${work + 1}`, id, at + 1));
    });
  });
  return { authors, authorships };
}
const decision = (
  id: string,
  authorIds: readonly string[],
  what: AuthorDecisionRecord["decision"],
): AuthorDecisionRecord => ({
  recordVersion: LIBRARY_RECORD_VERSION,
  id,
  authorIds,
  decision: what,
  approvedBy: "human:ada",
  ts: "2026-12-24T00:00:00.000Z",
  provenance: { importId: "IMP-1", origin: "test" },
});

describe("the people of a library", () => {
  it("proposes one group for all the records of a name, and compares coauthors by name", () => {
    const { authors, authorships } = works(
      ["C. Okonkwo", "Lena Haverkamp"],
      ["Chidi Okonkwo", "L. Haverkamp"],
      ["C. Okonkwo", "Haverkamp, Lena"],
      ["C. Okonkwo", "Wei Zhang"],
    );
    const proposals = proposeAuthorMerges(authors, authorships);
    assert.deepEqual(
      proposals.map(({ authorIds, names, coauthors }) => [authorIds, names, coauthors]),
      [
        [["P-0001", "P-0003", "P-0005"], ["C. Okonkwo", "Chidi Okonkwo"], ["Lena Haverkamp"]],
        [
          ["P-0002", "P-0004", "P-0006"],
          ["Haverkamp, Lena", "L. Haverkamp", "Lena Haverkamp"],
          ["C. Okonkwo"],
        ],
      ],
    );
  });

  it("never proposes names that differ in full, two authors of one work, or two ORCIDs through a third", () => {
    const carla = works(["Carla Okonkwo", "Wei Zhang"], ["Chidi Okonkwo", "Wei Zhang"]);
    assert.deepEqual(
      proposeAuthorMerges(carla.authors, carla.authorships).map(({ names }) => names),
      [["Wei Zhang"]],
    );
    const siblings = works(["C. Okonkwo", "Chidi Okonkwo", "Wei Zhang"]);
    assert.deepEqual(proposeAuthorMerges(siblings.authors, siblings.authorships), []);
    // Two ORCIDs, and a record with none that agrees with both: it joins one of them, never the two.
    const three = works(
      ["C. Okonkwo", "Wei Zhang"],
      ["C. Okonkwo", "Li Na"],
      ["C. Okonkwo", "Wei Zhang", "Li Na"],
    );
    const orcid = (value: string) => [{ scheme: "orcid" as const, value, origin: "test" }];
    const authors = three.authors.map((record) =>
      record.id === "P-0001"
        ? { ...record, orcids: orcid("0000-0002-1825-0097") }
        : record.id === "P-0003"
          ? { ...record, orcids: orcid("0000-0001-5109-3700") }
          : record,
    );
    assert.deepEqual(
      proposeAuthorMerges(authors, three.authorships)
        .filter(({ names }) => names.includes("C. Okonkwo"))
        .map(({ authorIds }) => authorIds),
      [["P-0001", "P-0005"]],
    );
  });

  it("a decision answers the group, a new record is asked about alone, and a withdrawn one is asked again", () => {
    const { authors, authorships } = works(
      ["C. Okonkwo", "Wei Zhang"],
      ["Chidi Okonkwo", "Wei Zhang"],
      ["C. Okonkwo", "Wei Zhang"],
    );
    const okonkwo = (decisions: readonly AuthorDecisionRecord[]) =>
      proposeAuthorMerges(authors, authorships, decisions)
        .filter(({ names }) => names.includes("C. Okonkwo"))
        .map(({ authorIds }) => authorIds);
    const all = ["P-0001", "P-0003", "P-0005"];
    assert.deepEqual(okonkwo([]), [all]);
    assert.deepEqual(okonkwo([decision("AD-1", all, "same-person")]), []);
    assert.deepEqual(okonkwo([decision("AD-1", all, "different-people")]), []);
    assert.deepEqual(okonkwo([decision("AD-1", ["P-0001", "P-0003"], "same-person")]), [all]);
    assert.deepEqual(okonkwo([decision("AD-1", ["P-0001", "P-0003"], "different-people")]), [
      ["P-0001", "P-0005"],
    ]);
    assert.deepEqual(
      okonkwo([decision("AD-1", all, "same-person"), decision("AD-2", all, "undecided")]),
      [all],
    );
  });

  it("counts the joined records as one author and keeps what each work prints", () => {
    const { authors, authorships } = works(["C. Okonkwo"], ["Chidi Okonkwo"], ["Wei Zhang"]);
    const state = {
      authors,
      authorships,
      sources: ["1", "2", "3"].map((n) => ({
        id: `S-${n}`,
        title: n,
        keywordLabels: [],
        collectionIds: [],
      })),
      versions: ["1", "2", "3"].map((n) => ({
        id: `V-${n}`,
        sourceId: `S-${n}`,
        relations: [],
        assetIds: [],
      })),
      keywordLabels: [],
      edges: [],
      concepts: [],
      imports: [],
      mentions: [],
      pending: [],
    } as unknown as CatalogState;
    const rows = (recorded: CatalogState) =>
      bibliometrics(recorded).byAuthor.rows.map(({ label, count }) => [label, count]);
    assert.equal(rows(state).length, 3);
    assert.equal(withPeople(state), state);
    const joined = {
      ...state,
      authorDecisions: [decision("AD-1", ["P-0001", "P-0002"], "same-person")],
    };
    assert.deepEqual(rows(joined), [
      ["Chidi Okonkwo", 2],
      ["Wei Zhang", 1],
    ]);
    // The records themselves are not changed.
    assert.deepEqual(
      state.authors.map(({ displayName }) => displayName),
      ["C. Okonkwo", "Chidi Okonkwo", "Wei Zhang"],
    );
  });
});
