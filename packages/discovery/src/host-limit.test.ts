import assert from "node:assert/strict";
import { it } from "node:test";
import { spaceRequest } from "./host-limit.js";

it("a request cancelled while it waits for its host's interval is not sent", async () => {
  let now = 0;
  const controller = new AbortController();
  const clock = {
    now: () => now,
    // The cancel arrives while this request waits its turn.
    sleep: async (ms: number) => {
      controller.abort(new Error("cancelled"));
      now += ms;
    },
  };
  await spaceRequest(clock, "https://h.example/a", 1000);
  await assert.rejects(
    spaceRequest(clock, "https://h.example/b", 1000, controller.signal),
    /cancelled/,
  );
});
