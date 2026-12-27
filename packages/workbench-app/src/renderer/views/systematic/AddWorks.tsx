import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { ChooseDialog } from "../../ui/ChooseDialog";
import { useDebounced } from "../../ui/useDebounced";
import { useSourceChoices } from "../../ui/useSourceChoices";

type From = Methods["systematic.add"]["params"]["from"];

/** Works that no search of the review found, chosen in the library with where they were heard of (reviews.html#add-works). */
export function AddWorks({
  id,
  onAdded,
  onClose,
}: {
  id: string;
  /** `asked`: how many were chosen; the review had the others. */
  onAdded(added: number, asked: number): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const field = useId();
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState<From>("references");
  const { rows, loading, error } = useSourceChoices(useDebounced(query.trim(), 200));
  return (
    <ChooseDialog
      title={t`Add works from your library`}
      about={t`For works that the search did not find. They are screened like the others, and the flow counts them apart.`}
      search={t`Search your library`}
      several={{
        action: (chosen) =>
          chosen === 0 ? t`Add` : plural(chosen, { one: "Add #", other: "Add #" }),
        pick: async (chosen) => {
          const refs = chosen.map(({ key }) => key);
          const { added } = await bridge.request("systematic.add", { id, refs, from });
          onAdded(added, refs.length);
        },
      }}
      rows={rows}
      query={query}
      onQuery={setQuery}
      loading={loading}
      failure={error}
      empty={t`Your library has no reference yet.`}
      onClose={onClose}
    >
      <div className="dialog-field">
        <label className="field-label" htmlFor={field}>
          {t`Where they come from`}
        </label>
        <select
          className="select"
          id={field}
          value={from}
          onChange={(event) => setFrom(event.target.value as From)}
        >
          <option value="references">{t`The references of other works`}</option>
          <option value="person">{t`Somebody suggested them`}</option>
          <option value="other">{t`Another place`}</option>
        </select>
      </div>
    </ChooseDialog>
  );
}
