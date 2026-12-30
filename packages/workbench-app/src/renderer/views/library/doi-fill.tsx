import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useRef, useState } from "react";
import { messageOf, refusalOf, useBridge } from "../../bridge/bridge";
import { Icon, type IconName } from "../../ui/Icon";
import type { EditField } from "./library-import";
import { providerName } from "./types";

/* The DOI fill (docs/design/mockups/imports-inbox.js): the DOI's shape, the line under the DOI, and the button's titles. */
export const DOI_SHAPE = /^10\.\d{4,9}\/\S+$/;

/** The lookup's field names (the library model's, imports.lookupDoi) as the editor's fields. */
const RECORD_FIELDS: Readonly<Record<string, EditField>> = {
  title: "title",
  authors: "authors",
  year: "year",
  container: "venue",
  doi: "doi",
  isbn: "isbn",
  issn: "issn",
  url: "url",
  abstract: "abstract",
  keywords: "keywords",
  volume: "volume",
  pages: "pages",
  publisher: "publisher",
  entryType: "type",
};

/** What a provider's record holds, as the editor's text: authors split by "; ", keywords by ", " (as formValues reads them). */
function valuesOf(fields: object): Partial<Record<EditField, string>> {
  const bag = fields as Record<string, unknown>;
  const found: Partial<Record<EditField, string>> = {};
  for (const [name, field] of Object.entries(RECORD_FIELDS)) {
    const value = bag[name];
    if (typeof value === "string" && value.trim() !== "") found[field] = value;
    else if (Array.isArray(value) && value.length > 0)
      found[field] = value.join(field === "authors" ? "; " : ", ");
  }
  return found;
}

type FillState = {
  readonly state: "idle" | "busy" | "done" | "nothing" | "failed";
  /** The DOI the answer is for, as it was asked. */
  readonly doi: string;
  readonly provider?: string;
  /** The server's words for a lookup that could not be answered; the editor adds no wording of its own. */
  readonly message?: string;
};

/**
 * The DOI fill of a reference editor (docs/design/mockups/imports-inbox.js, reference-editor.js): the button beside the DOI
 * and the line under it. A waiting document fills its empty fields; an accepted reference refreshes (`refresh`), which asks
 * again even when the data is complete, since a record can change after it was read. `onRecord` lays the answer over the form.
 */
