/**
 * Document schemas — ARCHITECTURE.md §16.5. Sections and their evidence rules
 * are data. A finding is a gap against the schema, never a verdict on truth.
 */
import type { FileLedger } from "@gentle-science/ledger";
import { renderManuscript } from "./writing.js";

export interface SectionRule {
  /** Every `{{value:..}}` in the section must bind to an entity of one of these kinds. */
  readonly valuesTraceTo?: readonly string[];
  /** Every `{{claim:..}}` must have at least one supporting evidence link. */
  readonly claimsRequireSupport?: boolean;
  /** Every `{{claim:..}}` must have a check recorded against its current revision. */
  readonly claimsRequireChecks?: boolean;
}

export interface DocumentSchema {
  readonly kind: string;
  readonly sections: readonly string[];
  readonly rules: Readonly<Record<string, SectionRule>>;
}

export interface Finding {
  readonly code: string;
  readonly section?: string;
  readonly subject?: string;
  readonly detail: string;
}

export interface ManuscriptCheck {
  /** No findings. Says the schema's rules hold, not that the content is right. */
  readonly ok: boolean;
  readonly findings: readonly Finding[];
  /** Heuristic notices that never fail the check. */
  readonly advisories: readonly Finding[];
}

export function validateDocumentSchema(value: unknown): readonly string[] {
  const problems: string[] = [];
  const v = value as Partial<DocumentSchema> | null;
  if (typeof v !== "object" || v === null) return ["schema must be an object"];
  if (typeof v.kind !== "string" || v.kind.trim() === "")
    problems.push("kind must be a non-empty string");
  if (!Array.isArray(v.sections) || v.sections.length === 0) {
    problems.push("sections must be a non-empty array");
  }
  const sections = new Set(Array.isArray(v.sections) ? v.sections : []);
  for (const name of Object.keys(v.rules ?? {})) {
    if (!sections.has(name)) problems.push(`rule for unknown section: ${name}`);
  }
  return problems;
}

const slug = (heading: string) => heading.trim().toLowerCase().replace(/\s+/g, "-");

function splitSections(markdown: string): Map<string, string> {
  const out = new Map<string, string>();
  const heads = [...markdown.matchAll(/^## (.+)$/gm)];
  heads.forEach((m, i) => {
    const bodyStart = (m.index ?? 0) + m[0].length;
    out.set(
      slug(m[1] as string),
      markdown.slice(bodyStart, heads[i + 1]?.index ?? markdown.length),
    );
  });
  return out;
}

export async function checkManuscript(
  ledger: FileLedger,
  markdown: string,
  schema: DocumentSchema,
  options: { readonly libraryRoot?: string } = {},
): Promise<ManuscriptCheck> {
  const findings: Finding[] = [];
  const advisories: Finding[] = [];
  const present = splitSections(markdown);

  for (const name of schema.sections) {
    if (!present.has(name)) {
      findings.push({
        code: "section_missing",
        subject: name,
        detail: `schema requires section ${name}`,
      });
    }
  }
  for (const name of present.keys()) {
    if (!schema.sections.includes(name)) {
      findings.push({
        code: "section_unexpected",
        section: name,
        detail: `section ${name} is not in the ${schema.kind} schema`,
      });
    }
  }

  for (const [section, body] of present) {
    if (!schema.sections.includes(section)) continue;
    const rule = schema.rules[section] ?? {};
    const r = await renderManuscript(ledger, body, options);
    for (const p of r.problems) {
      findings.push({ code: p.code, section, subject: p.placeholder, detail: p.detail });
    }
    if (rule.valuesTraceTo) {
      for (const b of r.bindings) {
        if (!rule.valuesTraceTo.includes(b.entity.kind)) {
          findings.push({
            code: "value_untraced_kind",
            section,
            subject: b.placeholder,
            detail: `${b.entity.id} is a ${b.entity.kind}; ${section} requires ${rule.valuesTraceTo.join(" or ")}`,
          });
        }
      }
      // Heuristic: numbers typed outside placeholders. Cannot prove copying; only points at it.
      const bare = body
        .replace(/\{\{[^}]*\}\}/g, "")
        .replace(/\b[A-Z]{1,3}-\d+\b/g, "") // entity ids such as R-0001
        .replace(/\b(?:Table|Figure|Fig\.|Section|Eq\.)\s+\d+/gi, "") // cross-references
        .replace(/\b(?:19|20)\d{2}\b/g, ""); // years
      for (const m of bare.matchAll(/(?<![\w.@])\d+(?:\.\d+)?(?!\w|\.\d|-)/g)) {
        advisories.push({
          code: "bare_number",
          section,
          subject: m[0],
          detail: "number typed by hand in a traced section",
        });
      }
    }
    for (const c of r.claims) {
      if (rule.claimsRequireSupport && c.supports === 0) {
        findings.push({
          code: "claim_unsupported",
          section,
          subject: c.id,
          detail: "no supporting evidence link",
        });
      }
      if (rule.claimsRequireChecks && !c.checked) {
        findings.push({
          code: "claim_unchecked",
          section,
          subject: c.id,
          detail: "no check on the current revision",
        });
      }
      if (rule.claimsRequireChecks && c.checks.some((k) => k.outcome === "fail")) {
        findings.push({
          code: "claim_check_failed",
          section,
          subject: c.id,
          detail: "a check on the current revision failed",
        });
      }
    }
  }
  return { ok: findings.length === 0, findings, advisories };
}
