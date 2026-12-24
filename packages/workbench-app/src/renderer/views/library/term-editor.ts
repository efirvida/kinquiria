import { normalizeKeyword } from "@kinquiria/library/keywords";
import { msg } from "@lingui/core/runtime-macro";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { messageOf } from "../../bridge/refusal.ts";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../../i18n/language.ts";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { type ConceptView, conceptByForm } from "./keywords.ts";

/** A keyword of the library the editor can pick: its normal form and the documents that carry it. */
export interface KeywordOption {
  readonly form: string /** What to show for it (never derived from the normal form). */;
  readonly label?: string;
  readonly count: number;
}

/**
 * What the one preferred term editor holds (docs/design/mockups/term-editor.js). The user-facing name is
 * "preferred term" and "variants"; the protocol keeps calling them a concept and its forms.
 */
export interface TermDraft {
  readonly name: string;
  readonly variants: readonly string[];
  /** The concept being edited; its own variants stay pickable. */
  readonly conceptId?: string;
}

export const MAX_VARIANTS = 200;

type Request = (
  method:
    | "vocabulary.concept.bind"
    | "vocabulary.concept.unbind"
    | "vocabulary.concept.rename"
    | "vocabulary.proposal.accept"
    | "vocabulary.proposal.split",
  params: Record<string, unknown>,
) => Promise<unknown>;

/** Every call of the editor goes to the selected library; with none selected the server uses the project's destination library. */
export const inLibrary = (request: Request, libraryId: string | null | undefined): Request =>
  libraryId === null || libraryId === undefined
    ? request
    : (method, params) => request(method, { ...params, libraryId });

/**
 * Every launcher (New preferred term, Edit…, Make a preferred term…, Accept…) opens the editor with this
 * draft. Opening or cancelling it never writes. The keywords given are picked; if they are variants of one
 * preferred term (or `edit` names one) that term is being edited, and the others it is given merge into it.
 */
export function termDraft(
  forms: readonly string[],
  concepts: readonly ConceptView[],
  edit?: ConceptView,
): TermDraft {
  const lookup = conceptByForm(concepts);
  const touched = [
    ...new Map(
      forms.flatMap((form) => {
        const held = lookup.get(form);
        return held ? [[held.id, held] as const] : [];
      }),
    ).values(),
  ];
  const existing = edit ?? (touched.length === 1 ? touched[0] : undefined);
  // Keywords another preferred term holds stay in the draft, drawn taken: saving merges that term into this one.
  const variants = [...new Set([...(existing?.forms ?? []), ...forms])];
  return {
    name: existing?.preferredLabel ?? "",
    variants,
    ...(existing ? { conceptId: existing.id } : {}),
  };
}

/** The message under the form, or nothing when the draft can be saved. */
export function termProblem(draft: Pick<TermDraft, "name" | "variants">): string | undefined {
  if (!draft.name.trim()) return i18n._(msg`Enter the preferred term.`);
  const distinct = new Set(draft.variants.map(normalizeKeyword).filter(Boolean));
  if (distinct.size < 2) return i18n._(msg`A preferred term needs at least two variants.`);
  if (distinct.size > MAX_VARIANTS)
    return i18n._(msg`A preferred term can have at most ${{ MAX_VARIANTS }} variants.`);
  if ([...distinct].some((form) => form.length > 200))
    return i18n._(msg`Each variant can have at most 200 characters.`);
  return undefined;
}

export interface TermPlan {
  readonly conceptId?: string;
  readonly preferredLabel: string;
  readonly forms: string[];
  /** Variants of the edited term that the person took out. */
  readonly removed: string[];
  readonly rename: boolean;
}

export function termPlan(draft: TermDraft, concepts: readonly ConceptView[]): TermPlan {
  const problem = termProblem(draft);
  if (problem) throw new Error(problem);
  const preferredLabel = draft.name.trim();
  const forms = [...new Set(draft.variants.map(normalizeKeyword).filter(Boolean))].sort();
  const lookup = conceptByForm(concepts);
  const touched = new Set(forms.flatMap((form) => lookup.get(form)?.id ?? []));
  const id = draft.conceptId ?? (touched.size === 1 ? [...touched][0] : undefined);
  const existing = concepts.find((concept) => concept.id === id);
  if (draft.conceptId && !existing)
    throw new Error(
      i18n._(msg`This preferred term is no longer available. Open the editor again.`),
    );
  if (existing === undefined && touched.size > 1)
    throw new Error(
      i18n._(
        msg`These variants belong to several preferred terms. Edit one of them to join the others to it.`,
      ),
    );
  return {
    ...(existing ? { conceptId: existing.id } : {}),
    preferredLabel,
    forms,
    removed: existing ? existing.forms.filter((form) => !forms.includes(form)) : [],
    rename: existing !== undefined && existing.preferredLabel !== preferredLabel,
  };
}

