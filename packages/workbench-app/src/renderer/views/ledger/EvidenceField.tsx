import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "../../ui/Icon";
import { type EvidenceKind, PickEvidence, type Picked } from "./PickEvidence";

/** A passage in the window of a claim or of a problem: what it has (`id`), or what the person adds now (`key`). */
export type Line<R extends string> = { readonly place: string } & (
  | { readonly id: string; readonly relation: R }
  /** Until the person says how it bears, it has no relation. */
  | (Picked & { readonly relation?: R | undefined })
);

/** What was added in this window, as it is sent. */
export const added = <R extends string>(lines: readonly Line<R>[]) =>
  lines.flatMap((line) => ("key" in line ? [line] : []));

/** The passages of a claim or of a problem, and how each one bears on it (ledger.html, problems.html). */
export function EvidenceField<R extends string>({
  label,
  bears,
  relations,
  names,
  kinds,
  lines,
  fixed,
  opened,
  first,
  onLines,
}: {
  label: string;
  /** What the choice beside a passage that is added says. */
  bears: string;
  relations: readonly R[];
  names: Readonly<Record<R, string>>;
  /** What a passage can be taken from. */
  kinds: readonly EvidenceKind[];
  lines: readonly Line<R>[];
  /** What it already has stays. */
  fixed: boolean;
  /** The window opens with this choice open. */
  opened?: EvidenceKind | undefined;
  /** What a passage is until the person says something else; without it, they are asked. */
  first?: R;
  onLines(lines: readonly Line<R>[]): void;
}) {
  const { t } = useLingui();
  const [picking, setPicking] = useState<EvidenceKind>();
  // After the window is open: a window that opens later would be drawn over the choice.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the window opens
  useEffect(() => setPicking(opened), []);
  const from: Record<EvidenceKind, { icon: IconName; label: string }> = {
    passage: { icon: "quote", label: t`From a passage…` },
    note: { icon: "pencil", label: t`From a note…` },
    result: { icon: "image", label: t`From a result…` },
    proof: { icon: "check-circle", label: t`From a proof…` },
  };
  return (
    <div className="dialog-field">
      <span className="field-label">{label}</span>
      {lines.length > 0 && (
        <ul className="dialog-list" id="e-ev">
          {lines.map((line) => (
            <li key={"id" in line ? line.id : line.key}>
              <span className="grow">{line.place}</span>
              {"key" in line ? (
                <select
                  className="select"
                  aria-label={bears}
                  required
                  value={line.relation ?? ""}
                  onChange={(event) =>
                    onLines(
                      lines.map((one) =>
                        one === line ? { ...one, relation: event.target.value as R } : one,
                      ),
                    )
                  }
                >
                  {line.relation === undefined && (
                    <option value="" disabled>
                      {t`Choose…`}
                    </option>
                  )}
                  {relations.map((relation) => (
                    <option key={relation} value={relation}>
                      {names[relation]}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="meta">{names[line.relation]}</span>
              )}
              {("key" in line || !fixed) && (
                <button
                  className="btn btn-ghost btn-icon btn-sm"
                  type="button"
                  aria-label={t`Remove ${line.place}`}
                  title={t`Remove`}
                  onClick={() => onLines(lines.filter((one) => one !== line))}
                >
                  <Icon name="x" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="card-actions">
        {kinds.map((kind) => (
          <button key={kind} className="btn btn-sm" type="button" onClick={() => setPicking(kind)}>
            <Icon name={from[kind].icon} />
            {from[kind].label}
          </button>
        ))}
      </div>
      {picking !== undefined && (
        <PickEvidence
          kind={picking}
          taken={added(lines).map(({ key }) => key)}
          onPick={(picked) =>
            onLines([
              ...lines,
              { ...picked, relation: picked.kind === "proof" ? relations[0] : first },
            ])
          }
          onClose={() => setPicking(undefined)}
        />
      )}
    </div>
  );
}
