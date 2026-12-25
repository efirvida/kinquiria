import { citedIn } from "@kinquiria/formats";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg, plural } from "@lingui/core/macro";
import { useEffect, useMemo, useState } from "react";
import { messageOf, useEvent, useRequest } from "../../bridge/bridge";
import { i18n } from "../../i18n/language";
import { clock } from "../../views/notebook/when";
import type { DocumentHandle, HostApi } from "../types";
import { authorOf } from "./citations";
import { sourceOf } from "./Details";
import { changesSince } from "./readable";

type Listed = Methods["history.list"]["result"];
type Kept = Listed["versions"][number];
type Named = Listed["named"][number];

/** A row of the list (manuscript-history.html): the text of now, a save, or a version with a name. */
export interface VersionRow {
  readonly id: string;
  readonly at: string;
  readonly title: string;
  readonly meta: string;
  readonly named: boolean;
  /** The person can take its name away: one of the application's has none of theirs. */
  readonly own?: true;
}
export interface VersionDay {
  readonly name: string;
  readonly rows: readonly VersionRow[];
}
/** The id of the text on screen. */
export const NOW = "now";

const whoOf = (by: Kept["by"]): string =>
  by.includes("outside")
    ? i18n._(msg`Changed outside Kinquiria`)
    : by.length > 1
      ? i18n._(msg`You, the agent`)
      : by[0] === "agent"
        ? i18n._(msg`The agent`)
        : i18n._(msg`You`);

/** "9 words added, 6 removed". */
export function wordsText(added: number, removed: number): string {
  if (added > 0 && removed > 0)
    return i18n._(
      msg`${plural(added, { one: "# word added", other: "# words added" })}, ${removed} removed`,
    );
  if (added > 0)
    return i18n._(msg`${plural(added, { one: "# word added", other: "# words added" })}`);
  if (removed > 0)
    return i18n._(msg`${plural(removed, { one: "# word removed", other: "# words removed" })}`);
  return "";
}

const nameOf = ({ name, own }: Named): string =>
  name ??
  (own === "sent"
    ? i18n._(msg`Sent for review`)
    : own === "submission"
      ? i18n._(msg`Before submitting`)
      : own === "before-restore"
        ? i18n._(msg`Before going back`)
        : i18n._(msg`Before the changes of the agent`));

const midnight = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
export function dayName(at: Date, now: Date): string {
  const days = Math.round((midnight(now) - midnight(at)) / 86_400_000);
  if (days <= 0) return i18n._(msg`Today`);
  if (days === 1) return i18n._(msg`Yesterday`);
  return dateText(at, now);
}
/** The day as a date, inside a sentence. */
export function dateText(at: Date, now: Date): string {
  return new Intl.DateTimeFormat(i18n.locale === "es" ? "es" : "en-GB", {
    day: "numeric",
    month: "long",
    ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  }).format(at);
}

/** The list by days, the newest first. The last save is the text of now, unless another program made it. */
export function daysOf({ versions, named }: Listed, now: Date, onlyNamed: boolean): VersionDay[] {
  const last = versions.at(-1);
  const saved = last?.by.includes("outside") ? versions : versions.slice(0, -1);
  const joined = (...parts: string[]) => parts.filter(Boolean).join(" · ");
  const rows: VersionRow[] = [
    ...(onlyNamed ? [] : saved).map((one) => ({
      id: one.id,
      at: one.at,
      title: clock(new Date(one.at)),
      meta: joined(whoOf(one.by), wordsText(one.added, one.removed)),
      named: false,
    })),
    ...named.map((one): VersionRow => {
      const time = clock(new Date(one.at));
      return {
        id: one.id,
        at: one.at,
        title: nameOf(one),
        meta:
          one.name === undefined
            ? i18n._(msg`Kept by Kinquiria, ${time}`)
            : joined(
                i18n._(msg`You, ${time}`),
                one.files > 1 ? i18n._(msg`the whole text, its figures and its bibliography`) : "",
              ),
        named: true,
        ...(one.name === undefined ? {} : { own: true as const }),
      };
    }),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));
  const days: { name: string; rows: VersionRow[] }[] = onlyNamed
    ? []
    : [
        {
          name: dayName(now, now),
          rows: [
            {
              id: NOW,
              at: now.toISOString(),
              title: i18n._(msg`Now`),
              meta: last === undefined || last.by.includes("outside") ? "" : whoOf(last.by),
              named: false,
            },
          ],
        },
      ];
  for (const row of rows) {
    const name = dayName(new Date(row.at), now);
    const day = days.find((one) => one.name === name);
    if (day) day.rows.push(row);
    else days.push({ name, rows: [row] });
  }
  return days;
}

/** What is read in place of the keys of the sources, while a comparison is on screen: "Okonkwo et al., 2019". */
export function useCitedNames(host: HostApi, text: string | undefined) {
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const keys = text === undefined ? "" : citedIn(text).join(",");
  useEffect(() => {
    if (keys === "") return;
    let left = false;
    void Promise.all(
      keys.split(",").map(async (key): Promise<[string, string]> => {
        const row = await sourceOf(host, key).catch(() => null);
        return [key, (row && [authorOf(row), row.year].filter(Boolean).join(", ")) || key];
      }),
    ).then((found) => left || setNames(new Map(found)));
    return () => {
      left = true;
    };
  }, [host, keys]);
  return names;
}

/** The versions of one manuscript: the list, the one it is compared with, and what can be done with them. */
export function useVersions(host: HostApi, document: DocumentHandle, text: string) {
  const { path } = document;
  const list = useRequest("history.list", { path });
  const { reload } = list;
  useEvent("history.changed", ({ paths }) => paths.includes(path) && reload());
  const [onlyNamed, setOnlyNamed] = useState(false);
  const [compared, setCompared] = useState<{ row: VersionRow; was: string }>();
  const [problem, setProblem] = useState<string>();

  const { data } = list;
  const days = useMemo(
    () => (data === undefined ? [] : daysOf(data, new Date(), onlyNamed)),
    [data, onlyNamed],
  );
  const edits = useMemo(
    () => (compared === undefined ? [] : changesSince(compared.was, text)),
    [compared, text],
  );
  const attempt = async (work: () => Promise<unknown>): Promise<boolean> => {
    setProblem(undefined);
    try {
      await work();
      return true;
    } catch (error) {
      setProblem(messageOf(error));
      return false;
    }
  };
  return {
    loaded: data !== undefined,
    /** There is nothing to go back to yet. */
    empty: data !== undefined && data.versions.length < 2 && data.named.length === 0,
    notKept: data?.problem,
    problem: problem ?? list.error,
    days,
    onlyNamed,
    setOnlyNamed,
    compared,
    edits,
    pick(row: VersionRow) {
      if (row.id === NOW) return setCompared(undefined);
      void attempt(async () =>
        setCompared({ row, was: (await host.request("history.read", { path, id: row.id })).text }),
      );
    },
    done: () => setCompared(undefined),
    name: (name: string, id?: string) =>
      attempt(async () => {
        await document.save();
        await host.request("history.name", { path, name, ...(id === undefined ? {} : { id }) });
      }),
    unname: (id: string) => attempt(() => host.request("history.unname", { id })),
    goBack: (id: string) =>
      attempt(async () => {
        await document.save();
        const { revision } = await host.request("manuscript.read", { path });
        await host.request("history.restore", { path, id, baseRevision: revision });
        await document.reload();
        setCompared(undefined);
      }),
  };
}
export type Versions = ReturnType<typeof useVersions>;
