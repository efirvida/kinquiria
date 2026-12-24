import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useId, useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { type Channel, type NoticeKind, quietOf } from "../../shell/announce";
import { Icon } from "../../ui/Icon";
import { Advanced, Block, Over, PageHead, Row, Say, Subject, Switch, SwitchSetting } from "./page";
import { useSettings } from "./shared";
import { useWork } from "./useWork";

const KINDS: readonly {
  readonly kind: NoticeKind;
  readonly id: string;
  readonly when: MessageDescriptor;
}[] = [
  {
    kind: "needs_you",
    id: "nk-needs",
    when: msg`The agent is waiting, or you have something to decide`,
  },
  { kind: "agent_done", id: "nk-agent", when: msg`The agent finished` },
  { kind: "app_done", id: "nk-app", when: msg`A build, a download or a run finished` },
  { kind: "failed", id: "nk-fail", when: msg`Something failed` },
];
/** From quiet to loud: each step has everything of the one before. */
const CHANNELS: readonly {
  readonly channel: Channel;
  readonly level: MessageDescriptor;
  readonly column: MessageDescriptor;
  readonly inside: MessageDescriptor;
}[] = [
  {
    channel: "inApp",
    level: msg`Only in For you`,
    column: msg`For you`,
    inside: msg`in for you`,
  },
  {
    channel: "toast",
    level: msg`Message in the window`,
    column: msg`In the window`,
    inside: msg`message in the window`,
  },
  {
    channel: "native",
    level: msg`Message on the desktop too`,
    column: msg`On the desktop`,
    inside: msg`message on the desktop`,
  },
  { channel: "sound", level: msg`With a sound too`, column: msg`Sound`, inside: msg`sound` },
];
// Monday first, as a week is written; 0 is Sunday.
const DAYS = [
  [1, msg`Mon`],
  [2, msg`Tue`],
  [3, msg`Wed`],
  [4, msg`Thu`],
  [5, msg`Fri`],
  [6, msg`Sat`],
  [0, msg`Sun`],
] as const;
const nameOf = (kind: NoticeKind, channel: Channel) => `notifications.${kind}.${channel}`;

/** The list and the table are the same settings: a step of the list is so many channels from the left. */
function KindRow({ kind, id, when }: (typeof KINDS)[number]) {
  const { t } = useLingui();
  const { values, all, set } = useSettings();
  const levelOf = (from: typeof values): number | undefined => {
    const on = CHANNELS.map(({ channel }) => from[nameOf(kind, channel)]?.value === true);
    const last = on.lastIndexOf(true);
    return last >= 0 && on.slice(0, last + 1).every(Boolean) ? last : undefined;
  };
  const level = levelOf(values);
  const own = t`Your own combination`;
  const back = levelOf(all);
  const backTo = back === undefined ? undefined : CHANNELS[back];
  const changed = CHANNELS.filter(({ channel }) => values[nameOf(kind, channel)]?.overridden);
  const label = t(when);
  return (
    <Row
      label={label}
      labelFor={id}
      below={
        changed.length > 0 && (
          <Over
            label={label}
            back={backTo === undefined ? own : t(backTo.level)}
            onBack={() =>
              void (async () => {
                for (const { channel } of changed) await set(nameOf(kind, channel));
              })()
            }
          />
        )
      }
    >
      <select
        className="select"
        id={id}
        value={level ?? "own"}
        onChange={({ target }) => {
          const chosen = Number(target.value);
          void (async () => {
            for (const [at, { channel }] of CHANNELS.entries())
              if ((values[nameOf(kind, channel)]?.value === true) !== at <= chosen)
                await set(nameOf(kind, channel), at <= chosen);
          })();
        }}
      >
        {CHANNELS.map(({ channel, level: name }, at) => (
          <option key={channel} value={at}>
            {t(name)}
          </option>
        ))}
        {level === undefined && <option value="own">{own}</option>}
      </select>
    </Row>
  );
}