/** Bind, rename and unbind are separate public operations; a failure after the first says what was already saved. */
async function settle(
  request: Request,
  conceptId: string,
  plan: TermPlan,
  held: readonly string[],
): Promise<void> {
  const added = plan.forms.filter((form) => !held.includes(form));
  const removed = held.filter((form) => !plan.forms.includes(form));
  try {
    if (added.length > 0)
      await request("vocabulary.concept.bind", {
        forms: plan.forms,
        preferredLabel: plan.preferredLabel,
        conceptId,
      });
    if (plan.rename)
      await request("vocabulary.concept.rename", {
        conceptId,
        preferredLabel: plan.preferredLabel,
      });
    for (const form of removed) await request("vocabulary.concept.unbind", { conceptId, form });
  } catch (error) {
    throw new Error(
      i18n._(
        msg`The preferred term was saved, but not completely: ${{ reason: messageOf(error) }}`,
      ),
    );
  }
}

/** Save from Keywords: create the preferred term, or extend, rename and trim the one being edited. */
export async function saveTerm(
  request: Request,
  draft: TermDraft,
  concepts: readonly ConceptView[],
): Promise<void> {
  const plan = termPlan(draft, concepts);
  const existing = concepts.find((concept) => concept.id === plan.conceptId);
  if (existing === undefined) {
    await request("vocabulary.concept.bind", {
      forms: plan.forms,
      preferredLabel: plan.preferredLabel,
    });
    return;
  }
  await settle(request, existing.id, plan, existing.forms);
}

/**
 * Accept from the Review queue is the same action as binding, but a proposal is only accepted as proposed.
 * - The chosen variants contain every form of the proposal: accept it under the chosen name, then bind the extra
 *   variants to the term it made.
 * - The person took a form of the proposal out: accepting would record a binding they did not want, so the
 *   proposal is split (kept apart, in history) and exactly the chosen set is bound with the ordinary bind.
 * A failure after the first write says what was already recorded; it never reports success.
 */
export async function acceptTerm(
  request: Request,
  proposal: { readonly id: string; readonly forms: readonly string[] },
  draft: TermDraft,
  concepts: readonly ConceptView[],
): Promise<void> {
  const plan = termPlan(draft, concepts);
  const existing = concepts.find((concept) => concept.id === plan.conceptId);
  const heldBefore = existing?.forms ?? [];
  const dropped = proposal.forms.some((form) => !plan.forms.includes(form));
  if (!dropped) {
    const accepted = (await request("vocabulary.proposal.accept", {
      proposalId: proposal.id,
      preferredLabel: plan.preferredLabel,
    })) as { conceptId: string };
    const held = new Set([...heldBefore, ...proposal.forms]);
    const extra = plan.forms.filter((form) => !held.has(form));
    try {
      if (extra.length > 0)
        await request("vocabulary.concept.bind", {
          forms: plan.forms,
          preferredLabel: plan.preferredLabel,
          conceptId: accepted.conceptId,
        });
    } catch (error) {
      throw new Error(
        i18n._(
          msg`Accepted, but these variants were not added: ${{ forms: extra.join(", ") }}. ${{ reason: messageOf(error) }}`,
        ),
      );
    }
    try {
      if (existing !== undefined && plan.rename)
        await request("vocabulary.concept.rename", {
          conceptId: accepted.conceptId,
          preferredLabel: plan.preferredLabel,
        });
      for (const form of heldBefore.filter((form) => !plan.forms.includes(form)))
        await request("vocabulary.concept.unbind", { conceptId: accepted.conceptId, form });
    } catch (error) {
      throw new Error(
        i18n._(
          msg`Accepted, but the preferred term is not complete: ${{ reason: messageOf(error) }}`,
        ),
      );
    }
    return;
  }
  await request("vocabulary.proposal.split", { proposalId: proposal.id });
  try {
    await request("vocabulary.concept.bind", {
      forms: plan.forms,
      preferredLabel: plan.preferredLabel,
      ...(existing ? { conceptId: existing.id } : {}),
    });
    if (existing !== undefined && plan.rename)
      await request("vocabulary.concept.rename", {
        conceptId: existing.id,
        preferredLabel: plan.preferredLabel,
      });
    if (existing !== undefined)
      for (const form of plan.removed)
        await request("vocabulary.concept.unbind", { conceptId: existing.id, form });
  } catch (error) {
    throw new Error(
      i18n._(
        msg`Kept apart, but the preferred term was not saved: ${{ reason: messageOf(error) }}`,
      ),
    );
  }
}

/** Of the labels of a pairing, the one more documents print, as the term to prefill. */
export function leadingLabel(labels: readonly string[], counts: readonly number[]): string {
  let best = 0;
  counts.forEach((count, at) => {
    if (count >= (counts[best] ?? 0)) best = at;
  });
  return labels[best] ?? labels[0] ?? "";
}
