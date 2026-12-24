import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { channelsOf, isQuiet, NO_QUIET, quietOf } from "../src/renderer/shell/announce.ts";

const night = { ...NO_QUIET, enabled: true };
// 2026-12-18 is a Friday.
const at = (day: number, time: string) => new Date(`2026-12-${day}T${time}:00`);
const stored = (values: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, { value, overridden: false }]),
  ) as Parameters<typeof quietOf>[0];

describe("quiet hours", () => {
  it("are over while they are off, and are those of the settings when they are on", () => {
    assert.equal(isQuiet(NO_QUIET, at(18, "23:00")), false);
    assert.deepEqual(quietOf(stored({})), NO_QUIET);
    assert.deepEqual(quietOf(stored({ "notifications.quietHours": night })), night);
  });

  it("belong to the day the night begins: Friday's end on Saturday morning", () => {
    assert.equal(isQuiet(night, at(18, "21:59")), false);
    assert.equal(isQuiet(night, at(18, "22:00")), true);
    assert.equal(isQuiet(night, at(19, "06:59")), true);
    assert.equal(isQuiet(night, at(19, "07:00")), false);
    assert.equal(isQuiet(night, at(19, "23:00")), false);
    // Sunday is not chosen, so Monday morning is not quiet.
    assert.equal(isQuiet(night, at(21, "06:00")), false);
  });

  it("can be inside one day", () => {
    const noon = { ...night, start: "12:00", end: "14:00" };
    assert.equal(isQuiet(noon, at(18, "13:59")), true);
    assert.equal(isQuiet(noon, at(18, "14:00")), false);
    assert.equal(isQuiet(noon, at(19, "13:00")), false);
  });
});

describe("where a notice goes", () => {
  const loud = {
    "notifications.failed.toast": true,
    "notifications.failed.native": true,
    "notifications.failed.sound": true,
  };
  it("follows its kind, and goes to the desktop only while the person looks elsewhere", () => {
    const now = at(18, "12:00");
    assert.deepEqual(channelsOf("failed", stored(loud), now, false), {
      toast: true,
      native: true,
      sound: true,
    });
    assert.equal(channelsOf("failed", stored(loud), now, true).native, false);
    assert.deepEqual(channelsOf("agent_done", stored(loud), now, false), {
      toast: false,
      native: false,
      sound: false,
    });
  });

  it("waits in For you, and nowhere else, in quiet hours", () => {
    const values = stored({ ...loud, "notifications.quietHours": night });
    assert.deepEqual(channelsOf("failed", values, at(18, "23:00"), false), {
      toast: false,
      native: false,
      sound: false,
    });
  });
});
