import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { HttpClient } from "@kinquiria/discovery";
import { fixturePdf } from "./fixture.js";
import type { CitationCountsTask, DoiLookupTask } from "./methods.js";
import { errorOf, importBibliography, withHarness } from "./test-support.js";
import { agreement, alike, titleLikeness } from "./title-search.js";

/** Works the invented Crossref holds, found by the words asked for. */
const WORKS = [
  {
    title: ["Damage growth in scarf repairs"],
    author: [{ family: "Adler", given: "Karin" }],
    issued: { "date-parts": [[2020]] },
    "container-title": ["Composites Part B"],
    DOI: "10.5555/CPB.2020.077",
  },
  {
    title: ["Damage growth in scarf repairs"],
    author: [{ family: "Zhou", given: "Lin" }],
    issued: { "date-parts": [[1998]] },
    DOI: "10.5555/other.1998.1",
  },
];
function network(mode: "up" | "down" = "up") {
  const asked: string[] = [];
  const json = (body: unknown) => ({ status: 200, headers: {}, body: JSON.stringify(body) });
  const client: HttpClient = {
    async get(url) {
      asked.push(url);
      if (mode === "down") return { status: 503, headers: {}, body: "unavailable" };
      const { host, pathname, searchParams } = new URL(url);
      if (host === "api.crossref.org") {
        if (pathname === "/works")
          return json({
            message: {
              items: searchParams.get("query.bibliographic")?.startsWith("Damage") ? WORKS : [],
            },
          });
        return { status: 404, headers: {}, body: "" };
      }
      const filter = searchParams.get("filter") ?? "";
      if (searchParams.get("select") === "doi,cited_by_count")
        return json({
          results: filter
            .replace("doi:", "")
            .split("|")
            .slice(1)
            .map((doi) => ({ doi: `https://doi.org/${doi}`, cited_by_count: 41 })),
        });
      if (filter === "pmid:12345678")
        return json({ results: [{ doi: "https://doi.org/10.5555/pm.1" }] });
      if (filter === "doi:10.5555/pm.1")
        return json({
          results: [
            { doi: "https://doi.org/10.5555/pm.1", title: "Peel tests", publication_year: 2011 },
          ],
        });
      return json({ results: [] });
    },
  };
  return { client, asked };
}
const BIB = `@article{adler, title={Damage growth in scarf repairs}, author={Adler, K.}, year={2020}}
@article{pubmed, title={Peel tests}, author={Moss, A.}, year={2011}, url={https://pubmed.ncbi.nlm.nih.gov/12345678/}}
@misc{lost, title={A note nobody published}, author={Nobody, N.}, year={2001}}`;

test("a DOI found by title waits for the person; one a stated number leads to is recorded", () => {
  const net = network();
  return withHarness(
    async ({ call, raw, finished, fixture }) => {
      writeFileSync(join(fixture.projectDir, "nodoi.bib"), BIB);
      const {
        sourceIds: [adler, pubmed, lost],
      } = await importBibliography(call, "nodoi.bib", "thesis");
      const { missing } = await call("library.dois.preview", { libraryId: "thesis" });
      assert.ok(missing >= 3);
      const run = async () => {
        const { taskId } = await call("library.dois.start", { libraryId: "thesis" });
        return (await finished(taskId)) as unknown as DoiLookupTask;
      };
      const task = await run();
      assert.equal(task.state, "done");
      assert.equal(task.progress?.counts.by_title, 1);
      assert.equal(task.progress?.counts.found, 1);

      const of = async (id: string | undefined) =>
        (await call("library.source", { qualifiedRef: `thesis:${id}` })).metadata;
      assert.equal((await of(pubmed)).doi, "10.5555/pm.1");
      assert.equal((await of(lost)).doiMatch, undefined);
      const waiting = await of(adler);
      assert.equal(waiting.doi, undefined, "a title match is never written by itself");
      assert.deepEqual(
        { ...waiting.doiMatch, asOf: "" },
        {
          doi: "10.5555/cpb.2020.077",
          by: "crossref",
          title: "Damage growth in scarf repairs",
          authors: ["Adler, Karin"],
          year: "2020",
          venue: "Composites Part B",
          sameAuthor: true,
          sameYear: true,
          asOf: "",
        },
      );
      const qualifiedRef = `thesis:${adler}`;
      const pending = async () =>
        (await call("library.dois.list", {})).pending.map((one) => one.qualifiedRef);
      assert.deepEqual(await pending(), [qualifiedRef]);

      // Asked again while it waits: the same question, once, and nobody is asked about it.
      const before = net.asked.length;
      assert.equal((await run()).progress?.counts.by_title, 1);
      assert.ok(!net.asked.slice(before).some((url) => url.includes("Damage")));

      await call("library.dois.decide", { qualifiedRef, decision: "rejected" });
      assert.deepEqual(await pending(), []);
      assert.equal(
        (await run()).progress?.counts.by_title,
        0,
        "a rejected work is not proposed again",
      );
      assert.equal(
        errorOf(await raw("library.dois.decide", { qualifiedRef, decision: "accepted" })).code,
        "rejected",
      );
    },
    { http: net.client },
  );
});

