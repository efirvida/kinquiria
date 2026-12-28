/**
 * The equations of the manuscripts and the theorem that proves each one (ADR-0085 decision 4). Lean says that a proof holds;
 * that the theorem states what the equation says, only a person does. So a tie keeps the two texts they compared, and when
 * one of them is another now, it is said until somebody compares them again. An equation is known by its label.
 */
import { readFileSync } from "node:fs";
import { layoutPath } from "@kinquiria/core";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { labelledText, sameEquation } from "@kinquiria/formats";
import { isRecord } from "./common-schemas.js";
import { domainAsync, refusal } from "./errors.js";
import type { createManuscriptService } from "./manuscript.js";
import type { Methods } from "./methods.js";
import type { Signer } from "./person.js";
import { type ProofStanding, standingNow } from "./proofs.js";

interface Tie {
  readonly manuscript: string;
  readonly label: string;
  /** As it was compared. */
  readonly equation: string;
  readonly path: string;
  readonly name: string;
  readonly states: string;
  readonly terms: readonly string[];
  /** What the theorem meant, with every definition it uses. */
  readonly meaning: string;
  readonly by: string;
  readonly signed?: string;
  readonly at: string;
}
const TEXTS = [
  "manuscript",
  "label",
  "equation",
  "path",
  "name",
  "states",
  "meaning",
  "by",
  "at",
] as const satisfies readonly (keyof Tie)[];
const isTie = (value: unknown): value is Tie =>
  isRecord(value) &&
  TEXTS.every((key) => typeof value[key] === "string") &&
  (value.signed === undefined || typeof value.signed === "string") &&
  Array.isArray(value.terms) &&
  value.terms.every((term) => typeof term === "string");

export type EquationTies = ReturnType<typeof createEquationTies>;
export type TiedEquation = Methods["proofs.ties"]["result"]["ties"][number];

export function createEquationTies(options: {
  readonly projectDir: string;
  readonly now: () => Date;
  readonly signer: Signer;
  readonly manuscript: Pick<ReturnType<typeof createManuscriptService>, "structure" | "read">;
  readonly standing: (path: string, name: string) => Promise<ProofStanding>;
  readonly changed: (manuscript: string) => void;
}) {
  const { signer } = options;
  const file = () => layoutPath(options.projectDir, "equationTies");

  function load(): readonly Tie[] {
    let text: string;
    try {
      text = readFileSync(file(), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      value = undefined;
    }
    // Damaged, it is not read as "nothing is tied": what is written over cannot be brought back.
    if (!isRecord(value) || !Array.isArray(value.ties) || !value.ties.every(isTie))
      throw refusal(
        "rejected",
        "The file that says which theorem proves each equation cannot be read.",
      );
    return value.ties;
  }
  const place = ({ manuscript, label }: Tie) => JSON.stringify([manuscript, label]);
  const store = (ties: readonly Tie[]) =>
    writeWhole(
      file(),
      jsonText({ format: 1, ties: ties.toSorted((a, b) => (place(a) < place(b) ? -1 : 1)) }),
    );
  const rootOf = async (path: string) => (await options.manuscript.structure({ path })).root;
  const without = (manuscript: string, label: string) =>
    load().filter((one) => one.manuscript !== manuscript || one.label !== label);

  /** The ties of a manuscript, with each equation as its saved files have it and each theorem as it stands. */
  async function tiesOf(root: string): Promise<TiedEquation[]> {
    const ties = load().filter(({ manuscript }) => manuscript === root);
    if (ties.length === 0) return [];
    const { files, labels } = await options.manuscript.structure({ path: root });
    const texts = new Map(
      await Promise.all(
        files
          .filter((path) => labels.some((one) => one.file === path))
          .map(async (path) => [path, (await options.manuscript.read({ path })).text] as const),
      ),
    );
    return Promise.all(
      ties.map(async ({ label, equation, path, name, states, terms, meaning, by, signed, at }) => {
        const standing = standingNow(await options.standing(path, name), meaning);
        const where = labels.find((one) => one.name === label);
        const now = where && labelledText(texts.get(where.file) ?? "", label);
        return {
          label,
          equation,
          path,
          name,
          states,
          terms: [...terms],
          state: standing.state,
          by: signer.nameOf(by, signed),
          at,
          ...(standing.lean === undefined ? {} : { lean: standing.lean }),
          ...(standing.line === undefined ? {} : { theoremLine: standing.line }),
          ...(standing.through === undefined ? {} : { through: [...standing.through] }),
          ...(where === undefined || now === undefined
            ? {}
            : { now, file: where.file, line: where.line }),
        };
      }),
    );
  }

  return {
    tiesOf,
    list: ({ path }: Methods["proofs.ties"]["params"]) =>
      domainAsync(async () => ({ ties: await tiesOf(await rootOf(path)) })),
    tie: ({ path, label, equation, theorem }: Methods["proofs.tie"]["params"]) =>
      domainAsync(async () => {
        const manuscript = await rootOf(path);
        const { state, meaning, states, terms } = await options.standing(
          theorem.path,
          theorem.name,
        );
        if (state !== "proved" || meaning === undefined)
          throw refusal(
            "rejected",
            "{name} is not proved in {file} as it is now. Check the file with Lean first.",
            { name: theorem.name, file: theorem.path },
          );
        const signed = signer.signed();
        store([
          ...without(manuscript, label),
          {
            manuscript,
            label,
            equation,
            ...theorem,
            states: states ?? "",
            terms: terms ?? [],
            meaning,
            by: signer.person(),
            ...(signed === undefined ? {} : { signed }),
            at: options.now().toISOString(),
          },
        ]);
        options.changed(manuscript);
        return {};
      }),
    untie: ({ path, label }: Methods["proofs.untie"]["params"]) =>
      domainAsync(async () => {
        const manuscript = await rootOf(path);
        store(without(manuscript, label));
        options.changed(manuscript);
        return {};
      }),
    /** Every equation whose theorem proves it as the two are now, by the theorem. */
    async held(): Promise<ReadonlyMap<string, readonly { manuscript: string; label: string }[]>> {
      const held = new Map<string, { manuscript: string; label: string }[]>();
      for (const manuscript of new Set(load().map((one) => one.manuscript))) {
        const ties = await tiesOf(manuscript).catch(() => []);
        for (const { path, name, label, state, equation, now } of ties) {
          if (state !== "proved" || now === undefined || !sameEquation(equation, now)) continue;
          const key = theoremKey(path, name);
          held.set(key, [...(held.get(key) ?? []), { manuscript, label }]);
        }
      }
      return held;
    },
    /** The label has another name in every file of the manuscript. */
    async renamed(path: string, from: string, to: string): Promise<void> {
      const ties = load();
      if (!ties.some(({ label }) => label === from)) return;
      const manuscript = await rootOf(path);
      store(
        ties.map((one) =>
          one.manuscript === manuscript && one.label === from ? { ...one, label: to } : one,
        ),
      );
      options.changed(manuscript);
    },
    /** A file, or its folder, took another name. */
    moved(after: (path: string) => string): void {
      const ties = load();
      const next = ties.map((one) => ({
        ...one,
        manuscript: after(one.manuscript),
        path: after(one.path),
      }));
      if (next.some((one, at) => jsonText(one) !== jsonText(ties[at]))) store(next);
    },
  };
}

export const theoremKey = (path: string, name: string): string => JSON.stringify([path, name]);
