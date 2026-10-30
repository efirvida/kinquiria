/** The project's taxonomy over the protocol (ADR-0011, ADR-0013 decision 9, ADR-0030 decision 10): a person approves, a rule only proposes. */
import { userInfo } from "node:os";
import {
  type AssignerSource,
  assignFromConcepts,
  confirmAssignment,
  diffVersions,
  effectiveAssignments,
  listConcepts,
  overrideAssignment,
  readTaxonomy,
  recordAssignments,
  recordTaxonomyRun,
  saveTheme,
  summarise,
  themeHistory,
} from "@kinquiria/harness";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { domain, domainAsync, MethodError } from "./errors.js";
import type { Methods } from "./protocol.js";

const PAGE = 500;
/** Beyond this many sources the counts would describe a part of the project, not the project. */
const MAX_SOURCES = 50_000;
const PROCEDURE = "procedure:concept-rules";

type Sources = (
  params: Methods["library.sources"]["params"],
) => Methods["library.sources"]["result"];

const slug = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

export function createVocabularyTaxonomyService(options: {
  workspace: string;
  now: () => Date;
  /** The rows of the project path with their keywords; the same port the Keywords view reads. */
  sources: Sources;
  changed: () => void;
  /** Who is deciding; a recorded claim, not an authentication. */
  person?: string;
}) {
  const approvedBy = options.person ?? `human:${userInfo().username}`;
  const ts = () => options.now().toISOString();

  function collect() {
    const rows: {
      ref: string;
      title: string;
      year?: number;
      firstAuthor?: string;
      forms: string[];
    }[] = [];
    let offset = 0;
    for (;;) {
      const page = options.sources({ includeKeywords: true, offset, limit: PAGE });
      for (const row of page.rows)
        rows.push({
          ref: row.qualifiedRef,
          title: row.title,
          ...(row.year === undefined ? {} : { year: row.year }),
          ...(row.firstAuthor === undefined ? {} : { firstAuthor: row.firstAuthor }),
          forms: [...new Set((row.keywords ?? []).map(normalizeKeyword).filter((f) => f !== ""))],
        });
      offset += page.rows.length;
      if (page.rows.length === 0 || offset >= page.total) break;
      if (offset >= MAX_SOURCES)
        throw new Error("this project has more sources than the taxonomy can count");
    }
    return rows;
  }

  function pick(
    state: ReturnType<typeof readTaxonomy>,
    versionId: number | undefined,
  ): number | undefined {
    const wanted = versionId ?? state.current;
    if (wanted !== undefined && !state.versions.some((v) => v.version === wanted))
      throw new MethodError("not_found", `version ${wanted} does not exist`);
    return wanted;
  }

  function get(params: { versionId?: number }): Methods["taxonomy.get"]["result"] {
    const state = readTaxonomy(options.workspace);
    const selected = pick(state, params.versionId);
    const shown = state.versions.find((v) => v.version === selected);
    const summary = summarise(
      state,
      collect().map((row) => row.ref),
      selected,
    );
    const earlier = state.versions.filter(
      (v) => v.status === "approved" && selected !== undefined && v.version < selected,
    );
    const previous = earlier.at(-1);
    const diff =
      previous === undefined || selected === undefined
        ? undefined
        : diffVersions(state, previous.version, selected);
    const { version: _v, perTheme, ...rest } = summary;
    return {
      versions: [...state.versions].reverse().map((v) => ({
        version: v.version,
        status: v.status,
        current: v.version === state.current,
        themeCount: v.themes.filter((t) => !t.reserved).length,
        proposedBy: v.proposedBy,
        ...(v.approvedBy === undefined ? {} : { approvedBy: v.approvedBy }),
        ...(v.approvedTs === undefined ? {} : { approvedTs: v.approvedTs }),
        ...(v.note === undefined ? {} : { note: v.note }),
      })),
      themes: (shown?.themes ?? []).map((theme) => ({
        id: theme.id,
        label: theme.label,
        ...(theme.parentId === undefined ? {} : { parentId: theme.parentId }),
        definition: theme.definition,
        includes: [...theme.includes],
        excludes: [...theme.excludes],
        reserved: theme.reserved,
        isNew: diff?.added.includes(theme.id) ?? false,
        counts: perTheme[theme.id] ?? { confirmed: 0, proposed: 0, unstable: 0 },
      })),
      summary: rest,
      ...(selected === undefined ? {} : { selected }),
      ...(state.current === undefined ? {} : { current: state.current }),
      ...(shown?.approvedBy === undefined ? {} : { approvedBy: shown.approvedBy }),
      ...(shown?.approvedTs === undefined ? {} : { approvedTs: shown.approvedTs }),
      ...(diff === undefined
        ? {}
        : {
            diff: {
              ...diff,
              moved: diff.moved.map((m) => ({
                id: m.id,
                ...(m.from === undefined ? {} : { from: m.from }),
                ...(m.to === undefined ? {} : { to: m.to }),
              })),
            },
          }),
    };
  }

  return {
    get: (params: { versionId?: number }) => domain(() => get(params)),

    saveTheme: (params: Methods["taxonomy.theme.save"]["params"]) =>
      domainAsync(async () => {
        const state = readTaxonomy(options.workspace);
        const existing = state.versions.find((v) => v.version === state.current)?.themes ?? [];
        const given = params.theme.id;
        if (given !== undefined && !existing.some((t) => t.id === given))
          throw new MethodError("not_found", `theme ${given} does not exist`);
        let id = given;
        if (id === undefined) {
          const base = `${params.theme.parentId === undefined ? "" : `${params.theme.parentId}.`}${slug(params.theme.label)}`;
          if (slug(params.theme.label) === "")
            throw new Error("label: a theme needs a name that can make an id");
          id = base;
          for (let n = 2; existing.some((t) => t.id === id); n++) id = `${base}-${n}`;
        }
        const outcome = await saveTheme(options.workspace, {
          theme: {
            id,
            label: params.theme.label,
            ...(params.theme.parentId === undefined ? {} : { parentId: params.theme.parentId }),
            definition: params.theme.definition,
            includes: params.theme.includes ?? [],
            excludes: params.theme.excludes ?? [],
          },
          ...(params.note === undefined ? {} : { note: params.note }),
          approvedBy,
          ts: ts(),
        });
        options.changed();
        return { version: outcome.version, themeId: id, created: outcome.created };
      }),

    run: () =>
      domainAsync(async () => {
        const state = readTaxonomy(options.workspace);
        const version = state.versions.find((v) => v.version === state.current);
        if (version === undefined) return { examined: 0, proposed: 0 };
        const rows = collect();
        const sources: AssignerSource[] = rows.map((row) => ({ ref: row.ref, forms: row.forms }));
        const made = assignFromConcepts(sources, version, listConcepts(options.workspace));
        const { recorded } = await recordAssignments(options.workspace, {
          assignments: made,
          version: version.version,
          by: PROCEDURE,
          ts: ts(),
        });
        const examined = new Set(state.examined);
        const fresh = rows.filter((row) => !examined.has(row.ref)).map((row) => row.ref);
        if (fresh.length > 0)
          await recordTaxonomyRun(options.workspace, {
            examined: fresh,
            version: version.version,
            by: PROCEDURE,
            ts: ts(),
          });
        if (recorded > 0 || fresh.length > 0) options.changed();
        return { version: version.version, examined: rows.length, proposed: recorded };
      }),

    confirm: (params: { sourceRef: string; themeId: string }) =>
      domainAsync(async () => {
        await confirmAssignment(options.workspace, {
          ref: params.sourceRef,
          themeId: params.themeId,
          approvedBy,
          ts: ts(),
        });
        options.changed();
        return { version: readTaxonomy(options.workspace).current ?? 0 };
      }),

    override: (params: { sourceRef: string; themeId: string; fromThemeId?: string }) =>
      domainAsync(async () => {
        await overrideAssignment(options.workspace, {
          ref: params.sourceRef,
          themeId: params.themeId,
          ...(params.fromThemeId === undefined ? {} : { fromThemeId: params.fromThemeId }),
          approvedBy,
          ts: ts(),
        });
        options.changed();
        return { version: readTaxonomy(options.workspace).current ?? 0 };
      }),

    assignments: (params: { themeId: string; versionId?: number }) =>
      domain((): Methods["taxonomy.theme.assignments"]["result"] => {
        const state = readTaxonomy(options.workspace);
        const selected = pick(state, params.versionId);
        const shown = state.versions.find((v) => v.version === selected);
        if (shown === undefined || !shown.themes.some((t) => t.id === params.themeId))
          throw new MethodError("not_found", `theme ${params.themeId} does not exist`);
        const rows = new Map(collect().map((row) => [row.ref, row]));
        const own = effectiveAssignments(state, selected).filter(
          (a) => a.themeId === params.themeId && a.effective !== "overridden" && rows.has(a.ref),
        );
        const count = (name: string) => own.filter((a) => a.effective === name).length;
        return {
          themeId: params.themeId,
          assignments: own.map((a) => {
            const row = rows.get(a.ref);
            return {
              sourceRef: a.ref,
              title: row?.title ?? a.ref,
              ...(row?.year === undefined ? {} : { year: row.year }),
              ...(row?.firstAuthor === undefined ? {} : { firstAuthor: row.firstAuthor }),
              state: a.effective,
              origin: a.origin,
              version: a.version,
              by: a.by,
              ts: a.ts,
            };
          }),
          counts: {
            confirmed: count("confirmed"),
            proposed: count("proposed"),
            unstable: count("unstable"),
          },
          reassessment: count("unstable"),
          history: themeHistory(state, params.themeId),
        };
      }),
  };
}
