import assert from "node:assert/strict";
import { it } from "node:test";
import { asPerson, personActorId } from "./person.js";

it("names the person of each request, also in what it starts, and the one of this computer outside", async () => {
  const later = () => new Promise<string>((done) => setTimeout(() => done(personActorId()), 5));
  const here = personActorId();
  assert.match(here, /^human:./);
  assert.deepEqual(
    await Promise.all([asPerson("human:ana", later), asPerson("human:luis", later), later()]),
    ["human:ana", "human:luis", here],
  );
});
