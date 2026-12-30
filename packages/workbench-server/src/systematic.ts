/** Systematic reviews for their page (ADR-0019): what the store keeps, joined with the works and the libraries. */
import {
  addWorks,
  allCells,
  attachRun,
  createSystematic,
  currentProtocol,
  decide,
  decidedEarlier,
  decisions,
  elsewhereOf,
  excludedFor,
  findWork,
  flowOf,
  type Judgment,
  type JudgmentRecord,
  listSystematic,
  locate,
  markImported,
  outcomeOf,
  pagedText,
  readProtocols,
  readSystematic,
  readWork,
  rejectSuggestion,
  reviewKeys,
  type Stage,
  type StoredWork,
  type SystematicReview,
  saveProtocol,
  saveWork,
  setCell,
  settle,
  shownCell,
  stageKeys,
  standing,
  suggestion,
  waitsForAgent,
  workKey,
  workPlaces,
} from "@kinquiria/harness";
import { hashText, IMPORT_FORMAT } from "@kinquiria/library";
import { citedWho, familyName } from "./cite-name.js";
import { refusal } from "./errors.js";
import { retractionMarks } from "./library-rows.js";
import type { Methods } from "./methods.js";

type Params<M extends keyof Methods> = Methods[M]["params"];
type Result<M extends keyof Methods> = Methods[M]["result"];
type Said = NonNullable<Result<"systematic.works">["rows"][number]["person"]>;

const READ_WORK = "reading" as const;
const READ_TOOLS = ["systematic_read"] as const;
/** The works behind a number of the flow that its panel lists. */
const FLOW_LIST = 20;
const flat = (words: string): string =>
  words
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\u00ad]+/g, " ")
    .trim();