function QuietHours() {
  const { t } = useLingui();
  const { values, all, set } = useSettings();
  const id = useId();
  const quiet = quietOf(values);
  const field = values["notifications.quietHours"];
  const change = (part: Partial<typeof quiet>) =>
    void set("notifications.quietHours", { ...quiet, days: [...quiet.days], ...part });
  const time = (which: "start" | "end") => ({
    className: "input",
    type: "time",
    key: quiet[which],
    defaultValue: quiet[which],
    onBlur: ({ target }: React.FocusEvent<HTMLInputElement>) => {
      if (target.value !== "" && target.value !== quiet[which]) change({ [which]: target.value });
    },
  });
  return (
    <Block id="quiet" title={t`Quiet hours`}>
      <div className="card rows">
        <Row
          label={t`Hold messages and sounds`}
          labelId={id}
          note={
            <Trans>
              They wait in <em>For you</em>.
            </Trans>
          }
          below={
            field?.overridden && (
              <Over
                label={t`Quiet hours`}
                back={quietOf(all).enabled ? t`on` : t`off`}
                onBack={() => void set("notifications.quietHours")}
              />
            )
          }
        >
          <Switch
            checked={quiet.enabled}
            labelledBy={id}
            onChange={(enabled) => change({ enabled })}
          />
        </Row>
        {quiet.enabled && (
          <Row label={t`From`} labelFor="qh-from">
            <input id="qh-from" {...time("start")} />
            <label className="muted" htmlFor="qh-to">
              <Trans>to</Trans>
            </label>
            <input id="qh-to" {...time("end")} />
          </Row>
        )}
      </div>
    </Block>
  );
}

