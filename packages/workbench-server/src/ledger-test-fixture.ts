/**
 * A ledger that holds what docs/design/mockups/ledger.html draws, committed through the real `FileLedger` as a review
 * would: 24 claims (the ten rows the mockup shows, then fourteen more), their evidence, checks on every dimension,
 * revisions, findings in each stage of their lifecycle, and drafts. Not a test file: the server tests and the UI tests
 * seed the same ledger.
 *
 * Differences from the mockup that the ledger's own model forces, each recorded in ADR-0056's note of 2026-12-23: a
 * draft is a staged file, so it has no revisions beyond the first and no failed checks to answer; a claim is never
 * "retracted" (only sources are).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOCATOR_PROCEDURES } from "@kinquiria/harness";
import { FileLedger, revisionHash, sha256Hex } from "@kinquiria/ledger";

type Dimension =
  | "locator-validity"
  | "semantic-support"
  | "execution-reproduction"
  | "methodological-assessment";
type Outcome = "pass" | "fail" | "inconclusive" | "not_run";

interface CheckSpec {
  readonly dimension: Dimension;
  readonly outcome: Outcome;
  readonly by: string;
  /** How long before the seed the check was admitted. */
  readonly minutesAgo: number;
  /** The claim revision it examined, one-based; the last by default. Another than the last makes it history. */
  readonly revision?: number;
  /** On the claim's first evidence link instead of the claim. */
  readonly onLink?: boolean;
}

interface ClaimSpec {
  readonly id: string;
  readonly text: string;
  readonly scope: string;
  readonly revisions: number;
  /** The relation of each evidence link, in order. */
  readonly links: readonly ("supports" | "refutes" | "mentions")[];
  readonly checks: readonly CheckSpec[];
  /** Links that point at something else than the source, by their place. */
  /** The source of each link, in order; Okonkwo's when it is not said. */
  readonly from?: readonly SourceId[];
  readonly own?: Readonly<
    Record<number, { readonly kind: "run" | "artifact"; readonly id: string }>
  >;
  /** A draft is a staged file, not an admitted claim. */
  readonly draft?: {
    /** What looking for each passage gave, in the order of the links; the last one goes for the rest. */
    readonly locator: Outcome | readonly Outcome[] | undefined;
    readonly by?: string;
  };
}

/** The rule passages are looked for with today; C-012 was checked with an older one. */
const LOOKED = LOCATOR_PROCEDURES.pdfjs;
const SINGLE = "Single-lap joints";
const DCB = "DCB and MMB coupons";
const SCARF = "Scarf repair";
const HOUR = 60;
const DAY = 24 * HOUR;

const locator = (outcome: Outcome, minutesAgo = 3 * DAY): CheckSpec => ({
  dimension: "locator-validity",
  outcome,
  by: "locator-check 0.4",
  minutesAgo,
  onLink: true,
});
const semantic = (outcome: Outcome, minutesAgo: number, by = "agent panel"): CheckSpec => ({
  dimension: "semantic-support",
  outcome,
  by,
  minutesAgo,
});
const execution = (outcome: Outcome, minutesAgo: number, by = "run r-0412"): CheckSpec => ({
  dimension: "execution-reproduction",
  outcome,
  by,
  minutesAgo,
});
const method = (outcome: Outcome, minutesAgo: number, by = "Priya Nair"): CheckSpec => ({
  dimension: "methodological-assessment",
  outcome,
  by,
  minutesAgo,
});