test("an accepted DOI is the person's edit, and one another reference holds is refused", () =>
  withHarness(
    async ({ call, raw, finished, fixture }) => {
      writeFileSync(join(fixture.projectDir, "nodoi.bib"), BIB);
      const { sourceIds } = await importBibliography(call, "nodoi.bib", "thesis");
      const qualifiedRef = `thesis:${sourceIds[0]}`;
      const { taskId } = await call("library.dois.start", { libraryId: "thesis" });
      await finished(taskId);
      const other = `thesis:${sourceIds[2]}`;
      await call("library.source.edit", {
        qualifiedRef: other,
        fields: { doi: "10.5555/cpb.2020.077" },
      });
      const refused = await raw("library.dois.decide", { qualifiedRef, decision: "accepted" });
      assert.equal(errorOf(refused).code, "duplicate");
      await call("library.source.edit", { qualifiedRef: other, fields: {}, clear: ["doi"] });
      await call("library.dois.decide", { qualifiedRef, decision: "accepted" });
      const { metadata } = await call("library.source", { qualifiedRef });
      assert.equal(metadata.doi, "10.5555/cpb.2020.077");
      assert.equal(metadata.doiMatch, undefined);
      assert.ok(metadata.typed?.fields.includes("doi"));
    },
    { http: network().client },
  ));

test("citation counts are read again by DOI, dated, and an unknown DOI keeps what it had", () => {
  const net = network();
  return withHarness(
    async ({ call, finished }) => {
      const { taskId } = await call("library.citationCounts.start", { libraryId: "thesis" });
      const task = (await finished(taskId)) as unknown as CitationCountsTask;
      assert.equal(task.state, "done");
      const { read = 0, not_found = 0, no_doi = 0 } = task.progress?.counts ?? {};
      assert.ok(read > 0);
      assert.equal(not_found, 1, "the first DOI is one OpenAlex does not know");
      const { rows } = await call("library.sources", { libraryId: "thesis" });
      assert.equal(read + not_found + no_doi, rows.length);
      const counted = await Promise.all(
        rows.map(
          async ({ qualifiedRef }) =>
            (await call("library.source", { qualifiedRef })).metadata.citedBy,
        ),
      );
      const fresh = counted.filter((one) => one?.count === 41);
      assert.equal(fresh.length, read);
      assert.equal(fresh[0]?.provider, "openalex");
      const { last } = await call("library.citationCounts.preview", { libraryId: "thesis" });
      assert.equal(last, fresh[0]?.asOf);
      assert.equal(net.asked.length, 1, "many references are one question");
    },
    { http: net.client },
  );
});

