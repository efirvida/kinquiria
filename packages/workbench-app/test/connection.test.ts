import assert from "node:assert/strict";
import { test } from "node:test";
import {
  connectionOf,
  EMPTY,
  spread,
  sshLine,
} from "../src/renderer/views/computers/connection.ts";

const from = (host: string) => connectionOf(spread({ ...EMPTY, host }));

test("what is copied from a terminal goes to its fields", () => {
  assert.deepEqual(from("ssh -p 2222 -i ~/.ssh/lab me@h.org"), {
    host: "h.org",
    port: 2222,
    user: "me",
    key: "~/.ssh/lab",
  });
  assert.deepEqual(from("ssh://me@h.org:22"), { host: "h.org", port: 22, user: "me" });
  assert.deepEqual(from("ssh -Jg@gate h.org"), { host: "h.org", through: "g@gate" });
  assert.deepEqual(from("campus"), { host: "campus" });
  // What is not understood stays as it was written, and the server says what is wrong.
  assert.deepEqual(from("ssh -A h.org"), { host: "ssh -A h.org" });
  assert.equal(connectionOf({ ...EMPTY, host: "h", port: "x" }).port, 0);
});

test("the line for a terminal connects in the same way", () => {
  assert.equal(
    sshLine({ host: "h.org", port: 2222, user: "me", key: "/a key/k", through: "g@gate:22" }),
    "ssh -p 2222 -i '/a key/k' -J g@gate:22 me@h.org",
  );
});
