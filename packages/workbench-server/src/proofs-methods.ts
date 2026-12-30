/** The files of proofs (Lean, ADR-0085): what Lean says while they are written, and what the check found. Browser-safe: no Node import. */
import { array, type Infer, int, lit, nonEmpty, object, oneOf, str, variants } from "./schema.js";

/** Why there is no answer, the same for every question about a file. */
const NO_ANSWER = {
  not_installed: object({}),
  /** Reading a file runs what is written in it: the person has not said yes in this project. */
  ask: object({}),
  unavailable: object({ reason: nonEmpty() }),
  /** The text changed under the question. */
  superseded: object({}),
};

/**
 * `gap`: a `sorry` in its own proof. `rests`: on another theorem with a gap. `assumes`: on axioms that are not Lean's.
 * `error`: Lean does not accept it. `changed`: since it was checked. `none`: not checked.
 */
export const THEOREM_MARKS = [
  "proved",
  "gap",
  "rests",
  "assumes",
  "error",
  "changed",
  "none",
] as const;

const theorem = object(
  { name: nonEmpty(), state: oneOf(THEOREM_MARKS), line: int() },
  {
    /** The theorems with a gap it rests on; the axioms beyond Lean's; the line Lean does not accept. */
    through: array(nonEmpty()),
    axioms: array(nonEmpty()),
    errorLine: int(),
    /** How Lean reads it. */
    states: str(),
  },
);

const message = object({
  from: int(),
  to: int(),
  line: int(),
  severity: oneOf(["error", "warning", "information"] as const),
  text: str(),
});

const checked = object(
  {
    at: nonEmpty(),
    lean: nonEmpty(),
    /** `errors`: Lean does not accept the file. `refused`: its kernel does not. `failed`: no verdict. */
    state: oneOf(["checked", "errors", "refused", "failed"] as const),
    /** Whether it was made on the text that was asked about. */
    current: oneOf(["yes", "no"] as const),
  },
  { why: str() },
);

const place = { path: nonEmpty(), text: str(), line: int(), column: int() };

/**
 * How a theorem stands now, against what it was when a claim or an equation took it. `other`: it is proved, and it states something else.
 * `gap`: in it, or in what it uses (`through`). `refused`: Lean does not accept its file. `lost`: it is not there.
 */
export const PROOF_STANDINGS = [
  "proved",
  "gap",
  "assumes",
  "changed",
  "other",
  "refused",
  "lost",
] as const;

export const PROOFS_METHODS = {
  // What Lean says of a text, saved or not, once it has read it whole. `restart`: the person asks to start it again.
  "proofs.read": {
    params: object({ path: nonEmpty(), text: str() }, { restart: lit(true) }),
    result: variants("state", {
      read: object({ messages: array(message), theorems: array(theorem) }, { check: checked }),
      ...NO_ANSWER,
    }),
  },
  // What is left to prove at a place (a line and a column from 1). `outside`: it is not in a proof.
  "proofs.goals": {
    params: object(place),
    result: variants("state", {
      read: object({ goals: array(str()) }),
      outside: object({}),
      ...NO_ANSWER,
    }),
  },
  "proofs.complete": {
    params: object(place),
    result: variants("state", {
      read: object({
        items: array(object({ label: nonEmpty(), kind: nonEmpty() }, { detail: str() })),
      }),
      ...NO_ANSWER,
    }),
  },
  "proofs.hover": {
    params: object(place),
    result: variants("state", { read: object({ text: str() }), ...NO_ANSWER }),
  },
  // Where a name is defined: its place when it is in the same file, or the page that documents it when it is of Mathlib.
  "proofs.definition": {
    params: object(place),
    result: variants("state", {
      read: object({}, { line: int(), column: int(), page: str() }),
      ...NO_ANSWER,
    }),
  },
  // The theorems that are proved as their files are now: what a claim can rest on. No process of Lean runs.
  "proofs.list": {
    params: object({}),
    result: object({
      theorems: array(
        // `terms`: the definitions of the file it uses.
        object({ path: nonEmpty(), name: nonEmpty(), states: str(), terms: array(str()) }),
      ),
    }),
  },
  /**
   * The equations and the statements of the manuscript of a file and the theorem that proves each one. `equation` and `states` are the two texts
   * a person compared; `now` is the equation in the saved files, absent when no file has its label.
   */
  "proofs.ties": {
    params: object({ path: nonEmpty() }),
    result: object({
      ties: array(
        object(
          {
            label: nonEmpty(),
            equation: str(),
            path: nonEmpty(),
            name: nonEmpty(),
            states: str(),
            terms: array(str()),
            state: oneOf(PROOF_STANDINGS),
            by: nonEmpty(),
            at: nonEmpty(),
          },
          {
            lean: nonEmpty(),
            through: array(nonEmpty()),
            now: str(),
            /** The place of the equation, and the line of the theorem in its file. */
            file: nonEmpty(),
            line: int(),
            theoremLine: int(),
            /** It is a theorem or a lemma of the text, and not an equation. */
            statement: lit(true),
          },
        ),
      ),
    }),
  },
  // A person says that a theorem that is proved now states what the equation says, as they read it.
  "proofs.tie": {
    params: object({
      path: nonEmpty(),
      label: nonEmpty(),
      equation: nonEmpty(),
      theorem: object({ path: nonEmpty(), name: nonEmpty() }),
    }),
    result: object({}),
  },
  "proofs.untie": { params: object({ path: nonEmpty(), label: nonEmpty() }), result: object({}) },
  // The person lets Lean read the files of this project, on this computer.
  "proofs.allow": { params: object({}), result: object({}) },
  // Builds the saved file and says what each theorem rests on; `proofs.changed` says it ended.
  "proofs.check": { params: object({ path: nonEmpty() }), result: object({}) },
  "proofs.check.stop": { params: object({ path: nonEmpty() }), result: object({}) },
} as const;

export const PROOFS_EVENTS = {
  "proofs.changed": object({
    path: nonEmpty(),
    state: oneOf(["checking", "ended", "stopped"] as const),
  }),
  /** An equation of this manuscript was tied to its theorem, or not any more. */
  "proofs.ties.changed": object({ path: nonEmpty() }),
} as const;

export type ProofTheorem = Infer<typeof theorem>;
export type ProofMessage = Infer<typeof message>;
export type ProofCheck = Infer<typeof checked>;