/** The ten rows of the mockup, then fourteen more: ids ascend, so the first page is the mockup's. */
export const LEDGER_CLAIMS: readonly ClaimSpec[] = [
  {
    id: "C-004",
    text: "Mean fatigue life of the adhesive joints exceeds the baseline by at least 30 % under variable-amplitude loading",
    scope: SINGLE,
    revisions: 3,
    links: ["supports", "supports"],
    checks: [locator("pass"), semantic("inconclusive", 1 * DAY)],
    own: { 1: { kind: "artifact", id: "A-0001" } },
  },
  {
    id: "C-007",
    text: "Secant stiffness loss precedes visible crack initiation in digital image correlation",
    scope: SINGLE,
    revisions: 5,
    links: ["supports", "supports", "supports", "supports"],
    checks: [
      locator("pass"),
      semantic("pass", 4 * DAY),
      execution("pass", 5 * DAY),
      method("inconclusive", 3 * DAY),
    ],
    own: { 3: { kind: "run", id: "R-0001" } },
  },
  {
    id: "C-011",
    text: "Rainflow counting predicts block-spectrum life of bonded joints within a factor of 2",
    scope: SINGLE,
    revisions: 4,
    links: ["supports", "refutes", "refutes"],
    from: ["S-0003", "S-0004", "S-0002"],
    checks: [
      locator("pass"),
      // Raised on r1, the claim is r4 now: addressed, nobody has re-checked it.
      { ...semantic("fail", 2 * DAY), revision: 1, by: "Tomás Herrera" },
    ],
  },
  {
    id: "C-012",
    text: "Mode mixity has no significant effect on the fatigue threshold energy release rate",
    scope: DCB,
    revisions: 2,
    links: ["supports", "supports", "supports"],
    checks: [locator("pass"), semantic("pass", 4 * DAY)],
  },
  {
    id: "C-015",
    text: "A bond-line thickness between 0.1 and 0.3 mm does not change the life ratio",
    scope: SINGLE,
    revisions: 1,
    links: [],
    checks: [],
    draft: { locator: undefined },
  },
  {
    id: "C-016",
    text: "Cohesive-zone parameters calibrated on mode I data transfer to mixed-mode fatigue",
    scope: DCB,
    revisions: 6,
    links: ["supports", "supports"],
    checks: [locator("pass"), semantic("inconclusive", 6 * DAY), execution("pass", 5 * DAY)],
  },
  {
    id: "C-018",
    text: "A 0.2 mm bond-line maximises the fatigue life of the scarf repair",
    scope: SCARF,
    revisions: 2,
    links: ["supports"],
    checks: [locator("pass"), semantic("inconclusive", 6 * DAY)],
  },
  {
    id: "C-019",
    text: "Humidity ageing shifts the S–N slope of the adhesive joint by less than 10 %",
    scope: SINGLE,
    revisions: 1,
    links: ["supports", "mentions"],
    from: ["S-0002", "S-0001"],
    checks: [],
    draft: { locator: "pass", by: "locator-check 0.4" },
  },
  {
    id: "C-021",
    text: "Static strength of the scarf repair recovers at least 90 % of the pristine joint",
    scope: SCARF,
    revisions: 4,
    links: ["supports", "supports", "supports"],
    checks: [
      locator("pass"),
      semantic("pass", 3 * DAY),
      execution("pass", 2 * DAY),
      method("pass", 1 * DAY, "Tomás Herrera"),
      // A failing check on r1 that a later revision answered, and that the passing check on r4 confirms.
      { ...semantic("fail", 9 * DAY, "Priya Nair"), revision: 1 },
    ],
  },
  {
    id: "C-023",
    text: "Cycle-block loading underestimates damage relative to rainflow-counted spectra",
    scope: SINGLE,
    revisions: 3,
    links: ["supports", "supports"],
    checks: [
      locator("pass"),
      semantic("pass", 3 * DAY),
      execution("inconclusive", 2 * DAY, "run r-0409"),
    ],
  },
  ...Array.from({ length: 14 }, (_, index): ClaimSpec => {
    const number = 24 + index;
    const draft = index % 5 === 4;
    return {
      id: `C-${String(number).padStart(3, "0")}`,
      text: `Filler claim ${number}: the coupon series ${index + 1} keeps its stiffness under the stated loading`,
      scope: [SINGLE, DCB, SCARF][index % 3] as string,
      revisions: 1 + (index % 3),
      links: index % 4 === 0 ? [] : ["supports"],
      checks:
        draft || index % 4 === 0
          ? []
          : [locator("pass"), semantic(index % 2 === 0 ? "pass" : "not_run", 7 * DAY)]
              .filter((c) => c.outcome !== "not_run")
              .concat(
                // One claim of the second page has a finding nobody has answered: a failing check on its last revision.
                index === 1 ? [method("fail", 1 * DAY)] : [],
              ),
      ...(draft ? { draft: { locator: "pass" as Outcome, by: "locator-check 0.4" } } : {}),
    };
  }),
];

