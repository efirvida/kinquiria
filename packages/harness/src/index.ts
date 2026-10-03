/**
 * `@gentle-science/harness` — the Pi package.
 *
 * STATUS: the Pi integration point is reserved; content arrives in **M2**.
 *
 * This package carries no runtime code. Its `package.json` declares the `pi`
 * manifest so that the integration point exists and is versioned from the first
 * commit, and so that a change to the harness surface is visible in review.
 *
 * What arrives here, and when (ARCHITECTURE.md §9, §7.4.2):
 *
 *  - M2: the epistemic contract prompt, and two verification postures — `scout`
 *    (bounded read-only exploration) and `verifier` (adversarial, independent
 *    context, mechanical oracle where one exists).
 *  - M3: `worker` and `critic`.
 *  - M5: the domain review lenses. These are OURS, not gentle's: gentle's lens
 *    enumeration is a frozen 4-element constant with software-specific trigger
 *    heuristics living in code, and it must not be extended (§7.4.2).
 *
 * Every posture is a Markdown definition with frontmatter, following the
 * convention already proven by both gentle-shell and Feynman, so that the
 * definitions stay reviewable by a human reader.
 */

export const HARNESS_STATUS = "integration-point-reserved" as const;