export function useDoiFill({
  doi,
  refresh,
  onRecord,
  updates,
}: {
  doi: string;
  refresh: boolean;
  onRecord(found: Partial<Record<EditField, string>>): void;
  /** A refresh proposes its changes: how many wait for a decision, and the two ways to decide them all. */
  updates?: { count: number; decided: boolean; acceptAll(): void; keepAll(): void };
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [fill, setFill] = useState<FillState>({ state: "idle", doi: "" });
  /** Set once a lookup is refused for want of a network grant: the build has no online lookup at all. */
  const [noGrant, setNoGrant] = useState(false);
  /** Bumped whenever the DOI changes or a lookup starts: an answer to an earlier DOI is then dropped. */
  const asks = useRef(0);

  const doiShaped = DOI_SHAPE.test(doi.trim());
  const shown: FillState["state"] | "unavailable" = noGrant ? "unavailable" : fill.state;

  /** The line under the DOI: what the control is doing, what came back, or why it cannot ask. */
  const fillNote = (): { cls: string; icon: IconName; text: ReactNode } | undefined => {
    const shownDoi = <code>{fill.doi}</code>;
    const answered = providerName(fill.provider ?? "crossref");
    if (shown === "busy")
      return {
        cls: "",
        icon: "clock",
        text: (
          <Trans>
            Asking Crossref, then OpenAlex, for DOI {shownDoi}. The fields stay as they are until an
            answer arrives.
          </Trans>
        ),
      };
    if (shown === "done" && refresh && updates !== undefined) {
      if (updates.count > 0)
        return {
          cls: "is-warn",
          icon: "refresh",
          text: (
            <>
              {t`${plural(updates.count, { one: "# field was", other: "# fields were" })} updated from the record for DOI ${fill.doi}. Accept each change or keep the previous value; Save is off until every one is decided.`}{" "}
              <button className="btn btn-ghost btn-sm" type="button" onClick={updates.acceptAll}>
                <Trans>Accept all</Trans>
              </button>
              <button className="btn btn-ghost btn-sm" type="button" onClick={updates.keepAll}>
                <Trans>Keep all previous</Trans>
              </button>
            </>
          ),
        };
      return updates.decided
        ? {
            cls: "is-ok",
            icon: "check-circle",
            text: t`Every update is decided. Nothing is saved until you press Save.`,
          }
        : {
            cls: "is-ok",
            icon: "check-circle",
            text: (
              <Trans>
                {answered} answered for DOI {shownDoi}. Nothing differs from what the reference
                already holds.
              </Trans>
            ),
          };
    }
    if (shown === "done")
      return {
        cls: "is-ok",
        icon: "check-circle",
        text: (
          <Trans>
            {answered} answered for DOI {shownDoi}. Every field it knows is marked From the record
            found; the ones you typed and the ones it does not know were left as they were.
          </Trans>
        ),
      };
    if (shown === "nothing")
      return {
        cls: "is-warn",
        icon: "alert",
        text: (
          <Trans>
            Nothing was found for DOI {shownDoi}: Crossref does not know it and OpenAlex does not
            either. Nothing was changed.
          </Trans>
        ),
      };
    if (shown === "unavailable")
      return {
        cls: "",
        icon: "lock",
        text: t`The network is off for this project, so nothing was looked up.`,
      };
    if (shown === "failed") return { cls: "is-warn", icon: "alert", text: fill.message ?? "" };
    if (!doiShaped)
      return { cls: "", icon: "info", text: t`Fill is off until the DOI field holds a DOI.` };
    return undefined;
  };
  const note = fillNote();

  /** A press asks the providers for the DOI, then fills the fields the answer holds. */
  const askFill = async () => {
    const asked = doi.trim();
    const turn = ++asks.current;
    setFill({ state: "busy", doi: asked });
    try {
      const answer = await bridge.request("imports.lookupDoi", { doi: asked });
      if (turn !== asks.current) return;
      if (answer.status === "nothing_found") {
        setFill({ state: "nothing", doi: asked });
        return;
      }
      const found = valuesOf(answer.fields);
      onRecord(found);
      setFill({
        state: "done",
        doi: asked,
        ...(answer.provider === undefined ? {} : { provider: answer.provider }),
      });
    } catch (failure) {
      if (turn !== asks.current) return;
      if (refusalOf(failure).code === "network_not_granted") {
        setNoGrant(true);
        setFill({ state: "idle", doi: asked });
        return;
      }
      setFill({ state: "failed", doi: asked, message: messageOf(failure) });
    }
  };

  /** The DOI changed: an answer still on its way is for another DOI and is dropped. */
  const reset = () => {
    asks.current++;
    setFill({ state: "idle", doi: "" });
  };

  const fillButton = (
    <button
      className="btn btn-sm ed-fill"
      type="button"
      id="ed-fill"
      aria-describedby="ed-fill-msg"
      title={
        noGrant
          ? t`The network is off for this project, so nothing was looked up.`
          : doiShaped
            ? refresh
              ? t`Ask Crossref, OpenAlex and doi.org again; the fields you typed stay`
              : t`Ask Crossref, OpenAlex and doi.org for every field this DOI knows`
            : t`Fill is off until the DOI field holds a DOI`
      }
      disabled={shown === "busy" || noGrant || !doiShaped}
      {...(noGrant ? { "aria-disabled": "true" } : {})}
      onClick={() => void askFill()}
    >
      <Icon name={refresh ? "refresh" : "download"} />
      <span id="ed-fill-label">
        {shown === "busy"
          ? t`Asking…`
          : refresh
            ? t`Refresh from the DOI`
            : t`Fill the other fields`}
      </span>
    </button>
  );

  const fillMessage = (
    <p
      className={note === undefined || note.cls === "" ? "ed-msg" : `ed-msg ${note.cls}`}
      id="ed-fill-msg"
      role="status"
      hidden={note === undefined}
    >
      {note !== undefined && (
        <>
          <Icon name={note.icon} />
          <span>{note.text}</span>
        </>
      )}
    </p>
  );

  return { button: fillButton, message: fillMessage, reset };
}
