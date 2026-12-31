import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import {
  go,
  HREF,
  type SystematicPart,
  systematicHref,
  systematicPlace,
  useHash,
} from "../../route";
import { Failure } from "../../ui/Failure";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { Segment } from "../../ui/Segment";
import type { AgentContext } from "../library/LibraryAgent";
import { DockScroll, LibraryDock, type LibraryDockTab } from "../library/LibraryDock";
import type { Location } from "../library/types";
import { SayLine, SpeechProvider, useSay } from "../library/vocabulary-ui";
import { AddWorks } from "./AddWorks";
import { useExtraction } from "./Extraction";
import { useFlow } from "./Flow";
import { ProtocolPart } from "./Protocol";
import { useScreening } from "./Screening";
import { decided } from "./systematic-model";
import { useReviewExport } from "./useReviewExport";

type Part = Exclude<SystematicPart, "edit">;
interface PageProps {
  path: readonly Location[];
  /** Opens the dialog that completes the libraries, where full texts are obtained. */
  onFullTexts(): void;
}

/**
 * A systematic review (reviews.html, ADR-0019): its protocol, the works to screen, the values of the included ones and
 * the flow, with what is selected in the dock. A first protocol makes the review.
 */
export function SystematicPage(props: PageProps) {
  return (
    <SpeechProvider>
      <Page {...props} />
    </SpeechProvider>
  );
}

