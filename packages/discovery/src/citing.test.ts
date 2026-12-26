import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { budgeted, type HttpClient, type HttpResponse, lookupCitingWorks } from "./index.js";

const DOI = "10.5555/cited.1";
const clock = () => {
  let t = 0;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => t,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
  };
};
const citation = (title: string | null, contexts: unknown, intents: unknown = [], more = {}) => ({
  contexts,
  intents,
  citingPaper: { title, year: 2024, externalIds: { DOI: "10.5555/Citing.1" }, ...more },
});
const page = (data: unknown[], next?: number): HttpResponse => ({
  status: 200,
  headers: {},
  body: JSON.stringify({ offset: 0, ...(next === undefined ? {} : { next }), data }),
});
/** Answers in order, the last one for ever. */
const answers = (...all: HttpResponse[]) => {
  const asked: { url: string; headers?: Readonly<Record<string, string>> | undefined }[] = [];
  const http: HttpClient = {
    async get(url, init) {
      asked.push({ url, headers: init?.headers });
      return all[Math.min(asked.length, all.length) - 1] as HttpResponse;
    },
  };
  return { http, asked };
};

describe("lookupCitingWorks", () => {
  it("lists the works with a sentence, those that compare results first, and counts the rest", async () => {
    const { http, asked } = answers(
      page([
        citation("No label", ["It is cited here."]),
        citation("Nothing", []),
        citation("Background", ["As in [3]."], ["background"]),
        citation(
          "Both",
          ["We follow [3].", "Our error is lower than in [3]."],
          ["methodology", "result"],
        ),
        citation("Method", ["We follow [3]."], ["methodology", "not a label"]),
        null,
      ]),
    );
    const read = await lookupCitingWorks(DOI, { http, clock: clock(), apiKey: "secret-key" });
    assert.ok(read.status === "read");
    assert.deepEqual(
      read.works.map(({ title, uses }) => [title, uses]),
      [
        ["Both", ["result", "methodology"]],
        ["Method", ["methodology"]],
        ["Background", ["background"]],
        ["No label", []],
      ],
    );
    assert.equal(read.citations, 6);
    assert.equal(read.cut, false);
    assert.equal(read.works[0]?.doi, "10.5555/citing.1");
    assert.match(asked[0]?.url ?? "", /paper\/DOI:10\.5555%2Fcited\.1\/citations\?/);
    assert.deepEqual(asked[0]?.headers, { "x-api-key": "secret-key" });
  });

  it("keeps the texts of the provider to one bounded line, and a work with no title under its DOI", async () => {
    const { http } = answers(
      page([
        citation(null, [`a\n\u0000b\u202e  ${"x".repeat(900)}`, "", 7, "same", "same"]),
        citation(null, ["nobody"], [], { externalIds: null }),
      ]),
    );
    const read = await lookupCitingWorks(DOI, { http, clock: clock() });
    assert.ok(read.status === "read");
    assert.equal(read.works.length, 1);
    const [work] = read.works;
    assert.equal(work?.title, "10.5555/citing.1");
    assert.equal(work?.sentences.length, 2);
    assert.match(work?.sentences[0] ?? "", /^a b x+…$/);
    assert.equal(work?.sentences[0]?.length, 600);
  });

  it("follows the pages, and says when it stopped before the last", async () => {
    const pages = [page([citation("One", ["1"])], 1000), page([citation("Two", ["2"])])];
    const whole = answers(...pages);
    const read = await lookupCitingWorks(DOI, { http: whole.http, clock: clock() });
    assert.ok(read.status === "read");
    assert.deepEqual([read.works.length, read.cut], [2, false]);
    assert.match(whole.asked[1]?.url ?? "", /offset=1000/);

    const first = answers(...pages);
    const cut = await lookupCitingWorks(DOI, { http: first.http, clock: clock(), maxPages: 1 });
    assert.ok(cut.status === "read");
    assert.deepEqual([cut.citations, cut.cut, first.asked.length], [1, true, 1]);

    const poor = await lookupCitingWorks(DOI, {
      http: budgeted(answers(...pages).http, 1),
      clock: clock(),
    });
    assert.ok(poor.status === "read" && poor.cut);
  });

  it("asks a busy provider again, and then says that it is busy", async () => {
    const busy: HttpResponse = { status: 429, headers: {}, body: "{}" };
    const time = clock();
    const healed = await lookupCitingWorks(DOI, {
      http: answers(busy, page([])).http,
      clock: time,
    });
    assert.equal(healed.status, "read");
    assert.equal(time.sleeps[0], 1000);
    const always = answers(busy);
    assert.equal(
      (await lookupCitingWorks(DOI, { http: always.http, clock: clock() })).status,
      "busy",
    );
    assert.equal(always.asked.length, 4);
  });

  it("tells a work it does not know from a failure, and never shows the key", async () => {
    const of = async (http: HttpClient) =>
      lookupCitingWorks(DOI, { http, clock: clock(), apiKey: "secret-key" });
    assert.equal(
      (await of(answers({ status: 404, headers: {}, body: "" }).http)).status,
      "unknown_work",
    );
    for (const [response, reason] of [
      [{ status: 500, headers: {}, body: "" }, /HTTP 500/],
      [{ status: 200, headers: {}, body: "<html>" }, /not JSON/],
      [{ status: 200, headers: {}, body: "{}" }, /no citations/],
    ] as const) {
      const failed = await of(answers(response).http);
      assert.ok(failed.status === "failed");
      assert.match(failed.detail, reason);
    }
    const broken = await of({ get: () => Promise.reject(new Error("no route with secret-key")) });
    assert.ok(broken.status === "failed");
    assert.equal(broken.detail, "no route with ***");
  });
});