function Channels() {
  const { t } = useLingui();
  const { values, set } = useSettings();
  return (
    <Subject
      id="channels"
      label={t`Each channel`}
      names={KINDS.flatMap(({ kind }) => CHANNELS.map(({ channel }) => nameOf(kind, channel)))}
    >
      <p className="meta">
        <Trans>For a combination the list above does not have.</Trans>
      </p>
      <div className="tbl">
        <table className="table is-wrap" aria-label={t`Channels for each kind`}>
          <colgroup>
            <col />
            <col style={{ width: "90px" }} />
            <col style={{ width: "110px" }} />
            <col style={{ width: "110px" }} />
            <col style={{ width: "80px" }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                <Trans>When…</Trans>
              </th>
              {CHANNELS.map(({ channel, column }) => (
                <th scope="col" key={channel}>
                  {t(column)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {KINDS.map(({ kind, when }) => (
              <tr key={kind}>
                <td>{t(when)}</td>
                {CHANNELS.map(({ channel, inside }) => {
                  const name = nameOf(kind, channel);
                  const fixed = kind === "needs_you" && channel === "inApp";
                  return (
                    <td key={channel}>
                      <Switch
                        checked={values[name]?.value === true}
                        label={`${t(when)}: ${t(inside)}`}
                        disabled={fixed}
                        {...(fixed ? { title: t`This cannot be turned off` } : {})}
                        onChange={(on) => void set(name, on)}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Subject>
  );
}

function Days() {
  const { t } = useLingui();
  const { values, set } = useSettings();
  const quiet = quietOf(values);
  const on = DAYS.filter(([day]) => quiet.days.includes(day));
  const week = on.length === 5 && !quiet.days.includes(0) && !quiet.days.includes(6);
  return (
    <Subject
      id="days"
      label={t`Days with quiet hours`}
      hint={
        week
          ? t`Monday to Friday`
          : on.length === 0
            ? t`none`
            : on.map(([, name]) => t(name)).join(", ")
      }
    >
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup's segmented control is a group of buttons */}
      <div className="seg days" role="group" aria-label={t`Days with quiet hours`}>
        {DAYS.map(([day, name]) => (
          <button
            key={day}
            type="button"
            aria-pressed={quiet.days.includes(day)}
            onClick={() =>
              void set("notifications.quietHours", {
                ...quiet,
                days: quiet.days.includes(day)
                  ? quiet.days.filter((one) => one !== day)
                  : [...quiet.days, day].sort(),
              })
            }
          >
            {t(name)}
          </button>
        ))}
      </div>
    </Subject>
  );
}

function LongWork() {
  const { t } = useLingui();
  const { values, all, set } = useSettings();
  const stored = String(values["notifications.longTaskMinutes"]?.value ?? "");
  const [text, setText] = useState(stored);
  const [bad, setBad] = useState(false);
  useEffect(() => setText(stored), [stored]);
  const save = () => {
    if (text === stored) return;
    const minutes = Number(text);
    const refused = !Number.isInteger(minutes) || minutes < 1 || minutes > 1440;
    setBad(refused);
    if (!refused) void set("notifications.longTaskMinutes", minutes);
  };
  return (
    <Subject
      id="long-tasks"
      label={t`Which work`}
      names={["notifications.longTask", "notifications.longTaskMinutes"]}
    >
      <div className="card rows">
        <SwitchSetting
          name="notifications.longTask"
          label={t`Tell me when the agent takes long`}
          note={<Trans>It is not stopped.</Trans>}
        />
        {values["notifications.longTask"]?.value === true && (
          <Row
            label={t`Longer than`}
            labelFor="long-min"
            below={
              bad ? (
                <Say bad>{t`Write from 1 to 1440 min. The value was not saved.`}</Say>
              ) : (
                values["notifications.longTaskMinutes"]?.overridden && (
                  <Over
                    label={t`Longer than`}
                    back={`${String(all["notifications.longTaskMinutes"]?.value)} min`}
                    onBack={() => void set("notifications.longTaskMinutes")}
                  />
                )
              )
            }
          >
            <input
              className="input input-num"
              id="long-min"
              type="text"
              inputMode="numeric"
              value={text}
              aria-invalid={bad}
              onChange={(event) => {
                setText(event.target.value);
                setBad(false);
              }}
              onBlur={save}
              onKeyDown={(event) => {
                if (event.key === "Enter") save();
              }}
            />
            <span className="meta">min</span>
          </Row>
        )}
      </div>
    </Subject>
  );
}

function TryIt() {
  const { t } = useLingui();
  const bridge = useBridge();
  const { values } = useSettings();
  const [kind, setKind] = useState<NoticeKind>("needs_you");
  const [sent, setSent] = useState(false);
  const { problem, run } = useWork();
  const title = t(KINDS.find((one) => one.kind === kind)?.when ?? msg`Something failed`);
  return (
    <Subject id="test" label={t`Try it`}>
      <Say bad>{problem}</Say>
      {sent && <Say>{t`Sent. If you did not see it, look at your system’s settings.`}</Say>}
      <div className="adv-foot">
        <select
          className="select"
          id="test-kind"
          aria-label={t`Kind to try`}
          value={kind}
          onChange={({ target }) =>
            setKind(KINDS.find((one) => one.kind === target.value)?.kind ?? "needs_you")
          }
        >
          {KINDS.map((one) => (
            <option key={one.kind} value={one.kind}>
              {t(one.when)}
            </option>
          ))}
        </select>
        <button
          className="btn btn-sm"
          type="button"
          onClick={() =>
            void run(async () => {
              const good = await desktop(bridge).request("shell.notify", {
                title,
                sound: values[nameOf(kind, "sound")]?.value === true,
              });
              if (!good) throw new Error(t`This system shows no messages on the desktop.`);
            }).then(setSent)
          }
        >
          <Icon name="bell" />
          <Trans>Send a test</Trans>
        </button>
      </div>
    </Subject>
  );
}

/** Settings › Notifications (settings-notifications.html). `shell/Toasts.tsx` does what these say. */
export function Notifications() {
  const { t } = useLingui();
  return (
    <>
      <PageHead title={t`Notifications`}>
        <Trans>
          What the application tells you, and how loudly. <em>For you</em> always lists what waits
          for your decision.
        </Trans>
      </PageHead>
      <Block id="kinds" title={t`When…`}>
        <div className="card rows">
          {KINDS.map((one) => (
            <KindRow key={one.kind} {...one} />
          ))}
        </div>
        <p className="meta note">
          <Trans>A message on the desktop appears only while you are in another window.</Trans>
        </p>
      </Block>
      <QuietHours />
      <Advanced
        page="notifications"
        hint={t`Each channel, days, long tasks, test`}
        names={["notifications.longTask", "notifications.longTaskMinutes"]}
      >
        <Channels />
        <Days />
        <LongWork />
        {isDesktop() && <TryIt />}
      </Advanced>
    </>
  );
}
