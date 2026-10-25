import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type HttpClient, recordedHttp, resolveAffiliationRor } from "./index.js";

// Shaped after the ROR API v2 affiliation-matching documentation; not a live response.
const answer = {
  number_of_results: 2,
  items: [
    {
      substring: "Univ. of Somewhere",
      score: 0.93,
      matching_type: "FUZZY",
      chosen: true,
      organization: {
        id: "https://ror.org/05abc1234",
        names: [
          { value: "USW", types: ["acronym"] },
          { value: "University of Somewhere", types: ["ror_display", "label"], lang: "en" },
        ],
        locations: [{ geonames_details: { country_code: "ZA", name: "Somewhere" } }],
      },
    },
    {
      substring: "Univ. of Somewhere",
      score: 0.71,
      matching_type: "FUZZY",
      chosen: false,
      organization: {
        id: "https://ror.org/0abcdef12",
        names: [{ value: "Somewhere Institute", types: ["ror_display"] }],
        locations: [],
      },
    },
  ],
};

describe("resolveAffiliationRor", () => {
  it("returns every candidate with its ROR id, display name, country, score and the API's chosen hint", async () => {
    let asked = "";
    const http: HttpClient = {
      async get(url) {
        asked = url;
        return { status: 200, headers: {}, body: JSON.stringify(answer) };
      },
    };
    const out = await resolveAffiliationRor("Univ. of Somewhere", http);
    assert.equal(out.status, "found");
    assert.match(
      asked,
      /^https:\/\/api\.ror\.org\/v2\/organizations\?affiliation=Univ\.%20of%20Somewhere$/,
    );
    assert.deepEqual(out.status === "found" ? out.candidates : [], [
      {
        ror: "05abc1234",
        name: "University of Somewhere",
        country: "ZA",
        score: 0.93,
        chosen: true,
      },
      { ror: "0abcdef12", name: "Somewhere Institute", score: 0.71, chosen: false },
    ]);
  });

  it("reports no match, a failure, and empty input without guessing", async () => {
    const empty = recordedHttp({
      "api.ror.org/v2/organizations": {
        status: 200,
        headers: {},
        body: JSON.stringify({ number_of_results: 0, items: [] }),
      },
    });
    assert.deepEqual(await resolveAffiliationRor("Nowhere", empty), { status: "not_found" });
    const down = recordedHttp({
      "api.ror.org/v2/organizations": { status: 503, headers: {}, body: "" },
    });
    assert.deepEqual(await resolveAffiliationRor("Nowhere", down), {
      status: "failed",
      message: "503",
    });
    assert.deepEqual(await resolveAffiliationRor("  ", down), { status: "invalid" });
  });
});