test("offline, nothing is asked; a source that does not answer is a failure, never an empty answer", async () => {
  await withHarness(async ({ call, finished }) => {
    for (const method of ["library.dois.start", "library.citationCounts.start"] as const) {
      const { taskId } = await call(method, { libraryId: "thesis" });
      const task = (await finished(taskId)) as unknown as DoiLookupTask;
      assert.equal(task.state, "failed");
      assert.equal(task.offline, true);
    }
  });
  await withHarness(
    async ({ call, finished }) => {
      const { taskId } = await call("library.citationCounts.start", { libraryId: "thesis" });
      const task = (await finished(taskId)) as unknown as CitationCountsTask;
      assert.equal(task.state, "failed");
      assert.match(task.error ?? "", /503/);
    },
    { http: network("down").client },
  );
});

test("the works a file may be are proposed, and the person says which one, or none", () =>
  withHarness(
    async ({ call, raw, finished, fixture }) => {
      mkdirSync(join(fixture.projectDir, "scans"));
      for (const name of ["a", "b", "c"])
        writeFileSync(
          join(fixture.projectDir, "scans", `${name}.pdf`),
          fixturePdf(
            `Body ${name}. The joints were tested until they failed in fatigue.`,
            "Damage growth in scarf repairs",
          ),
        );
      const { taskId } = await call("import.folder.start", {
        folder: "scans",
        libraryId: "thesis",
        lookupOnline: true,
      });
      await finished(taskId);
      const list = async () =>
        (await call("imports.list", {})).documents.filter((one) => one.source.startsWith("scans/"));
      const [a, b, c] = await list();
      assert.equal(a?.fields.title, undefined, "the heading is not taken for the title");
      assert.deepEqual(
        a?.candidates?.map(({ doi }) => doi),
        ["10.5555/cpb.2020.077", "10.5555/other.1998.1"],
      );
      const settle = (id: string | undefined, answer: "work" | "none" | "new", doi?: string) =>
        call("imports.settle", { id: id as string, answer, ...(doi === undefined ? {} : { doi }) });
      const chosen = await settle(a?.id, "work", "10.5555/cpb.2020.077");
      assert.equal(chosen.outcome, "identified");
      assert.equal(chosen.fields.title, "Damage growth in scarf repairs");
      assert.deepEqual(chosen.typed, []);
      assert.equal(chosen.candidates, undefined);
      const { sourceId } = await call("imports.promote", { id: chosen.id, libraryId: "thesis" });
      const added = await call("library.source", { qualifiedRef: `thesis:${sourceId}` });
      assert.equal(added.metadata.doi, "10.5555/cpb.2020.077");
      assert.equal(added.files[0]?.kind, "PDF");

      assert.equal((await settle(b?.id, "new")).settled?.answer, "new");
      const wrong = await raw("imports.settle", {
        id: c?.id as string,
        answer: "work",
        doi: "10.1/x",
      });
      assert.equal(errorOf(wrong).code, "rejected");
      // Typing something is an answer too; a title typed is looked for.
      const typed = await call("imports.update", { id: c?.id as string, fields: { year: "2020" } });
      assert.equal(typed.candidates, undefined);
      const again = await call("imports.findWorks", {
        id: c?.id as string,
        title: "Damage growth in scarf repairs",
      });
      assert.equal(again.candidates?.length, 2);
    },
    { http: network().client },
  ));

test("titles are compared by their words, and the first author and the year say how alike two works are", () => {
  assert.equal(titleLikeness("Fatigue of joints", "fatigue of Joints."), 1);
  assert.equal(titleLikeness("", ""), 0);
  const work = (title: string) => ({ title, doi: `10.1/${title.length}` });
  assert.deepEqual(
    alike("Peel tests of thick joints", [work("Rotor design"), work("Peel tests of joints")]).map(
      ({ title }) => title,
    ),
    ["Peel tests of joints"],
  );
  assert.deepEqual(
    agreement({ authors: ["Muñoz, A."], year: 2020 }, { authors: ["Ana Munoz"], year: "2021" }),
    { author: true, year: false },
  );
  assert.deepEqual(agreement({ authors: [] }, { year: "2021" }), {});
});
