/** The protocol of the package to deposit (ADR-0093). Browser-safe. */
import { empty } from "./common-schemas.js";
import { array, bool, int, lit, nonEmpty, object, oneOf, str } from "./schema.js";

const path = nonEmpty();

/** The fourteen roles of CRediT (ANSI/NISO Z39.104-2022), by the name each has in its address. */
export const CREDIT_ROLES = [
  "conceptualization",
  "data-curation",
  "formal-analysis",
  "funding-acquisition",
  "investigation",
  "methodology",
  "project-administration",
  "resources",
  "software",
  "supervision",
  "validation",
  "visualization",
  "writing-original-draft",
  "writing-review-editing",
] as const;
export const DEPOSIT_PARTS = [
  "data",
  "code",
  "results",
  "environment",
  "plan",
  "references",
  "manuscript",
  "other",
] as const;
export const DATA_LICENCES = ["CC-BY-4.0", "CC0-1.0"] as const;
export const CODE_LICENCES = ["MIT", "BSD-3-Clause", "Apache-2.0", "GPL-3.0-or-later"] as const;
/** Anybody gets the data, who asks for them, or nobody. */
export const DEPOSIT_WAYS = ["open", "request", "closed"] as const;
/**
 * What to look at in a file before it is public: e-mail addresses, a folder of this computer, something like a password. Of an
 * article of the library: that it says it has a Creative Commons licence (`licensed`), that anybody can read it (`open`), or that
 * nobody says so (`theirs`).
 */
export const FILE_SAYS = ["mail", "folder", "key", "licensed", "open", "theirs"] as const;
export const STATEMENTS = ["availability", "contributions"] as const;

/** An ORCID as it is written, with its check digit right (ISO 7064 MOD 11-2). */
export function isOrcid(text: string): boolean {
  if (!/^(\d{4}-){3}\d{3}[\dX]$/.test(text)) return false;
  const digits = text.replaceAll("-", "");
  let total = 0;
  for (const digit of digits.slice(0, -1)) total = (total + Number(digit)) * 2;
  const check = (12 - (total % 11)) % 11;
  return digits.at(-1) === (check === 10 ? "X" : String(check));
}

const licence = <const T extends readonly string[]>(all: T) => oneOf(["", ...all] as const);
const about = {
  title: str(),
  description: str(),
  /** Empty until the person chooses one. */
  dataLicence: licence(DATA_LICENCES),
  codeLicence: licence(CODE_LICENCES),
  way: oneOf(DEPOSIT_WAYS),
  /** Where it is, once a repository has it; and why it is not open. */
  place: str(),
  reason: str(),
};
const people = array(object({ name: nonEmpty(), orcid: str(), roles: array(oneOf(CREDIT_ROLES)) }));

export const DEPOSIT_METHODS = {
  /**
   * What the package would hold and what is said of it. A part `goes` whole or not at all, and in it each file; a file that has
   * something like a password, and data with e-mail addresses, stay out until the person puts them in. `lacks`: what to look at
   * before it is deposited; nothing of it stops the package.
   */
  "deposit.read": {
    params: object({}),
    result: object(
      {
        ...about,
        people,
        parts: array(
          object(
            {
              id: oneOf(DEPOSIT_PARTS),
              goes: bool(),
              files: array(
                object(
                  { path: nonEmpty(), bytes: int(), goes: bool(), says: array(oneOf(FILE_SAYS)) },
                  /** The title of a kept result, or of an article. */
                  { title: nonEmpty() },
                ),
              ),
            },
            /**
             * The environment's name; when the plan was fixed; how many references the work uses, and how many passages its
             * claims quote. The files of `references` are the articles, which stay out until the person puts them in.
             */
            { name: nonEmpty(), at: nonEmpty(), references: int(), passages: int() },
          ),
        ),
        lacks: array(
          object(
            {
              what: oneOf([
                "title",
                "description",
                "dataLicence",
                "codeLicence",
                "people",
                "environment",
                "reads",
                "says",
                "oldData",
                "notSame",
                "notRun",
              ] as const),
            },
            {
              path: nonEmpty(),
              /** What `path` reads, and stays out. */
              reads: nonEmpty(),
              /** A result that was made with data that changed since, by its title, and those data; or an article that goes in. */
              title: nonEmpty(),
              data: array(nonEmpty()),
              says: oneOf(FILE_SAYS),
              count: int(),
              of: int(),
            },
          ),
        ),
        /** What the manuscript would say, in the language of the texts; empty while something of it is not said. */
        statements: object({ availability: str(), contributions: str() }),
        manuscripts: array(path),
      },
      {
        /** The manuscript the person says is the main one. */
        main: path,
        /** The project has more files than are looked at. */
        truncated: lit(true),
        making: object({ done: int(), of: int() }),
        made: object(
          { at: nonEmpty(), folder: nonEmpty(), files: int(), bytes: int() },
          {
            /** The same in one file; absent when it does not fit in one. */
            zip: nonEmpty(),
            changed: lit(true),
          },
        ),
        failed: object({ at: nonEmpty(), problem: nonEmpty() }),
      },
    ),
  },
  /** Keeps what the person says. What is absent stays as it was. */
  "deposit.save": {
    params: object(
      {},
      {
        title: str(),
        description: str(),
        dataLicence: about.dataLicence,
        codeLicence: about.codeLicence,
        way: about.way,
        place: str(),
        reason: str(),
        people,
        part: object({ id: oneOf(DEPOSIT_PARTS), goes: bool() }),
        file: object({ path: nonEmpty(), goes: bool() }),
      },
    ),
    result: empty,
  },
  /** Makes the folder and its .zip in the place of the ones made before. It answers when it began. */
  "deposit.make": { params: object({}), result: empty },
  "deposit.stop": { params: object({}), result: empty },
  /** Suggests a statement in a manuscript, before its references. `rejected` when it has a section with that title. */
  "deposit.statement.put": {
    params: object({ path, which: oneOf(STATEMENTS) }),
    result: object({ path, proposalId: nonEmpty() }),
  },
} as const;

export const DEPOSIT_EVENTS = {
  /** The package began, went on or ended, or what is said of it changed. */
  "deposit.changed": object({}),
} as const;