const SOURCES = [
  { id: "S-0001", title: "Okonkwo et al. 2019" },
  { id: "S-0002", title: "Moreau et al. 2017" },
  { id: "S-0003", title: "Haverkamp et al. 2018" },
  { id: "S-0004", title: "Duarte et al. 2023" },
] as const;
type SourceId = (typeof SOURCES)[number]["id"];

interface Admitted {
  readonly hashes: string[];
}

/** Commits the claims into the ledger kept at `root`, as of `now`: each change one transaction with one event. */
export async function seedLedger(
  root: string,
  now: Date = new Date(),
  claims: readonly ClaimSpec[] = LEDGER_CLAIMS,
): Promise<void> {
  mkdirSync(join(root, "ledger"), { recursive: true });
  const ledger = new FileLedger(root);
  let serial = 0;
  const stamp = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();
  const commit = async (
    kind: string,
    dir: string,
    id: string,
    fields: Record<string, unknown>,
    options: {
      base?: string;
      minutesAgo: number;
      author: string;
      used?: readonly { kind: "run" | "source"; id: string }[];
    },
  ): Promise<string> => {
    const content = { schemaVersion: 1, kind, id, ...fields };
    const bytes = `${JSON.stringify(content, null, 2)}\n`;
    const hash = sha256Hex(bytes);
    const path = `${dir}/${id}.json`;
    const tx = `tx-ledger-fixture-${++serial}`;
    const ts = stamp(options.minutesAgo);
    const result = await ledger.commitTransaction({
      transaction: {
        schemaVersion: 1,
        transactionId: tx,
        phase: "commit",
        ts,
        author: { id: options.author },
        baseRevisions: [],
        canonicalization: "canonical-json.v1",
        eventId: tx,
        changes: [
          {
            path,
            operation: options.base === undefined ? "create" : "replace",
            ...(options.base === undefined ? {} : { baseByteHash: options.base }),
            newByteHash: hash,
            newCanonicalHash: revisionHash(content),
          },
        ],
      },
      event: {
        schemaVersion: 1,
        id: tx,
        ts,
        type: "derivation",
        activity: { kind: "synthesis", instrument: "ledger-fixture@1", capabilityVersion: "1" },
        used: options.used ?? [],
        generated: [{ kind, id }],
        agent: { id: options.author },
        outcome: "success",
      },
      contents: { [path]: bytes },
    });
    if (!result.accepted) throw new Error(`ledger fixture: ${result.problems.join("; ")}`);
    return hash;
  };

  const sourceHashes = new Map<string, string>();
  for (const { id, title } of SOURCES)
    sourceHashes.set(
      id,
      await commit(
        "source",
        "sources",
        id,
        { title },
        { minutesAgo: 40 * DAY, author: "importer" },
      ),
    );
  await commit(
    "run",
    "runs",
    "R-0001",
    { title: "fatigue-sn-fit" },
    { minutesAgo: 39 * DAY, author: "agent" },
  );
  await commit(
    "artifact",
    "artifacts",
    "A-0001",
    { title: "Life ratio against thickness" },
    { minutesAgo: 38 * DAY, author: "agent", used: [{ kind: "run", id: "R-0001" }] },
  );
  const sourceOf = (spec: ClaimSpec, index: number) => ({
    kind: "source",
    id: spec.from?.[index] ?? SOURCES[0].id,
  });
  const linkOf = (
    claimId: string,
    index: number,
    relation: string,
    target: { kind: string; id: string },
  ) => ({
    claimId,
    relation,
    target,
    locator: {
      assetId: `sha256:${"a".repeat(64)}`,
      selectors: [
        {
          type: "FragmentSelector",
          conformsTo: "http://tools.ietf.org/rfc/rfc3778",
          value: `page=${6 + index}`,
        },
        {
          type: "TextQuoteSelector",
          exact: `The reported effect of ageing is stated on this page (${claimId}, link ${index + 1}).`,
        },
      ],
    },
  });

  for (const spec of claims) {
    if (spec.draft !== undefined) {
      const dir = join(root, "claims", "draft");
      mkdirSync(dir, { recursive: true });
      const outcomes = [spec.draft.locator ?? []].flat();
      const pieces = spec.links.map((relation, index) => {
        const from = sourceOf(spec, index);
        const evidence = {
          id: `E-${spec.id}-${index + 1}`,
          ...linkOf(spec.id, index, relation, from),
        };
        // The revisions a draft is staged with (`DraftClaims.stage`), so a person can accept it.
        const subject = {
          kind: "evidence-link",
          id: evidence.id,
          revision: sha256Hex(
            `${JSON.stringify({ ...evidence, schemaVersion: 1, kind: "evidence-link" }, null, 2)}\n`,
          ),
        };
        const target = { ...from, revision: sourceHashes.get(from.id) as string };
        const outcome = outcomes[index] ?? outcomes.at(-1);
        return {
          evidence,
          subject,
          target,
          ...(outcome === undefined
            ? {}
            : {
                locatorCheck: {
                  id: `K-${spec.id}-locator${index === 0 ? "" : `-${index + 1}`}`,
                  dimension: "locator-validity",
                  subject,
                  inputs: [target],
                  procedure: LOOKED,
                  performedBy: {
                    id: spec.draft?.by ?? "locator-check 0.4",
                    exposure: "mechanical",
                  },
                  outcome,
                  reason:
                    outcome === "pass"
                      ? "The quoted passage is on the page the locator names."
                      : "The words are not on this page.",
                  limitations: [],
                },
              }),
        };
      });
      const [first, ...also] = pieces;
      writeFileSync(
        join(dir, `${spec.id}.json`),
        `${JSON.stringify(
          {
            draftVersion: 1,
            path: `claims/draft/${spec.id}.json`,
            claim: { id: spec.id, text: spec.text, scope: spec.scope, questionIds: [] },
            problems: ["draft only: promotion requires a current matching locator-validity pass"],
            // The claim of a person has no evidence until some is found.
            ...first,
            ...(spec.draft.by === undefined ? { author: "person" } : {}),
            ...(also.length === 0 ? {} : { also }),
          },
          null,
          2,
        )}\n`,
      );
      continue;
    }
    const admitted: Admitted = { hashes: [] };
    for (let revision = 1; revision <= spec.revisions; revision++) {
      const base = admitted.hashes.at(-1);
      admitted.hashes.push(
        await commit(
          "claim",
          "claims",
          spec.id,
          { text: spec.text, scope: spec.scope, questionIds: ["Q-0001"], revision },
          {
            ...(base === undefined ? {} : { base }),
            minutesAgo: (30 - revision) * DAY,
            author: "agent",
          },
        ),
      );
    }
    const linkHashes: string[] = [];
    for (const [index, relation] of spec.links.entries())
      linkHashes.push(
        await commit(
          "evidence-link",
          "evidence-links",
          `E-${spec.id}-${index + 1}`,
          linkOf(spec.id, index, relation, spec.own?.[index] ?? sourceOf(spec, index)),
          {
            minutesAgo: 25 * DAY,
            author: "agent",
          },
        ),
      );
    for (const [index, check] of spec.checks.entries()) {
      const onLink = check.onLink === true && linkHashes.length > 0;
      const subject = onLink
        ? { kind: "evidence-link", id: `E-${spec.id}-1`, revision: linkHashes[0] as string }
        : {
            kind: "claim",
            id: spec.id,
            revision: admitted.hashes[(check.revision ?? spec.revisions) - 1] as string,
          };
      await commit(
        "check",
        "checks",
        `K-${spec.id}-${index + 1}`,
        {
          dimension: check.dimension,
          subject,
          inputs: [],
          procedure:
            check.dimension === "locator-validity" && spec.id !== "C-012"
              ? LOOKED
              : { id: check.dimension, version: "1" },
          performedBy: {
            id: check.by,
            exposure: "mechanical",
            ...(check.by === "agent panel" ? { model: "agent-model" } : {}),
          },
          outcome: check.outcome,
          reason: `${check.by} judged ${check.dimension} ${check.outcome}.`,
          limitations: [],
        },
        { minutesAgo: check.minutesAgo, author: check.by },
      );
    }
  }
}
