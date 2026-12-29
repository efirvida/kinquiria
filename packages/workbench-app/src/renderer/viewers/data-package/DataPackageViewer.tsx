import { type CrateReading, parseCrate } from "@kinquiria/formats";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { dayOf } from "../../ui/day";
import { Fold } from "../../ui/Fold";
import { Icon, type IconName } from "../../ui/Icon";
import { dirName, formatBytes } from "../../ui/paths";
import { lookMenu } from "../shared/fileMenu";
import { useContribution } from "../shared/useContribution";
import type { ViewerProps } from "../types";
import { type Checked, countIn, type FileState, filesWith, stepNames } from "./files";

/** The data package of somebody else (files-media.html #package, ADR-0106): whose it is, what came from what, and whether its files are as they were. */
export default function DataPackageViewer({ document, host }: ViewerProps) {
  const { t } = useLingui();
  const { text } = document;
  const crate = useMemo(() => (text === undefined ? undefined : parseCrate(text)), [text]);
  useContribution(host, { menu: lookMenu(host) }, document.path);
  if (crate === undefined || "problem" in crate)
    return (
      <div className="fx-empty">
        <Icon name="box" />
        <h2>{t`This package cannot be read`}</h2>
        <p>
          {crate === undefined
            ? t`The file is too large.`
            : crate.problem === "json"
              ? t`The file is not valid JSON. It can be opened as text.`
              : t`The file does not say which package it describes. It can be opened as text.`}
        </p>
      </div>
    );
  return <Package crate={crate} document={document} host={host} />;
}

const LOOKS: Readonly<Record<FileState, readonly [IconName, string?]>> = {
  changed: ["alert", "is-look"],
  missing: ["x", "is-look"],
  outside: ["alert", "is-look"],
  same: ["check", "is-there"],
  unknown: ["circle-dashed"],
  checking: ["circle-dashed"],
  web: ["external"],
};

/** One line of a list: what opens, when it can, is the line itself. */
function Row(props: {
  icon: IconName;
  look?: string | undefined;
  name: string;
  under?: string | undefined;
  end?: string | undefined;
  onOpen?: (() => void) | undefined;
}) {
  const { icon, look, name, under, end, onOpen } = props;
  const inside = (
    <>
      <Icon name={icon} {...(look === undefined ? {} : { className: look })} />
      <span>
        {name}
        {under !== undefined && <span className="cr-under">{under}</span>}
      </span>
      <span className="meta">{end}</span>
    </>
  );
  return (
    <li>
      {onOpen === undefined ? (
        <div className="sc-row">{inside}</div>
      ) : (
        <button className="sc-row" type="button" onClick={onOpen}>
          {inside}
        </button>
      )}
    </li>
  );
}

function Part(props: { name: string; count: string; opened?: boolean; children: ReactNode }) {
  return (
    <Fold
      className=""
      label={<b>{props.name}</b>}
      end={<span className="meta">{props.count}</span>}
      opened={props.opened ?? false}
    >
      <div className="sc-body">
        <ul>{props.children}</ul>
      </div>
    </Fold>
  );
}

