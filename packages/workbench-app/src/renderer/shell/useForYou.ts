import type { Methods, Task } from "@kinquiria/workbench-server/protocol";
import { plural, t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../bridge/bridge";
import { PRODUCT_NAME, PRODUCT_VERSION } from "../product";
import {
  goClaim,
  goFile,
  goNotebook,
  goReference,
  HREF,
  PROPOSED_PROBLEMS,
  resultsHref,
  reviewHref,
  settingsAt,
  systematicHref,
  useRoute,
} from "../route";
import { itemOf, METHODS_OF } from "../setup/setup-items";
import { useAgentModel } from "../ui/AgentModel";
import type { IconName } from "../ui/Icon";
import { permissionWords } from "../views/agent/permission-words";
import { isUnderWay, shortOf } from "../views/agent/review/review-model";
import type { EnrichmentTask } from "../views/library/types";
import { useSuggestions } from "../views/library/useReviewQueue";
import type { NoticeKind } from "./announce";
import { useNewestVersion } from "./useNewestVersion";

type Ended = Methods["work.ended"]["result"]["ended"][number];
type OpenDialog = Methods["agent.transcript"]["result"]["dialogs"][number];

/** One row of the list. A row leads to its place; it answers here only when the question is small. */
export interface ForYouItem {
  key: string;
  /** What it is about, when the key says more than that. */
  id?: string;
  agent: boolean;
  icon: IconName;
  title: string;
  meta?: string | undefined;
  href?: string | undefined;
  /** Where it is seen, when that is more than its own page: the beginning of those addresses. */
  readonly seenAt?: string;
  /** What to do before the page opens (choose the session that asks). */
  open?: (() => void) | undefined;
  failed?: boolean;
  /** When it began to wait, began to run, or ended (milliseconds). */
  since?: number | undefined;
  /** What its end tells the person; nothing when they stopped it themselves. */
  kind?: NoticeKind | undefined;
  progress?: { label: string; percent?: number | undefined } | undefined;
  answer?: ((allow: boolean) => void) | undefined;
  cancel?: (() => void) | undefined;
}
export interface ForYou {
  ask: ForYouItem[];
  decide: ForYouItem[];
  run: ForYouItem[];
  /** What ended and is listed, as Settings › Notifications asks. */
  earlier: ForYouItem[];
  /** Everything that ended lately, also before this window was opened. */
  ended: ForYouItem[];
  /** What had ended when that list was first read, by key. */
  before: ReadonlySet<string>;
  /** Whether everything has been read once: what is there then is no news. */
  ready: boolean;
  /** What waits for the person: the number on the bell. */
  waiting: number;
  running: number;
  /** What went wrong with an answer or a cancel given here. */
  problem: string | undefined;
}

/** The session the Agent page shows; it is where the Agent page itself keeps its choice. */
export const CHOSEN_SESSION = "workbench.agent.session";
export function chooseSession(id: string): void {
  sessionStorage.setItem(CHOSEN_SESSION, id);
  window.dispatchEvent(new CustomEvent("kinquiria-session", { detail: id }));
}

/** What a session asks, and when it last did something: it has waited since then. */
interface Asked {
  readonly dialogs: readonly OpenDialog[];
  readonly since: number | undefined;
}

/** The dialogs of the sessions that wait for the person. */
function useDialogs(sessions: readonly string[]): ReadonlyMap<string, Asked> {
  const bridge = useBridge();
  const [dialogs, setDialogs] = useState<ReadonlyMap<string, Asked>>(new Map());
  const [version, setVersion] = useState(0);
  useEvent("agent.dialog", () => setVersion((value) => value + 1));
  useEvent("agent.state", () => setVersion((value) => value + 1));
  const key = sessions.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` asks again when a dialog opens or closes.
  useEffect(() => {
    let current = true;
    const ids = key === "" ? [] : key.split("\n");
    void Promise.all(
      ids.map(async (sessionId) => {
        const answer = await bridge
          .request("agent.transcript", { sessionId })
          .catch(() => undefined);
        const last = Date.parse(answer?.items.at(-1)?.ts ?? "");
        return [
          sessionId,
          { dialogs: answer?.dialogs ?? [], since: Number.isNaN(last) ? undefined : last },
        ] as const;
      }),
    ).then((entries) => {
      if (current) setDialogs(new Map(entries));
    });
    return () => {
      current = false;
    };
  }, [bridge, key, version]);
  return dialogs;
}

const CANCEL = {
  folder_import: "import.folder.cancel",
  full_texts: "library.fullTexts.cancel",
  enrichment: "library.enrichments.cancel",
  retraction_check: "library.retractions.cancel",
  doi_lookup: "library.dois.cancel",
  citation_counts: "library.citationCounts.cancel",
  embedding: "settings.index.embed.cancel",
} as const;
const cancelOf = (task: Exclude<Task, { kind: "job" | "check" }>) =>
  task.kind === "managed_tool" ? METHODS_OF[itemOf(task.tool).id].cancel : CANCEL[task.kind];

/** The newest of some times. */
const latest = (times: readonly string[]): number | undefined => {
  const known = times.map((time) => Date.parse(time)).filter((time) => !Number.isNaN(time));
  return known.length === 0 ? undefined : Math.max(...known);
};
const NOTHING: ReadonlySet<string> = new Set();
const live = (task: Task) => task.state === "running" || task.state === "queued";

/** What the agent proposes of the open problems, each with the place where it is decided. */
function problemsToDecide(problems: Methods["problems.list"]["result"]["problems"]): ForYouItem[] {
  const items: ForYouItem[] = [];
  const about = (key: string, count: number, title: string, to: string | undefined) => {
    if (count > 0 && to !== undefined)
      items.push({
        key,
        agent: true,
        icon: "sparkle",
        title,
        href: HREF.ledger,
        open: () => goClaim(to),
      });
  };
  const added = problems.filter(({ proposed }) => proposed).length;
  about(
    "problems",
    added,
    t`${plural(added, { one: "# open problem proposed", other: "# open problems proposed" })}`,
    PROPOSED_PROBLEMS,
  );
  // Said of the two, it is one thing to decide.
  const pairs = problems.flatMap(({ id, same }) =>
    same
      .filter((one) => id < one.id || !problems.some((other) => other.id === one.id))
      .map(() => id),
  );
  const same = pairs.length;
  about(
    "problems same",
    same,
    t`${plural(same, { one: "# open problem may be another one", other: "# open problems may be another one" })}`,
    pairs[0],
  );
  const withWorks = problems.filter(
    ({ proposed, works }) => !proposed && works.some((w) => w.proposed),
  );
  const offered = withWorks.reduce(
    (sum, { works }) => sum + works.filter((work) => work.proposed).length,
    0,
  );
  about(
    "problems works",
    offered,
    t`${plural(offered, { one: "# work proposed for an open problem", other: "# works proposed for open problems" })}`,
    withWorks[0]?.id,
  );
  return items;
}

/** Everything that waits for the person, everything that runs, and what ended lately. */
export function useForYou(): ForYou {
  const { t } = useLingui();
  const bridge = useBridge();
  const [problem, setProblem] = useState<string>();
  const agent = useAgentModel();
  const sessions = useRequest("agent.sessions", {});
  useEvent("agent.state", sessions.reload);
  useEvent("agent.sessions.changed", sessions.reload);
  const tasks = useRequest("tasks.list", {});
  useEvent("task.updated", tasks.reload);
  const work = useRequest("work.ended", {});
  useEvent("work.ended.changed", work.reload);
  const [before, setBefore] = useState<ReadonlySet<string>>(NOTHING);
  if (before === NOTHING && work.data !== undefined)
    setBefore(new Set(work.data.ended.map(({ key }) => key)));
  const began = (id: string) => work.data?.began[id];
  const suggestions = useRequest("manuscript.proposals", {});
  useEvent("manuscript.changed", suggestions.reload);
  const version = useNewestVersion();
  const documents = useRequest("imports.list", {});
  const suggested = useSuggestions();
  const retractions = useRequest("library.retractions.list", {});
  const claims = useRequest("ledger.waiting", {});
  useEvent("proofs.changed", claims.reload);
  const problems = useRequest("problems.list", {});
  useEvent("ledger.changed", () => {
    claims.reload();
    problems.reload();
  });
  const screening = useRequest("systematic.list", {});
  useEvent("systematic.changed", screening.reload);
  const searches = useRequest("discover.saved.list", {});
  useEvent("discover.changed", searches.reload);
  const environments = useRequest("environments.status", {});
  const packages = useRequest("environments.suggestions", {});
  useEvent("environments.changed", () => {
    environments.reload();
    packages.reload();
  });
  // What the agent suggested while it worked is there when it stops or asks.
  useEvent("agent.state", packages.reload);
  // An import and a decision reach these lists as a library or vocabulary change.
  useEvent("library.changed", () => {
    documents.reload();
    suggested.reload();
    retractions.reload();
  });
  useEvent("vocabulary.changed", suggested.reload);

  // Some decisions (a document discarded) send no event: going to another page asks again.
  const route = useRoute();
  const reviews = useRequest("reviews.list", {});
  useEvent("review.changed", reviews.reload);
  const again = useRef<() => void>(undefined);
  again.current = () => {
    documents.reload();
    suggested.reload();
    suggestions.reload();
    // A figure or a table that is kept again sends none either.
    claims.reload();
  };
  const first = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the route is the reason to ask.
  useEffect(() => {
    if (first.current) first.current = false;
    else again.current?.();
  }, [route]);

  const list = sessions.data?.sessions ?? [];
  const asking = list.filter((session) => session.state === "needs_you");
  const dialogs = useDialogs(asking.map((session) => session.id));

  const act = useCallback((work: Promise<unknown>) => {
    setProblem(undefined);
    work.catch((error: unknown) => setProblem(messageOf(error)));
  }, []);

  const ask = asking.flatMap((session): ForYouItem[] => {
    const asked = dialogs.get(session.id);
    const base = {
      since: asked?.since,
      agent: true,
      icon: "sparkle",
      href: HREF.agent,
      open: () => chooseSession(session.id),
    } as const;
    const open = asked?.dialogs ?? [];
    if (open.length === 0)
      return [
        { ...base, key: session.id, title: t`The agent has a question`, meta: session.title },
      ];
    return open.map(({ dialogId, request }) => ({
      ...base,
      key: dialogId,
      title: request.kind === "confirm" ? permissionWords(request).title : request.title,
      meta: session.title,
      // A question that shows code or a command is read where it is asked.
      answer:
        request.kind === "confirm" &&
        request.remember === undefined &&
        request.permission?.kind !== "command"
          ? (allow: boolean) =>
              act(
                bridge.request("agent.dialog.answer", {
                  sessionId: session.id,
                  dialogId,
                  answer: allow,
                }),
              )
          : undefined,
    }));
  });

  const decide: ForYouItem[] = [];
  const byFile = new Map<string, string[]>();
  for (const proposal of suggestions.data?.proposals ?? [])
    if (proposal.status === "pending")
      byFile.set(proposal.path, [...(byFile.get(proposal.path) ?? []), proposal.ts]);
  for (const [path, times] of byFile) {
    const count = times.length;
    // With its folder: a book has a content.tex in each chapter.
    const file = path.split("/").slice(-2).join("/");
    decide.push({
      key: `suggestions ${path}`,
      agent: true,
      icon: "sparkle",
      title: t`${plural(count, { one: "# suggestion", other: "# suggestions" })} in ${file}`,
      href: HREF.files,
      open: () => goFile(path),
      since: latest(times),
    });
  }
  for (const one of packages.data?.suggestions ?? []) {
    if (one.installing === true) continue;
    const { environment } = one;
    const what = one.packages.join(", ");
    decide.push({
      key: `packages ${one.id}`,
      agent: true,
      icon: "sparkle",
      title: one.exists
        ? t`Add ${what} to ${environment}`
        : t`Create the environment ${environment}`,
      href: HREF.environments,
      since: latest([one.ts]),
    });
  }
  const inbox = (documents.data?.documents ?? []).filter((d) => d.state === "waiting");
  const toReview = inbox.length;
  if (toReview > 0)
    decide.push({
      key: "imports",
      agent: false,
      icon: "library",
      title: t`${plural(toReview, { one: "# document to review", other: "# documents to review" })}`,
      href: HREF.imports,
      // The import of a folder shows them too, one by one.
      seenAt: HREF.import,
      since: latest(inbox.map((document) => document.importedAt)),
    });
  const pending = suggested.items?.filter((item) => item.state === "waiting").length ?? 0;
  if (pending > 0)
    decide.push({
      key: "keywords",
      agent: true,
      icon: "tag",
      title: t`${plural(pending, { one: "# suggestion for your library", other: "# suggestions for your library" })}`,
      href: HREF["review-queue"],
    });

  for (const { qualifiedRef, name, claims, asOf } of retractions.data?.pending ?? [])
    decide.push({
      key: `retraction ${qualifiedRef}`,
      agent: false,
      icon: "alert",
      title: t`A reference may be retracted`,
      meta:
        claims === 0
          ? name
          : t`${name}: ${plural(claims, { one: "# claim rests on it", other: "# claims rest on it" })}`,
      href: HREF.library,
      open: () => goReference(qualifiedRef, true),
      since: latest([asOf]),
    });

  const shaken = claims.data?.claims ?? [];
  if (shaken.length > 0) {
    const of = (reason: (typeof shaken)[number]["why"][number]) =>
      shaken.filter(({ why }) => why.includes(reason)).length;
    const [retracted, newer, data] = [of("retracted"), of("newer"), of("data")];
    const [lost, proof] = [of("lost"), of("proof")];
    const [only] = shaken;
    decide.push({
      key: "claims",
      agent: false,
      icon: "alert",
      title: t`${plural(shaken.length, { one: "# claim to look at again", other: "# claims to look at again" })}`,
      meta: [
        retracted > 0 &&
          t`${plural(retracted, { one: "# rests on a retracted source", other: "# rest on a retracted source" })}`,
        newer > 0 &&
          t`${plural(newer, { one: "# has a newer result", other: "# have a newer result" })}`,
        data > 0 &&
          t`${plural(data, { one: "# rests on data that changed", other: "# rest on data that changed" })}`,
        lost > 0 &&
          t`${plural(lost, { one: "# lost a passage or a file", other: "# lost a passage or a file" })}`,
        proof > 0 &&
          t`${plural(proof, { one: "# rests on a proof that changed", other: "# rest on a proof that changed" })}`,
      ]
        .filter((part) => part !== false)
        .join(", "),
      href: HREF.ledger,
      ...(shaken.length === 1 && only !== undefined ? { open: () => goClaim(only.id) } : {}),
      since: latest(shaken.map(({ since }) => since)),
    });
  }
  decide.push(...problemsToDecide(problems.data?.problems ?? []));
  for (const { id, name, waiting: works } of screening.data?.reviews ?? [])
    if (works > 0)
      decide.push({
        key: `screening ${id}`,
        agent: false,
        icon: "list-checks",
        title: t`${plural(works, { one: "# work to screen", other: "# works to screen" })}`,
        meta: name,
        href: systematicHref(id),
      });

  // The searches that are looked for every week (ADR-0074 decision 7): what they found, and a look that was not complete.
  const watched = (searches.data?.saved ?? []).filter((search) => search.weekly === true);
  for (const { id, name, newCount = 0, changedCount = 0, checkedAt } of watched)
    if (newCount + changedCount > 0)
      decide.push({
        key: `new works ${id}`,
        agent: false,
        icon: "bookmark",
        title:
          newCount === 0
            ? t`${plural(changedCount, { one: "# work changed", other: "# works changed" })}`
            : changedCount === 0
              ? t`${plural(newCount, { one: "# new work", other: "# new works" })}`
              : t`${plural(newCount, { one: "# new work", other: "# new works" })}, ${plural(changedCount, { one: "# changed", other: "# changed" })}`,
        meta: name,
        href: resultsHref({ kind: "saved", id }),
        since: latest(checkedAt === undefined ? [] : [checkedAt]),
      });
  const unanswered = watched.flatMap(({ id, name, failure }): ForYouItem[] =>
    failure === undefined
      ? []
      : [
          {
            key: `watch ${id} ${failure.at}`,
            agent: false,
            icon: "alert",
            title: t`Looking for new works was not complete`,
            meta: t`${name}: some sources did not answer. It is tried again the next day.`,
            href: resultsHref({ kind: "saved", id }),
            failed: true,
            since: latest([failure.at]),
            kind: "failed",
          },
        ],
  );

  // No decision that waits: it is said once, and it is read when the list was open.
  const newest = version.data?.newest;
  const newer = newest?.version;
  const news: ForYouItem[] =
    newest === undefined
      ? []
      : [
          {
            key: `version ${newest.version}`,
            agent: false,
            icon: "download",
            title: t`${PRODUCT_NAME} ${newer} is out`,
            meta: t`You have ${PRODUCT_VERSION}`,
            href: settingsAt("settings-about", "version"),
            since: newest.at,
          },
        ];

  const panel = reviews.data?.reviews ?? [];
  for (const review of panel.filter(({ step }) => step === "answers")) {
    const what = shortOf(review.subject);
    decide.push({
      key: `review ${review.id} ${review.rounds}`,
      agent: true,
      icon: "check-circle",
      title: t`The review of ${what} waits for your answers`,
      href: reviewHref(review.id),
      since: latest([review.updatedAt]),
    });
  }

  const nameOf = (task: Task): Pick<ForYouItem, "title" | "icon" | "href" | "open"> => {
    switch (task.kind) {
      case "job": {
        const { name, path } = task;
        if (task.far === true)
          return { title: t`Job: ${name}`, icon: "clock", href: HREF.computers };
        return {
          title: t`Job: ${name}`,
          icon: "clock",
          href: HREF.notebook,
          open: () => goNotebook(path),
        };
      }
      case "check":
        return {
          title: t`Comparing the kept results`,
          icon: "refresh",
          href: HREF["kept-results"],
        };
      case "folder_import":
        return { title: t`Importing a folder of PDFs`, icon: "library", href: HREF.import };
      case "full_texts":
        return { title: t`Getting the full texts`, icon: "download", href: HREF.library };
      case "enrichment":
        return {
          title:
            task.automatic === true
              ? t`Completing the new references`
              : t`Completing the references`,
          icon: "library",
          href: HREF.library,
        };
      case "retraction_check":
        return { title: t`Checking for retractions`, icon: "library", href: HREF.library };
      case "doi_lookup":
        return { title: t`Looking for DOIs`, icon: "library", href: HREF.library };
      case "citation_counts":
        return { title: t`Reading the citation counts`, icon: "library", href: HREF.library };
      case "embedding":
        return {
          title:
            task.phase === "downloading_model"
              ? t`Downloading the search model`
              : t`Preparing the library for search`,
          icon: "search",
          href: settingsAt("settings-sources", "index"),
        };
      case "managed_tool": {
        const { name } = itemOf(task.tool);
        return {
          title: t`Installing ${name}`,
          icon: "download",
          href:
            task.tool === "pixi" || task.tool === "lean"
              ? HREF["settings-notebooks"]
              : HREF["settings-latex"],
        };
      }
    }
  };
  const all = tasks.data?.tasks ?? [];
  const run: ForYouItem[] = list
    .filter((session) => session.state === "working")
    .map((session) => ({
      key: session.id,
      agent: true,
      icon: "sparkle",
      title: session.title,
      href: HREF.agent,
      open: () => chooseSession(session.id),
      since: began(session.id),
      progress: { label: session.title },
      cancel: () => act(bridge.request("agent.abort", { sessionId: session.id })),
    }));
  for (const review of panel.filter(({ step, running }) => running && isUnderWay(step))) {
    const what = shortOf(review.subject);
    const { id } = review;
    run.push({
      key: `review ${id} ${review.step}`,
      agent: true,
      icon: "check-circle",
      title: t`Review of ${what}`,
      href: reviewHref(id),
      since: began(id),
      progress: { label: t`Review of ${what}` },
      cancel: () => act(bridge.request("reviews.cancel", { id })),
    });
  }
  for (const task of all.filter(live)) {
    const name = nameOf(task);
    const progress = "progress" in task ? task.progress : undefined;
    const total = progress?.total ?? 0;
    run.push({
      key: task.id,
      agent: false,
      ...name,
      since: began(task.id),
      progress: {
        label: name.title,
        percent: total > 0 ? Math.round(((progress?.done ?? 0) / total) * 100) : undefined,
      },
      cancel: () =>
        act(
          task.kind === "job"
            ? bridge.request(task.far === true ? "computers.stop" : "jobs.stop", { id: task.id })
            : task.kind === "check"
              ? bridge.request("results.check.stop", {})
              : bridge.request(cancelOf(task), { taskId: task.id }),
        ),
    });
  }
  const creating = environments.data?.creating?.name;
  if (creating !== undefined)
    run.push({
      key: `environment ${creating}`,
      agent: false,
      icon: "box",
      title: t`Installing environment ${creating}`,
      href: HREF.environments,
      progress: { label: t`Installing environment ${creating}` },
    });

  /** Nobody asked for it: it is listed, and nobody is called to look. */
  const completed = (task: EnrichmentTask, { key, at }: Ended): ForYouItem[] => {
    const failed = task.state === "failed";
    const count = task.progress?.counts.enriched ?? 0;
    if (!failed && count === 0) return [];
    return [
      {
        key,
        agent: false,
        icon: "library",
        title: failed ? t`The new references could not be completed` : t`New references completed`,
        meta: failed
          ? t`No database answered. It is tried again later by itself.`
          : t`${plural(count, { one: "# reference", other: "# references" })}`,
        href: HREF.library,
        since: at,
      },
    ];
  };
  const endedOf = (one: Ended): ForYouItem[] => {
    if (one.kind === "task") {
      const { task } = one;
      if (task.kind === "enrichment" && task.automatic === true) return completed(task, one);
      // What it found has a row of its own, and one that found nobody is tried again by itself.
      if (task.kind === "retraction_check" && task.automatic === true) return [];
      const name = nameOf(task);
      const failed = task.state === "failed";
      const how = failed ? t`Failed` : task.state === "cancelled" ? t`Cancelled` : t`Done`;
      const error = "error" in task ? task.error : undefined;
      return [
        {
          key: one.key,
          agent: false,
          ...name,
          icon: failed ? "alert" : name.icon,
          failed,
          since: one.at,
          kind: failed ? "failed" : task.state === "done" ? "app_done" : undefined,
          meta: failed && error !== undefined ? `${how}: ${error}` : how,
        },
      ];
    }
    if (one.kind === "session") {
      const session = list.find(({ id }) => id === one.id);
      if (session === undefined) return [];
      return [
        {
          key: one.key,
          id: session.id,
          agent: true,
          icon: one.failed ? "alert" : "sparkle",
          title: session.title,
          meta: one.failed ? (one.message ?? t`Failed`) : t`The agent finished`,
          href: HREF.agent,
          open: () => chooseSession(session.id),
          failed: one.failed,
          since: one.at,
          kind: one.failed ? "failed" : "agent_done",
        },
      ];
    }
    const review = panel.find(({ id }) => id === one.id);
    // The list can be from before it finished: then what is open is not known, and nothing is said of it.
    if (review?.open === undefined) return [];
    const what = shortOf(review.subject);
    const { open } = review;
    return [
      {
        key: one.key,
        agent: true,
        icon: "check-circle",
        title: t`Review of ${what} finished`,
        meta:
          open === 0
            ? t`Nothing open`
            : t`${plural(open, { one: "# concern open", other: "# concerns open" })}`,
        href: reviewHref(review.id),
        since: one.at,
        kind: "agent_done",
      },
    ];
  };
  const ended = [...unanswered, ...(work.data?.ended ?? []).flatMap(endedOf)];
  const settings = useRequest("settings.get", { scope: "project" });
  // biome-ignore lint/correctness/useExhaustiveDependencies: the page of the settings is left by a change of route.
  useEffect(settings.reload, [route]);
  const listed = ({ kind }: ForYouItem) =>
    kind === undefined || settings.data?.values[`notifications.${kind}.inApp`]?.value !== false;

  const waiting = ask.length + decide.length;
  const ready =
    agent.state !== "unknown" &&
    [tasks, work, suggestions, documents, suggested, searches].every(({ loading }) => !loading) &&
    sessions.data !== undefined;
  return {
    ask,
    decide,
    run,
    earlier: [...news, ...ended.filter(listed)],
    ended,
    before,
    ready,
    waiting,
    running: run.length,
    problem,
  };
}
