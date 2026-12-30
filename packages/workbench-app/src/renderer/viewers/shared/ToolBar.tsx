import { Fragment, useRef, useState } from "react";
import { Icon, type IconName } from "../../ui/Icon";
import { tabTo } from "../../ui/roving";

export interface Tool {
  readonly id: string;
  readonly icon: IconName;
  /** What it does, in a word or two: beside the icon, or for who does not see it. */
  readonly name: string;
  readonly tip: string;
  /** Of what is on or off where the caret is. */
  readonly pressed?: boolean;
  /** Of a list that opens under it, whether it is open: its name is what is chosen, and its place is kept. */
  readonly opened?: boolean;
  run(button: HTMLButtonElement): void;
}

/** A bar of tools over a text or a page. One stop of Tab; the arrows move in it. A line parts its groups. */
export function ToolBar({
  label,
  groups,
  named = false,
}: {
  label: string;
  groups: readonly (readonly Tool[])[];
  /** The names are drawn beside the icons. */
  named?: boolean;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const count = groups.flat().length;
  let index = -1;
  return (
    <div
      className="ms-bar"
      role="toolbar"
      aria-label={label}
      ref={bar}
      onKeyDown={(event) => {
        const to = tabTo(event.key, at, count);
        if (to === undefined) return;
        event.preventDefault();
        setAt(to);
        bar.current?.querySelectorAll("button")[to]?.focus();
      }}
    >
      {groups.map((tools, group) => (
        <Fragment key={tools[0]?.id}>
          {group > 0 && <i className="sep" />}
          {tools.map(({ id, icon, name, tip, pressed, opened, run }) => {
            const opens = opened !== undefined;
            index++;
            const own = index;
            return (
              <button
                className={opens ? "btn btn-sm btn-ghost md-style" : "btn btn-sm btn-ghost"}
                type="button"
                key={id}
                title={tip}
                aria-pressed={pressed}
                aria-haspopup={opens ? "menu" : undefined}
                aria-expanded={opened}
                aria-label={named || opens ? undefined : name}
                tabIndex={own === at ? 0 : -1}
                // The text keeps its caret: what the tool does is done there.
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => {
                  setAt(own);
                  run(event.currentTarget);
                }}
              >
                {opens ? (
                  <>
                    <span>{name}</span>
                    <Icon name={icon} size="sm" />
                  </>
                ) : (
                  <>
                    <Icon name={icon} />
                    {named && <span>{name}</span>}
                  </>
                )}
              </button>
            );
          })}
        </Fragment>
      ))}
    </div>
  );
}
