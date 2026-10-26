// biome-ignore-all lint/a11y: the mockup draws these controls with ARIA roles on generic elements, and the parity gate pins that markup
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { BooleanSetting, Head, Section, Toggle, useSettings } from "./shared";

const events = [
  ["needs_you", "Needs you", "A confirmation, a proposal or a key. Stays until handled.", "bell"],
  [
    "agent_done",
    "Agent task finished",
    "A delegated sweep, an independent review, a literature search.",
    "sparkle",
  ],
  [
    "app_done",
    "App task finished",
    "A build, an install, an acquisition or a notebook run.",
    "check-circle",
  ],
  ["failed", "Task failed", "Says why and links to the log; the toast stays.", "alert"],
  [
    "background_started",
    "Background task started",
    "The agent handed work off and carries on while it runs.",
    "bot",
  ],
] as const;
const channels = [
  ["inApp", "in app"],
  ["toast", "toast"],
  ["native", "OS notification"],
  ["sound", "sound"],
] as const;
export function Notifications() {
  const { values, set, busy } = useSettings();
  const value = values["notifications.quietHours"]?.value;
  const quiet =
    typeof value === "object"
      ? value
      : { enabled: false, start: "22:00", end: "07:00", days: [1, 2, 3, 4, 5] };
  return (
    <>
      <Head title="Notifications" locked>
        What the app tells you when long work changes state, and where. Opening a notification goes
        to the result.
      </Head>
      <Section
        title="Events and channels"
        description="OS notifications appear only while this window is not focused."
        action={
          <div className="test-row">
            <select
              className="select"
              aria-label="Event to test"
              disabled
              {...unavailable("Notification delivery has no server method")}
            >
              {events.slice(0, 4).map((e) => (
                <option key={e[0]}>{e[1]}</option>
              ))}
            </select>
            <button
              className="btn btn-sm"
              type="button"
              {...unavailable("Notification delivery has no server method")}
            >
              <Icon name="bell" />
              Send a test notification
            </button>
          </div>
        }
      >
        <div className="tbl">
          <table
            className="table tall channels"
            aria-label="Channels for each kind of notification"
          >
            <colgroup>
              <col className="notification-event" />
              {channels.map(([channel]) => (
                <col className="notification-channel" key={channel} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {["Event", "In app", "Toast", "OS notification", "Sound"].map((h) => (
                  <th scope="col" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {events.map(([kind, label, description, icon]) => (
                <tr key={kind}>
                  <td>
                    <div className="cell-kind">
                      <Icon name={icon} />
                      <div>
                        <span className="cell-title">{label}</span>
                        <span className="sub">{description}</span>
                      </div>
                    </div>
                  </td>
                  {channels.map(([channel, name]) => {
                    const key = `notifications.${kind}.${channel}`;
                    return (
                      <td className="ch" key={channel}>
                        <div className="ch-cell">
                          {kind === "needs_you" && channel === "inApp" && (
                            <span className="always">
                              <Icon name="lock" />
                              Always on
                            </span>
                          )}
                          <Toggle
                            label={`${label}, ${name}`}
                            checked={values[key]?.value === true}
                            disabled={busy || (kind === "needs_you" && channel === "inApp")}
                            onChange={() => void set(key, values[key]?.value !== true)}
                          />
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="meta note">
          Needs you cannot be turned off in the app, only outside it: switch off its OS notification
          or its sound.
        </p>
      </Section>
      <div className="set-grid">
        <Section
          title="Quiet hours"
          description="Toasts, OS notifications and sounds are held. The center keeps everything."
        >
          <div className="card rows">
            <div className="set-row">
              <p className="row-title">Hold notifications in quiet hours</p>
              <Toggle
                label="Hold notifications in quiet hours"
                checked={quiet.enabled}
                disabled={busy}
                onChange={() =>
                  void set("notifications.quietHours", { ...quiet, enabled: !quiet.enabled })
                }
              />
            </div>
            <div className="set-row">
              <p className="row-title">From – to</p>
              <div className="ctl times">
                <label>
                  <span className="sr-only">Quiet hours start</span>
                  <input
                    className="input"
                    type="time"
                    value={quiet.start}
                    disabled={busy}
                    onChange={(e) => {
                      if (e.target.value)
                        void set("notifications.quietHours", { ...quiet, start: e.target.value });
                    }}
                  />
                </label>
                <span className="muted" aria-hidden="true">
                  to
                </span>
                <label>
                  <span className="sr-only">Quiet hours end</span>
                  <input
                    className="input"
                    type="time"
                    value={quiet.end}
                    disabled={busy}
                    onChange={(e) => {
                      if (e.target.value)
                        void set("notifications.quietHours", { ...quiet, end: e.target.value });
                    }}
                  />
                </label>
              </div>
            </div>
            <div className="set-row">
              <p className="row-title">Days</p>
              <div className="seg days" role="group" aria-label="Days with quiet hours">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, i) => {
                  const number = (i + 1) % 7;
                  const selected = quiet.days.includes(number);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={selected}
                      disabled={busy}
                      onClick={() =>
                        void set("notifications.quietHours", {
                          ...quiet,
                          days: selected
                            ? quiet.days.filter((d) => d !== number)
                            : [...quiet.days, number].sort(),
                        })
                      }
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </Section>
        <Section
          title="Which tasks"
          description="Every task stays in the Tasks list. These decide which ones interrupt you."
        >
          <div className="card rows">
            <BooleanSetting
              name="notifications.onlyMine"
              label="Only notify about tasks I started"
              description="Tasks from collaborators or remote jobs are listed, not announced."
            />
            <div className="set-row">
              <div>
                <p className="row-title" id="long">
                  Notify when a delegated task takes longer than
                </p>
                <p className="meta row-sub">
                  {values["notifications.longTaskMinutes"]?.overridden && (
                    <span className="tag tag-over">overridden</span>
                  )}{" "}
                  Default 10 min. It never cancels.{" "}
                  {values["notifications.longTaskMinutes"]?.overridden && (
                    <button
                      className="btn btn-ghost btn-sm"
                      type="button"
                      onClick={() => void set("notifications.longTaskMinutes")}
                    >
                      Reset
                    </button>
                  )}
                </p>
              </div>
              <div className="ctl times">
                <button
                  className="switch"
                  type="button"
                  role="switch"
                  aria-checked="true"
                  aria-labelledby="long"
                  {...unavailable("Turning duration reminders off has no setting")}
                />
                <label className="sr-only" htmlFor="long-min">
                  Minutes
                </label>
                <input
                  className="input num-in"
                  id="long-min"
                  type="text"
                  inputMode="numeric"
                  key={String(values["notifications.longTaskMinutes"]?.value)}
                  defaultValue={String(values["notifications.longTaskMinutes"]?.value ?? 10)}
                  onBlur={(e) => {
                    if (e.target.value !== String(values["notifications.longTaskMinutes"]?.value))
                      void set("notifications.longTaskMinutes", Number(e.target.value));
                  }}
                />
                <span className="muted">min</span>
              </div>
            </div>
          </div>
        </Section>
      </div>
    </>
  );
}
