import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { budgeted, type HttpClient, recordedHttp } from "@gentle-science/discovery";
import { lookupOrcid } from "./index.js";

const orcid = "0000-0002-1825-0097";
const url = `https://pub.orcid.org/v3.0/${orcid}/record`;
const record = {
  person: {
    name: { "given-names": { value: "Ada" }, "family-name": { value: "Lovelace" } },
    "other-names": { "other-name": [{ content: "Ada King" }] },
  },
  "activities-summary": {
    employments: {
      "affiliation-group": [
        {
          summaries: [
            {
              "employment-summary": {
                organization: { name: "Institute", address: { country: "GB" } },
                "start-date": { year: { value: "2020" } },
              },
            },
          ],
        },
      ],
    },
  },
};

function fixture() {
  const calls: unknown[] = [];
  const recorded = recordedHttp({
    [`pub.orcid.org/v3.0/${orcid}/record`]: {
      status: 200,
      headers: {},
      body: JSON.stringify(record),
    },
  });
  const http: HttpClient = {
    async get(url, init) {
      calls.push({ url, init });
      return recorded.get(url, init);
    },
  };
  return { calls, http };
}

describe("lookupOrcid", () => {
  it("returns the found public record unchanged, with one JSON request", async () => {
    const { calls, http } = fixture();
    assert.deepEqual(await lookupOrcid({ orcid, requestBudget: 2 }, { http }), {
      status: "found",
      orcid,
      displayName: "Ada Lovelace",
      otherNames: ["Ada King"],
      employments: [{ organization: "Institute", country: "GB", startYear: 2020 }],
    });
    assert.deepEqual(calls, [{ url, init: { headers: { Accept: "application/json" } } }]);
  });

  it("invalid iD makes zero requests", async () => {
    const { calls, http } = fixture();
    assert.deepEqual(
      await lookupOrcid({ orcid: "0000-0002-1825-0098", requestBudget: 1 }, { http }),
      { status: "invalid" },
    );
    assert.deepEqual(calls, []);
  });

  it("returns the lookup's budget-exhaustion failure unchanged", async () => {
    const { calls, http } = fixture();
    const exhausted = budgeted(http, 1);
    await exhausted.get(url);
    assert.deepEqual(await lookupOrcid({ orcid, requestBudget: 1 }, { http: exhausted }), {
      status: "failed",
      message: "request budget of 1 exhausted",
    });
    assert.equal(calls.length, 1);
  });

  for (const requestBudget of [0, 3, 1.5, Number.NaN]) {
    it(`rejects invalid requestBudget ${requestBudget} before HTTP`, async () => {
      const { calls, http } = fixture();
      await assert.rejects(
        lookupOrcid({ orcid, requestBudget }, { http }),
        /requestBudget must be an integer from 1 to 2/,
      );
      assert.deepEqual(calls, []);
    });
  }
});