function Package({ crate, document, host }: ViewerProps & { crate: CrateReading }) {
  const { t } = useLingui();
  const { path, revision } = document;
  const file = JSON.stringify([path, revision]);
  const [said, setSaid] = useState<{ of: string; checked?: Checked; problem?: string }>();
  useEffect(() => {
    let current = true;
    host.request("crate.check", { path }).then(
      ({ files }) => current && setSaid({ of: file, checked: files }),
      (error: unknown) => current && setSaid({ of: file, problem: messageOf(error) }),
    );
    return () => {
      current = false;
    };
  }, [host, path, file]);
  const now = said?.of === file ? said : undefined;
  const files = useMemo(() => filesWith(crate.files, now?.checked), [crate, now]);

  const folder = dirName(path);
  const open = (inside: string) => () =>
    host.openAt(folder === "" ? inside : `${folder}/${inside}`);
  const stateOf = new Map(files.map((one) => [one.path, one.state]));
  /** What opens a file of the package, when it is there to be opened. */
  const opener = (inside: string | undefined) => {
    const state = inside === undefined ? undefined : stateOf.get(inside);
    return inside === undefined || state === "missing" ? undefined : open(inside);
  };

  const under = (step: ReturnType<typeof stepNames>) => {
    const { programs, from } = step;
    if (programs !== "" && from !== "") return t`Made by ${programs} from ${from}`;
    if (programs !== "") return t`Made by ${programs}. What it read is not said.`;
    if (from !== "") return t`Made from ${from}. The program is not said.`;
    return t`How it was made is not said.`;
  };
  const endOf = (state: FileState, bytes: number | undefined) =>
    state === "changed"
      ? t`changed`
      : state === "missing"
        ? t`missing`
        : state === "outside"
          ? t`outside the package`
          : state === "web"
            ? t`on the web`
            : bytes === undefined
              ? undefined
              : formatBytes(bytes);

  const { title, description, people, date, licence, address } = crate;
  const page = (url: string | undefined, words: string) =>
    url === undefined ? (
      words
    ) : (
      <button className="cr-link" type="button" onClick={() => host.openPage(url)}>
        {words}
      </button>
    );
  return (
    <div className="sc">
      <div className="sc-in">
        <h2>{title === "" ? t`A package without a title` : title}</h2>
        {description !== undefined && <p className="sc-lead">{description}</p>}
        <dl className="fx-facts cr-facts">
          <dt>{t`By`}</dt>
          <dd>{people.length === 0 ? t`It does not say.` : people.join(", ")}</dd>
          {date !== undefined && (
            <>
              <dt>{t`Date`}</dt>
              <dd>{dayOf(date)}</dd>
            </>
          )}
          <dt>{t`Licence`}</dt>
          <dd>
            {licence === undefined
              ? t`It does not say. Ask its authors before you use it.`
              : page(licence.address, licence.name)}
          </dd>
          {address !== undefined && (
            <>
              <dt>{t`Address`}</dt>
              <dd>{page(address, address)}</dd>
            </>
          )}
        </dl>
        <Standing files={files} waiting={now === undefined} problem={now?.problem} />
        {crate.steps.length > 0 && (
          <Part
            name={t`What came from what`}
            count={t`${plural(crate.steps.length, { one: "# result", other: "# results" })}`}
            opened
          >
            {crate.steps.map((step, index) => {
              const names = stepNames(step);
              return (
                <Row
                  // The steps of a package are read once, in the order they are written.
                  // biome-ignore lint/suspicious/noArrayIndexKey: two steps may say the same
                  key={index}
                  icon="arrow-right"
                  name={names.results}
                  under={under(names)}
                  end={step.at === undefined ? undefined : dayOf(step.at)}
                  onOpen={step.results.length === 1 ? opener(step.results[0]?.path) : undefined}
                />
              );
            })}
          </Part>
        )}
        <Part name={t`Files`} count={String(files.length)} opened>
          {files.map((one) => {
            const [icon, look] = LOOKS[one.state];
            const { address: web } = one;
            const shown = one.path ?? web ?? one.name;
            const about = one.description ?? (one.name === shown ? undefined : one.name);
            return (
              <Row
                key={shown}
                icon={icon}
                look={look}
                name={shown}
                under={about}
                end={endOf(one.state, one.bytes)}
                onOpen={
                  web !== undefined
                    ? () => host.openPage(web)
                    : one.folder
                      ? undefined
                      : opener(one.path)
                }
              />
            );
          })}
        </Part>
        {crate.programs.length > 0 && (
          <Part name={t`Programs`} count={String(crate.programs.length)}>
            {crate.programs.map(({ name, version }) => (
              <li className="sc-row" key={`${name} ${version}`}>
                <span />
                <span>{name}</span>
                <span className="meta">{version}</span>
              </li>
            ))}
          </Part>
        )}
      </div>
    </div>
  );
}

/** Whether what is in the folder is what the package was made with, in a sentence. */
function Standing(props: {
  files: ReturnType<typeof filesWith>;
  waiting: boolean;
  problem: string | undefined;
}) {
  const { t } = useLingui();
  const { files, waiting, problem } = props;
  const [changed, missing, outside, same, unknown] = (
    ["changed", "missing", "outside", "same", "unknown"] as const
  ).map((state) => countIn(files, state)) as [number, number, number, number, number];
  if (files.length === 0) return null;
  const look = changed + missing + outside > 0 || problem !== undefined;
  const words = waiting
    ? [t`Checking the files…`]
    : problem !== undefined
      ? [problem]
      : [
          changed > 0 &&
            t`${plural(changed, { one: "# file has changed since the package was made.", other: "# files have changed since the package was made." })}`,
          missing > 0 &&
            t`${plural(missing, { one: "# file is missing.", other: "# files are missing." })}`,
          outside > 0 &&
            t`${plural(outside, { one: "# is outside the package and was not looked at.", other: "# are outside the package and were not looked at." })}`,
          same > 0 &&
            (look || unknown > 0
              ? t`${plural(same, { one: "# is as it was.", other: "# are as they were." })}`
              : t`${plural(same, { one: "The file is as it was when the package was made.", other: "The # files are as they were when the package was made." })}`),
          unknown > 0 &&
            t`${plural(unknown, { one: "The package does not say how # file was, so a change in it cannot be seen.", other: "The package does not say how # files were, so a change in them cannot be seen." })}`,
        ].filter((one) => one !== false);
  if (words.length === 0) return null;
  return (
    <div className={look ? "notice is-slim is-warn" : "notice is-slim"} role="status">
      <Icon name={waiting ? "clock" : look ? "alert" : unknown > 0 ? "info" : "check"} />
      <p>{words.join(" ")}</p>
    </div>
  );
}