function Page({ path, onFullTexts }: PageProps) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { say, fail } = useSay();
  const place = systematicPlace(useHash());
  const fresh = place?.id === "new";
  const id = place === undefined || fresh ? undefined : place.id;
  const mode = fresh ? "new" : place !== undefined && "part" in place ? place.part : "screening";
  const part: Part = mode === "new" || mode === "edit" ? "protocol" : mode;
  const list = useRequest("systematic.list", place === undefined ? {} : null);
  // The address of the page alone: the first review of the project, or a new one.
  useEffect(() => {
    if (place === undefined && list.data !== undefined)
      window.location.replace(systematicHref(list.data.reviews[0]?.id ?? "new"));
  }, [place, list.data]);
  const asked = useRequest("systematic.get", id === undefined ? null : { id });
  useEvent("systematic.changed", (changed) => {
    if (changed.id === id) asked.reload();
  });
  // A work added to a library is no longer missing from it.
  useEvent("library.changed", () => asked.reload());
  const review = asked.data?.id === id ? asked.data : undefined;
  const [dock, setDock] = useState<LibraryDockTab>("reference");
  const [about, setAbout] = useState<AgentContext>();
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState(false);
  // What a part draws in the dock is on its Details tab.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another part, or another review, starts on Details
  useEffect(() => setDock("reference"), [part, id]);
  const details = () => setDock("reference");
  const screening = useScreening({
    active: part === "screening" && !fresh,
    page: id,
    review,
    path,
    onDetails: details,
    onAsk: (context) => {
      setAbout(context);
      setDock("agent");
    },
    onFullTexts,
  });
  const extraction = useExtraction({
    active: part === "extraction",
    page: id,
    review,
    onDetails: details,
  });
  const flow = useFlow({ active: part === "flow", review, onDetails: details });
  const shown = {
    screening: screening.details,
    extraction: extraction.details,
    flow: flow.details,
  }[part as string];
  const to = (next: SystematicPart) => {
    if (id !== undefined) window.location.hash = systematicHref(id, next);
  };
  const tell = ({ status, found, added }: { status: string; found: number; added: number }) => {
    if (status !== "ok")
      return fail(new Error(t`The sources could not be reached, so the search did not run.`));
    say(
      `${plural(found, { one: "The search found # work.", other: "The search found # works." })} ${plural(added, { one: "# is new.", other: "# are new." })}`,
    );
  };
  const exporting = useReviewExport(review?.id);
  // The values are read with the full texts.
  const stage = part === "extraction" ? "full" : screening.stage;
  const waiting = review?.[stage].todo ?? 0;
  const more = (): readonly MenuRow[] => {
    if (review === undefined) return [];
    const { id: of } = review;
    return [
      ...(part === "protocol"
        ? []
        : [{ label: t`Change the protocol…`, icon: "pencil" as const, run: () => to("edit") }]),
      ...(review.forAgent[stage] > 0
        ? [
            {
              label:
                waiting > 0
                  ? t`Ask the agent to screen the rest`
                  : t`Ask the agent to read what it has not read`,
              icon: "sparkle" as const,
              agent: true as const,
              ...(review.reading
                ? { reason: t`The agent is already reading the works of this review.` }
                : {
                    run: () =>
                      void bridge.request("systematic.read", { id: of, stage }).then(
                        () =>
                          say(
                            <>
                              {t`The agent is reading the works. What it suggests appears here.`}{" "}
                              <a href={HREF.agent}>{t`See its work`}</a>
                            </>,
                          ),
                        fail,
                      ),
                  }),
            },
          ]
        : []),
      {
        label: t`Search again`,
        icon: "refresh",
        ...(searching
          ? { reason: t`The search is running.` }
          : {
              run: () => {
                setSearching(true);
                void bridge
                  .request("systematic.search", { id: of })
                  .then(tell, fail)
                  .finally(() => setSearching(false));
              },
            }),
      },
      { label: t`Add works from your library…`, icon: "library", run: () => setAdding(true) },
      "-",
      ...exporting.rows,
    ];
  };
  const done = review === undefined ? 0 : decided(review);
  const total = review?.total ?? 0;
  const version = review?.version ?? 0;
  const none = fresh
    ? t`Its works appear here once the review starts.`
    : {
        protocol: t`Select a work in Screening to see it here.`,
        screening: t`Select a work to see it here.`,
        extraction: t`Select a value to see where it comes from.`,
        flow: t`Select a number to see its works.`,
      }[part];
  return (
    <>
      <main className="main literature-main reviews" aria-label={t`Systematic review`}>
        <header className="lb-head rv-top">
          <h1 id="rv-name">{fresh ? t`New systematic review` : review?.name}</h1>
          {review !== undefined && (
            <>
              <span className="meta" id="rv-version">{t`Protocol version ${version}`}</span>
              <span className="grow" />
              <MenuButton
                commands={t`This review`}
                id="rv-more"
                label={t`This review`}
                name={t`More for this review`}
                title={t`More`}
                rows={more}
              />
            </>
          )}
        </header>
        <div
          className="toolbar rv-steps"
          role="toolbar"
          aria-label={t`Parts of the review`}
          hidden={fresh}
        >
          <Segment<Part>
            label={t`Part`}
            values={[
              { value: "protocol", label: t`Protocol` },
              { value: "screening", label: t`Screening` },
              { value: "extraction", label: t`Extraction` },
              { value: "flow", label: t`Flow` },
            ]}
            value={part}
            onChange={to}
          />
          <span className="grow" />
          <span className="meta tnum" id="rv-progress">
            {review !== undefined && t`${done} of ${total} decided`}
          </span>
        </div>
        {asked.error !== undefined && review === undefined && <Failure>{asked.error}</Failure>}
        {screening.main}
        {extraction.main}
        {flow.main}
        <ProtocolPart
          active={part === "protocol"}
          review={review}
          mode={mode === "new" ? "new" : mode === "edit" ? "edit" : "read"}
          onEdit={() => to("edit")}
          onCreated={(created, search, searched) => {
            window.location.hash = systematicHref(created);
            if (searched) tell(search);
          }}
          onSaved={() => to("protocol")}
          onCancel={() => (fresh ? go("library") : to("protocol"))}
        />
        <SayLine />
        {exporting.dialog}
        {adding && id !== undefined && (
          <AddWorks
            id={id}
            onAdded={(added, chosen) =>
              say(
                [
                  plural(added, { one: "# work added.", other: "# works added." }),
                  ...(chosen > added
                    ? [
                        plural(chosen - added, {
                          one: "# was in the review already.",
                          other: "# were in the review already.",
                        }),
                      ]
                    : []),
                ].join(" "),
              )
            }
            onClose={() => setAdding(false)}
          />
        )}
      </main>
      <LibraryDock tab={dock} onTab={setDock} about={about}>
        {shown === undefined ? (
          <p className="muted lb-pad" id="rv-none">
            {none}
          </p>
        ) : (
          <DockScroll label={t`Selection`} id="rv-body">
            {shown}
          </DockScroll>
        )}
      </LibraryDock>
    </>
  );
}
