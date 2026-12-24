import type { Methods } from "@kinquiria/workbench-server/protocol";

/** What the application tells a person (ADR-0013 decision 16). */
export type NoticeKind = "needs_you" | "agent_done" | "app_done" | "failed";
export type Channel = "inApp" | "toast" | "native" | "sound";
type Values = Methods["settings.get"]["result"]["values"];
export interface QuietHours {
  readonly enabled: boolean;
  readonly start: string;
  readonly end: string;
  /** 0 is Sunday. */
  readonly days: readonly number[];
}

export const NO_QUIET: QuietHours = {
  enabled: false,
  start: "22:00",
  end: "07:00",
  days: [1, 2, 3, 4, 5],
};
export function quietOf(values: Values): QuietHours {
  const value = values["notifications.quietHours"]?.value;
  return typeof value === "object" && value !== null ? (value as QuietHours) : NO_QUIET;
}

const minutes = (time: string): number => {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return hour * 60 + minute;
};

/** Whether messages are held at `now`. A night belongs to the day it began: Friday from 22:00 to 07:00 ends on Saturday. */
export function isQuiet({ enabled, start, end, days }: QuietHours, now: Date): boolean {
  if (!enabled) return false;
  const at = now.getHours() * 60 + now.getMinutes();
  const from = minutes(start);
  const to = minutes(end);
  const today = now.getDay();
  if (from <= to) return days.includes(today) && at >= from && at < to;
  return at >= from ? days.includes(today) : at < to && days.includes((today + 6) % 7);
}

/** Where a notice goes. In quiet hours it only waits in "For you"; a message on the desktop is for who looks elsewhere. */
export function channelsOf(
  kind: NoticeKind,
  values: Values,
  now: Date,
  focused: boolean,
): { readonly toast: boolean; readonly native: boolean; readonly sound: boolean } {
  const on = (channel: Channel) => values[`notifications.${kind}.${channel}`]?.value === true;
  if (isQuiet(quietOf(values), now)) return { toast: false, native: false, sound: false };
  return { toast: on("toast"), native: on("native") && !focused, sound: on("sound") };
}
