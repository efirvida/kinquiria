import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type HttpClient, lookupOrcidRecord, recordedHttp } from "./index.js";

const orcid = "0000-0002-1825-0097";
const url = `https://pub.orcid.org/v3.0/${orcid}/record`;
const record = {
  person: {
    name: {
      "given-names": { value: "Ada" },
      "family-name": { value: "Lovelace" },
      "credit-name": { value: "Ada L." },
    },
    "other-names": { "other-name": [{ content: "Augusta Ada King" }] },
  },
  "activities-summary": {
    employments: {
      "affiliation-group": [
        {
          summaries: [
            {
              "employment-summary": {
                organization: {
                  name: "Current Institute",
                  address: { country: "GB" },
                  "disambiguated-organization": {
                    "disambiguation-source": "ROR",
                    "disambiguated-organization-identifier": "https://ror.org/03yrm5c26",
                  },
                },
                "start-date": { year: { value: "2020" } },
                "end-date": null,
              },
            },
            {
              "employment-summary": {
                organization: {
                  name: "Earlier Institute",
                  "disambiguated-organization": {
                    "disambiguation-source": "RINGGOLD",
                    "disambiguated-organization-identifier": "1234",
                  },
                },
                "start-date": { year: { value: "2015" } },
                "end-date": { year: { value: "2019" } },
              },
            },
          ],
        },
      ],
    },
  },
};
const recorded = (body: unknown, status = 200): HttpClient =>
  recordedHttp({
    [`pub.orcid.org/v3.0/${orcid}/record`]: {
      status,
      headers: {},
      body: JSON.stringify(body),
    },
  });

describe("lookupOrcidRecord", () => {
  it("requests the public JSON record and parses names and current and ended employments", async () => {
    const calls: unknown[] = [];
    const http = recorded(record);
    const signal = new AbortController().signal;
    const result = await lookupOrcidRecord(
      orcid,
      {
        get: async (request, init) => {
          calls.push({ request, init });
          return http.get(request, init);
        },
      },
      { signal },
    );
    assert.deepEqual(calls, [
      { request: url, init: { headers: { Accept: "application/json" }, signal } },
    ]);
    assert.deepEqual(result, {
      status: "found",
      orcid,
      displayName: "Ada L.",
      otherNames: ["Augusta Ada King"],
      employments: [
        { organization: "Current Institute", country: "GB", ror: "03yrm5c26", startYear: 2020 },
        { organization: "Earlier Institute", startYear: 2015, endYear: 2019 },
      ],
    });
  });

  it("uses given and family names when there is no credit name and accepts a resolver URL", async () => {
    assert.deepEqual(
      await lookupOrcidRecord(
        `https://orcid.org/${orcid}`,
        recorded({
          person: {
            name: { "given-names": { value: "Ada" }, "family-name": { value: "Lovelace" } },
          },
          "activities-summary": { employments: { "affiliation-group": [] } },
        }),
      ),
      { status: "found", orcid, displayName: "Ada Lovelace", otherNames: [], employments: [] },
    );
  });

  it("does not invent absent names, dates, country or ROR", async () => {
    assert.deepEqual(await lookupOrcidRecord(orcid, recorded({})), {
      status: "found",
      orcid,
      otherNames: [],
      employments: [],
    });
  });

  it("returns not_found for 404", async () => {
    assert.deepEqual(await lookupOrcidRecord(orcid, recorded({}, 404)), { status: "not_found" });
  });

  it("returns only the HTTP status in the failure message for 500", async () => {
    assert.deepEqual(
      await lookupOrcidRecord(orcid, recorded({ secret: "not an error message" }, 500)),
      {
        status: "failed",
        message: "500",
      },
    );
  });

  it("returns the parse error text for an unreadable body", async () => {
    let message = "";
    try {
      JSON.parse("<html>");
    } catch (error) {
      message = (error as Error).message;
    }
    assert.deepEqual(
      await lookupOrcidRecord(
        orcid,
        recordedHttp({
          "pub.orcid.org": { status: 200, headers: {}, body: "<html>" },
        }),
      ),
      { status: "failed", message },
    );
  });

  it("returns only the thrown network error text", async () => {
    assert.deepEqual(
      await lookupOrcidRecord(orcid, {
        get: async () => {
          throw new Error("socket hang up");
        },
      }),
      { status: "failed", message: "socket hang up" },
    );
  });

  for (const invalid of ["0000-0002-1825-0098", "not an orcid"]) {
    it(`rejects ${invalid} without any request`, async () => {
      let calls = 0;
      assert.deepEqual(
        await lookupOrcidRecord(invalid, {
          get: async () => {
            calls++;
            return { status: 200, headers: {}, body: "{}" };
          },
        }),
        { status: "invalid" },
      );
      assert.equal(calls, 0);
    });
  }
});