export function createSystematicService(options: {
  readonly workspace: string;
  readonly now: () => Date;
  /** The person at the keyboard, as the records name them. */
  readonly actor: string;
  readonly scopes: () => readonly { readonly id: string; readonly root: string }[];
  readonly search: (
    params: Methods["discover.search"]["params"],
  ) => Promise<Methods["discover.search"]["result"]>;
  /** What a library says of one of its references. Throws when it has no such reference. */
  readonly reference: (qualifiedRef: string) => Result<"library.source">;
  readonly changed: (id: string) => void;
  /** Throws when no agent can be asked. */
  readonly ready: () => void;
  readonly start: (request: {
    review: string;
    text: string;
    shown: string;
    work: typeof READ_WORK;
    tools: readonly string[];
  }) => Promise<string>;
  /** Whether the agent is reading the works of this review now. */
  readonly reading: (id: string) => boolean;
}) {
  const { workspace } = options;
  const review = (id: string): SystematicReview => {
    const found = /^V-\d{4,}$/.test(id) ? readSystematic(workspace, id) : undefined;
    if (found === undefined) throw refusal("not_found", "no review {id}", { id });
    return found;
  };
  /** One look at the libraries for a request: where each work is, and whether its text can be read. */
  const looking = () => {
    const scopes = options.scopes();
    const places = workPlaces(scopes);
    const marks = retractionMarks(scopes);
    const works = new Map<string, StoredWork | undefined>();
    const workOf = (key: string) => {
      if (!works.has(key)) works.set(key, readWork(workspace, key));
      return works.get(key);
    };
    const refOf = (key: string) => {
      const work = workOf(key);
      const found = work === undefined ? undefined : places.reference(work);
      return found === undefined ? undefined : `${found.libraryId}:${found.sourceId}`;
    };
    return {
      workOf,
      hasText: (key: string) => {
        const work = workOf(key);
        return work !== undefined && places.text(work) !== undefined;
      },
      textOf: (key: string) => {
        const work = workOf(key);
        return work === undefined ? undefined : places.text(work);
      },
      refOf,
      markOf: (key: string) => {
        const ref = refOf(key);
        return ref === undefined ? undefined : marks(ref);
      },
    };
  };
  const shown = (key: string, look: ReturnType<typeof looking>) => {
    const work = look.workOf(key);
    const ref = look.refOf(key);
    const retraction = look.markOf(key);
    return {
      key,
      title: work?.title ?? key,
      meta: [citedWho(work?.authors ?? []), work?.year, work?.venue]
        .filter((part) => part !== undefined && part !== "")
        .join(" · "),
      ...(ref === undefined ? {} : { ref }),
      ...(retraction === undefined ? {} : { retraction }),
    };
  };
  const said = (one: Judgment | undefined): { person?: Said } | Record<string, never> =>
    one === undefined
      ? {}
      : {
          person: {
            outcome: outcomeOf(one.verdict),
            ts: one.ts,
            ...(one.criterion === undefined ? {} : { criterion: one.criterion }),
            ...(one.quote === undefined ? {} : { quote: one.quote }),
            ...(one.page === undefined ? {} : { page: one.page }),
            ...(one.found === undefined ? {} : { found: one.found }),
            ...(one.reason === undefined ? {} : { reason: one.reason }),
            ...(one.version === undefined ? {} : { version: one.version }),
          },
        };
  /** Where the words of a decision or of a value are, for a person: in the text of the stage, or they are refused. */
  const placed = async (
    look: ReturnType<typeof looking>,
    stage: Stage,
    key: string,
    quote: string,
  ): Promise<{ found: true; page?: number }> => {
    if (stage === "abstract") {
      const work = look.workOf(key);
      if (flat(`${work?.title ?? ""}\n${work?.abstract ?? ""}`).includes(flat(quote)))
        return { found: true };
      // A work whose abstract nothing says is screened by its text, when it is here.
      if (work?.abstract?.trim() || look.textOf(key) === undefined)
        throw refusal(
          "rejected",
          "That sentence is not in the title or the abstract. Copy it as it is written there.",
        );
    }
    const text = look.textOf(key);
    if (text === undefined)
      throw refusal("rejected", "The text of that work is not in your library.");
    const at = locate(await pagedText(text.file), quote);
    if (!at.found)
      throw refusal(
        "rejected",
        "That sentence is not in the text of the work. Copy it as it is printed.",
      );
    return { found: true, ...(at.page === undefined ? {} : { page: at.page }) };
  };
  /** The work that a reference of a library is, in the store of works: the one a search kept, or one made of what the library says. */
  const workOfReference = ({ libraryId, sourceId, metadata }: Result<"library.source">): string => {
    const { title, authors, year, venue, doi, abstract, identifiers } = metadata;
    const arxiv = identifiers.find(({ scheme }) => scheme === "arxiv")?.value;
    const fields = {
      title,
      authors,
      ...(year === undefined ? {} : { year: String(year) }),
      ...(venue === undefined ? {} : { container: venue }),
      ...(doi === undefined ? {} : { doi }),
      ...(arxiv === undefined ? {} : { arxiv }),
      ...(abstract === undefined ? {} : { abstract }),
    };
    const raw = JSON.stringify(fields);
    const work =
      findWork(workspace, fields) ??
      saveWork(workspace, {
        key: workKey(fields),
        fields,
        foundBy: [],
        provider: "library",
        entry: { position: 0, raw, rawHash: hashText(raw), fields, problems: [] },
        format: IMPORT_FORMAT.extractedReferences,
        adapterVersion: "library-reference@1",
        payloadHash: hashText(raw),
      });
    markImported(workspace, work.key, { libraryId, sourceId, ts: options.now().toISOString() });
    return work.key;
  };
  const counted = (found: SystematicReview, look: ReturnType<typeof looking>) =>
    flowOf(workspace, found, look.hasText);
  /** The included works that were retracted, or that a source reports as retracted. */
  const retracted = (found: SystematicReview, look: ReturnType<typeof looking>) => {
    const read = decisions(workspace, found.id, "full");
    return stageKeys(workspace, found, "full", look.hasText).keys.filter(
      (key) =>
        standing(read.get(key)) === "include" &&
        ["retracted", "reported"].includes(look.markOf(key) ?? ""),
    );
  };
  const wholeFlow = (found: SystematicReview, look: ReturnType<typeof looking>) => ({
    ...counted(found, look),
    retracted: retracted(found, look).length,
  });
  const runSearch = async (id: string): Promise<Result<"systematic.search">> => {
    const found = review(id);
    const { search } = currentProtocol(workspace, id);
    const before = reviewKeys(workspace, found).length;
    if (search.query.trim() === "" || search.providers.length === 0)
      return { status: "ok", found: 0, added: 0 };
    const result = await options.search({
      query: search.query,
      providers: search.providers as Methods["discover.search"]["params"]["providers"],
      ...(search.yearFrom === undefined ? {} : { yearFrom: search.yearFrom }),
      ...(search.yearTo === undefined ? {} : { yearTo: search.yearTo }),
      question: currentProtocol(workspace, id).question,
    });
    if (result.status !== "ok" || result.runId === undefined)
      return { status: "offline", found: 0, added: 0 };
    const now = attachRun(workspace, id, result.runId);
    options.changed(id);
    return {
      status: "ok",
      found: result.unique,
      added: reviewKeys(workspace, now).length - before,
    };
  };
  const did = <T>(id: string, value: T): T => {
    options.changed(id);
    return value;
  };

  return {
    list(): Result<"systematic.list"> {
      const look = looking();
      return {
        reviews: listSystematic(workspace).map((one) => {
          const flow = counted(one, look);
          return {
            id: one.id,
            name: one.name,
            waiting:
              flow.abstract.todo + flow.abstract.conflict + flow.full.todo + flow.full.conflict,
          };
        }),
      };
    },

    get({ id }: Params<"systematic.get">): Result<"systematic.get"> {
      const found = review(id);
      const look = looking();
      const flow = counted(found, look);
      const versions = readProtocols(workspace, id);
      const {
        version,
        ts: _ts,
        by: _by,
        ...protocol
      } = versions.at(-1) ?? currentProtocol(workspace, id);
      const made = [
        ...decisions(workspace, id, "abstract").values(),
        ...decisions(workspace, id, "full").values(),
      ];
      const first = decisions(workspace, id, "abstract");
      const those = (stage: Stage, which: (record: JudgmentRecord | undefined) => boolean) => {
        const records = decisions(workspace, id, stage);
        return stageKeys(workspace, found, stage, look.hasText).keys.filter((key) =>
          which(records.get(key)),
        ).length;
      };
      const earlier = (stage: Stage) => those(stage, (one) => decidedEarlier(one, version));
      const forAgent = (stage: Stage) =>
        those(stage, (one) => waitsForAgent(one, protocol.readers));
      return {
        id,
        name: found.name,
        version,
        protocol,
        versions: versions
          .map((one) => ({
            version: one.version,
            ts: one.ts,
            by: one.by,
            you: one.by === options.actor,
            decisions: made.filter((record) => record.person?.version === one.version).length,
          }))
          .reverse(),
        total: flow.different,
        abstract: flow.abstract,
        full: flow.full,
        noText: flow.noText,
        missing: reviewKeys(workspace, found).filter(
          (key) => standing(first.get(key)) === "include" && look.refOf(key) === undefined,
        ),
        earlier: { abstract: earlier("abstract"), full: earlier("full") },
        forAgent: { abstract: forAgent("abstract"), full: forAgent("full") },
        ids: [
          ...new Set(
            versions.flatMap((one) => [...one.criteria, ...one.fields].map((part) => part.id)),
          ),
        ],
        reading: options.reading(id),
        ...(found.runIds.length === 0 ? {} : { run: found.runIds.at(-1) as string }),
      };
    },

    async create({
      name,
      protocol,
    }: Params<"systematic.create">): Promise<Result<"systematic.create">> {
      const { id } = createSystematic(
        workspace,
        { name, protocol },
        { by: options.actor, now: options.now() },
      );
      options.changed(id);
      return { id, search: await runSearch(id) };
    },
    search: ({ id }: Params<"systematic.search">) => runSearch(id),
    add({ id, refs, from }: Params<"systematic.add">): Result<"systematic.add"> {
      review(id);
      // Every reference is read before anything is written: one that is not there adds none.
      const keys = refs.map(options.reference).map((one) => workOfReference(one));
      const added = addWorks(workspace, id, keys, from, { by: options.actor, now: options.now() });
      return did(id, { added: added.length });
    },
    saveProtocol({
      id,
      protocol,
    }: Params<"systematic.protocol.save">): Result<"systematic.protocol.save"> {
      review(id);
      const { version } = saveProtocol(workspace, id, protocol, {
        by: options.actor,
        now: options.now(),
      });
      return did(id, { version });
    },

    works({
      id,
      stage,
      show,
      limit = 200,
    }: Params<"systematic.works">): Result<"systematic.works"> {
      const found = review(id);
      const look = looking();
      const records = decisions(workspace, id, stage);
      const { version } = currentProtocol(workspace, id);
      const keys = stageKeys(workspace, found, stage, look.hasText).keys.filter((key) =>
        show === "earlier"
          ? decidedEarlier(records.get(key), version)
          : standing(records.get(key)) === show,
      );
      return {
        total: keys.length,
        rows: keys.slice(0, Math.max(1, Math.min(limit, 500))).map((key) => {
          const record: JudgmentRecord | undefined = records.get(key);
          const work = look.workOf(key);
          const mine = said(record?.person).person;
          const agent = said(record?.agent).person;
          return {
            ...shown(key, look),
            standing: standing(record),
            suggested: suggestion(record) !== undefined,
            ...(work?.abstract ? { abstract: work.abstract } : {}),
            ...(mine === undefined ? {} : { person: mine }),
            ...(agent === undefined ? {} : { agent }),
            ...(record?.settled === undefined
              ? {}
              : {
                  settled: {
                    outcome: outcomeOf(record.settled.verdict),
                    reason: record.settled.reason,
                    ts: record.settled.ts,
                    ...(record.settled.criterion === undefined
                      ? {}
                      : { criterion: record.settled.criterion }),
                  },
                }),
          };
        }),
      };
    },

    async decide({
      id,
      stage,
      key,
      outcome,
      criterion,
      quote,
    }: Params<"systematic.decide">): Promise<Record<string, never>> {
      review(id);
      const words = quote?.trim() ?? "";
      const at = words === "" ? undefined : await placed(looking(), stage, key, words);
      decide(
        workspace,
        id,
        stage,
        key,
        { outcome, criterion, ...(at === undefined ? {} : { quote: words, ...at }) },
        { by: "person" },
        options.now(),
      );
      return did(id, {});
    },
    accept({ id, stage, key }: Params<"systematic.accept">): Record<string, never> {
      review(id);
      const proposed = suggestion(decisions(workspace, id, stage).get(key));
      if (proposed === undefined)
        throw refusal("rejected", "The agent suggests nothing for that work.");
      const { criterion, quote, page, found } = proposed;
      decide(
        workspace,
        id,
        stage,
        key,
        { outcome: outcomeOf(proposed.verdict), criterion, quote, page, found },
        { by: "person" },
        options.now(),
      );
      return did(id, {});
    },
    reject({ id, stage, key }: Params<"systematic.reject">): Record<string, never> {
      review(id);
      rejectSuggestion(workspace, id, stage, key);
      return did(id, {});
    },
    settle({
      id,
      stage,
      key,
      outcome,
      reason,
    }: Params<"systematic.settle">): Record<string, never> {
      review(id);
      settle(workspace, id, stage, key, outcome, reason, options.now());
      return did(id, {});
    },

    values({ id }: Params<"systematic.values">): Result<"systematic.values"> {
      const found = review(id);
      const look = looking();
      const read = decisions(workspace, id, "full");
      const cells = allCells(workspace, id);
      const { fields } = currentProtocol(workspace, id);
      return {
        fields,
        rows: reviewKeys(workspace, found)
          .filter((key) => standing(read.get(key)) === "include")
          .map((key) => {
            const work = look.workOf(key);
            const ref = look.refOf(key);
            return {
              key,
              name:
                [familyName(work?.authors?.[0] ?? ""), work?.year]
                  .filter((part) => part !== undefined && part !== "")
                  .join(" ") ||
                (work?.title ?? key),
              ...(ref === undefined ? {} : { ref }),
              cells: Object.fromEntries(
                fields.flatMap(({ id: field }) => {
                  const cell = shownCell(cells.get(key)?.cells[field]);
                  if (cell === undefined) return [];
                  const { shown: state, value, quote, page } = cell;
                  return [
                    [
                      field,
                      {
                        shown: state,
                        ...(value === undefined ? {} : { value }),
                        ...(quote === undefined ? {} : { quote }),
                        ...(page === undefined ? {} : { page }),
                      },
                    ],
                  ];
                }),
              ),
            };
          }),
      };
    },
    async setValue({
      id,
      key,
      field,
      act,
      value,
      quote,
    }: Params<"systematic.value.set">): Promise<Record<string, never>> {
      review(id);
      const by = { by: "person" } as const;
      if (act === "change") {
        const words = quote?.trim() ?? "";
        if (words === "") throw refusal("rejected", "A value needs the sentence that shows it.");
        const at = await placed(looking(), "full", key, words);
        setCell(
          workspace,
          id,
          key,
          field,
          { state: "overridden", value, quote: words, ...at },
          by,
          options.now(),
        );
      } else
        setCell(
          workspace,
          id,
          key,
          field,
          { state: act === "confirm" ? "confirmed" : "not_reported" },
          by,
          options.now(),
        );
      return did(id, {});
    },

    flow({ id }: Params<"systematic.flow">): Result<"systematic.flow"> {
      return wholeFlow(review(id), looking());
    },
    flowWorks({
      id,
      part,
      criterion,
    }: Params<"systematic.flow.works">): Result<"systematic.flow.works"> {
      const found = review(id);
      const look = looking();
      const all = reviewKeys(workspace, found);
      const first = decisions(workspace, id, "abstract");
      const second = decisions(workspace, id, "full");
      const full = stageKeys(workspace, found, "full", look.hasText);
      const at = (records: ReadonlyMap<string, JudgmentRecord>, where: string) => (key: string) =>
        standing(records.get(key)) === where &&
        (criterion === undefined || excludedFor(records.get(key)) === criterion);
      const keys = {
        found: all,
        twice: all.filter((key) => (look.workOf(key)?.foundBy.length ?? 0) > 1),
        elsewhere: elsewhereOf(workspace, found)
          .filter(({ from }) => criterion === undefined || from === criterion)
          .map(({ key }) => key),
        screened: all.filter((key) => standing(first.get(key)) !== "todo"),
        excluded: all.filter(at(first, "exclude")),
        unclear: all.filter(at(first, "unclear")),
        todo: all.filter(at(first, "todo")),
        conflict: all.filter(at(first, "conflict")),
        toRead: [...full.keys, ...full.noText],
        noText: full.noText,
        read: full.keys,
        fullExcluded: full.keys.filter(at(second, "exclude")),
        fullTodo: full.keys.filter(
          (key) => !["include", "exclude"].includes(standing(second.get(key))),
        ),
        included: full.keys.filter(at(second, "include")),
        retracted: retracted(found, look),
      }[part];
      return {
        total: keys.length,
        works: keys.slice(0, FLOW_LIST).map((key) => shown(key, look)),
      };
    },

    async read({ id, stage }: Params<"systematic.read">): Promise<Result<"systematic.read">> {
      const found = review(id);
      options.ready();
      if (options.reading(id))
        throw refusal("rejected", "The agent is already reading the works of this review.");
      const look = looking();
      const { keys, noText } = stageKeys(workspace, found, stage, look.hasText);
      if (keys.length === 0)
        throw stage === "abstract"
          ? refusal("rejected", "This review has no works yet: run its search first.")
          : noText.length > 0
            ? refusal("rejected", "None of the included works has its text in your library.")
            : refusal("rejected", "No work is included by its title and abstract yet.");
      const taskId = await options.start({
        review: id,
        work: READ_WORK,
        tools: READ_TOOLS,
        shown:
          stage === "abstract"
            ? `Screen the works of “${found.name}” by title and abstract`
            : `Read in full the works of “${found.name}”`,
        text: [
          `Read the works of the systematic review ${id} (“${found.name}”) that wait at the stage ${stage === "abstract" ? "title and abstract" : "full text"}.`,
          `Call systematic_read once with workspace ${workspace}, review ${id} and stage ${stage}. It reads every work with its own independent judge and records proposals; do not read the works yourself and do not call it again unless it says that works remain.`,
          "This task only proposes: a person accepts, rejects or settles. Do not call any other tool that writes.",
          "Finally say in one or two sentences how many works were read and what was proposed, with the numbers the tool gave. If a work failed, or values were not read, name it and give the reason that the tool gave.",
        ].join("\n"),
      });
      options.changed(id);
      return { taskId };
    },

    /** All that a review holds, for what is written of it as files (`systematic-export.ts`). */
    material(id: string) {
      const found = review(id);
      const look = looking();
      const works = reviewKeys(workspace, found);
      return {
        review: found,
        protocol: currentProtocol(workspace, id),
        flow: wholeFlow(found, look),
        works,
        readInFull: stageKeys(workspace, found, "full", look.hasText).keys,
        abstract: decisions(workspace, id, "abstract"),
        full: decisions(workspace, id, "full"),
        cells: allCells(workspace, id),
        workOf: look.workOf,
        refOf: look.refOf,
      };
    },
  };
}

export type ReviewMaterial = ReturnType<ReturnType<typeof createSystematicService>["material"]>;
