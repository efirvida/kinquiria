import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useRef, useState } from "react";
import { useBridge, useRequest } from "../../bridge/bridge";
import { Asking } from "../../ui/Asking";
import { added, EvidenceField, type Line } from "./EvidenceField";
import { mergeable, type Problem, WORK_RELATIONS, type WorkRelation } from "./problems-model";
import { StatementFields } from "./StatementFields";

/** A new open problem, or the sentence, the conditions and the works of one (problems.html #new, #edit). */
export function EditProblem({
  problem,
  adding,
  onDone,
  onCancel,
}: {
  problem?: Problem | undefined;
  /** It opens where a passage is chosen. */
  adding: boolean;
  onDone(id: string): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [text, setText] = useState(problem?.text ?? "");
  const [scope, setScope] = useState(problem?.scope ?? "");
  const [lines, setLines] = useState<readonly Line<WorkRelation>[]>(
    () =>
      problem?.works
        .filter((work) => problem.proposed || !work.proposed)
        .map(({ id, relation, name, page }) => ({
          id,
          relation,
          place: page === undefined ? name : t`${name}, page ${page}`,
        })) ?? [],
  );
  const box = useRef<HTMLTextAreaElement>(null);
  const limits = useRef<HTMLInputElement>(null);
  return (
    <Asking
      title={problem === undefined ? t`New open problem` : t`Edit ${problem.id}`}
      {...(problem === undefined
        ? { note: t`It needs the words of a work that says it is not known.` }
        : {})}
      go={t`Save`}
      onCancel={onCancel}
      onGo={async () => {
        const missing = text.trim() === "" ? box : scope.trim() === "" ? limits : undefined;
        if (missing !== undefined) {
          missing.current?.focus();
          return;
        }
        const { id } = await bridge.request("problems.save", {
          ...(problem === undefined ? {} : { id: problem.id }),
          text,
          scope,
          works: added(lines).map(({ key, relation = "poses" }) => ({ note: key, relation })),
        });
        onDone(id);
      }}
    >
      <StatementFields
        text={{ value: text, onChange: setText, label: t`What is not known?`, box }}
        scope={{
          value: scope,
          onChange: setScope,
          box: limits,
          help: t`A later work solves it only if it holds under these conditions.`,
        }}
      />
      <EvidenceField
        label={t`Works`}
        bears={t`What it says about the problem`}
        relations={WORK_RELATIONS}
        first="poses"
        names={{
          poses: t`Says it is not known`,
          resolves: t`Says it solves it`,
          disputes: t`Disputes a solution`,
          addresses: t`Works on it`,
          reaffirms: t`Says it is still not known`,
        }}
        kinds={["passage", "note"]}
        lines={lines}
        fixed
        opened={adding ? "passage" : undefined}
        onLines={setLines}
      />
    </Asking>
  );
}

/** Which problem of the library is the same as this one (problems.html #merge). */
export function MergeProblem({
  problem,
  problems,
  onDone,
}: {
  problem: Problem;
  problems: readonly Problem[];
  onDone(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [other, setOther] = useState<string>();
  const { id } = problem;
  const title = t`${id} is the same problem as…`;
  return (
    <Asking
      title={title}
      note={t`The works of both are read together, and ${id} keeps its sentence and what it applies to. You can separate them later.`}
      go={t`Merge`}
      onCancel={onDone}
      onGo={async () => {
        if (other === undefined) return;
        await bridge.request("problems.merge", { id, other });
        onDone();
      }}
    >
      <div className="choices" role="radiogroup" aria-label={title}>
        {mergeable(problems, problem).map((one) => (
          <label className="choice" key={one.id}>
            <input
              type="radio"
              name="same-as"
              required
              checked={other === one.id}
              onChange={() => setOther(one.id)}
            />
            <span>
              <b>{one.text}</b>
              <span className="meta">
                {one.id} · {one.scope}
              </span>
            </span>
          </label>
        ))}
      </div>
    </Asking>
  );
}

/** How many works of the libraries, or of a theme, there are and how many have a text that can be read. */
export function useReadable(theme?: { libraryId: string; themeId: string }) {
  const some = { limit: 1, ...(theme === undefined ? {} : { theme }) };
  const total = useRequest("library.sources", some).data?.total;
  const read = useRequest("library.sources", { ...some, searchable: "full_text" }).data?.total;
  return total === undefined || read === undefined ? undefined : { total, read };
}

/** What the agent reads to look for open problems (problems.html #look). */
export function LookForProblems({
  from,
  onDone,
  onCancel,
}: {
  /** The theme it is asked from, already chosen. */
  from?: { readonly libraryId?: string | undefined; readonly themeId: string };
  onDone(): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const taxonomy = useRequest(
    "taxonomy.get",
    from?.libraryId === undefined ? {} : { libraryId: from.libraryId },
  ).data;
  const [about, setAbout] = useState(from?.themeId ?? "");
  const libraryId = taxonomy?.libraryId;
  const theme = about === "" || libraryId === undefined ? undefined : { libraryId, themeId: about };
  const readable = useReadable(theme);
  const without = readable === undefined ? 0 : readable.total - readable.read;
  return (
    <Asking
      title={t`Look for open problems`}
      note={t`The agent reads what your works say is not known, and proposes. You decide what is kept.`}
      go={t`Look`}
      onCancel={onCancel}
      onGo={async () => {
        await bridge.request("problems.look", theme === undefined ? {} : { theme });
        onDone();
      }}
    >
      <div className="dialog-field">
        <label className="field-label" htmlFor="l-theme">
          {t`About`}
        </label>
        <select
          className="select"
          id="l-theme"
          data-autofocus
          value={about}
          onChange={(event) => setAbout(event.target.value)}
        >
          <option value="">{t`All my library`}</option>
          {taxonomy?.themes
            .filter(({ reserved }) => !reserved)
            .map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
        </select>
      </div>
      {readable !== undefined && (
        <p className="dialog-note">
          <Trans>
            <b>
              {readable.read} of {readable.total} works
            </b>{" "}
            can be read.
          </Trans>
          {without > 0 && (
            <>
              {" "}
              {plural(without, {
                one: "The other # has no text here.",
                other: "The other # have no text here.",
              })}
            </>
          )}
        </p>
      )}
      <p className="dialog-note">
        {t`It will not find all of them: read the discussion of your main works too.`}
      </p>
    </Asking>
  );
}
