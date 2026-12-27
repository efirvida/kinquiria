import { useLingui } from "@lingui/react/macro";
import { type CSSProperties, Fragment, type ReactNode, useRef, useState } from "react";
import { Divider } from "../../ui/Divider";
import type { Group, GroupId, Layout } from "./file-groups";

/** Neither side is less than this much of the room, in hundredths. */
const LEAST = 20;

/** One group of open files, or two with a handle between them (files-text.html #split). Alone, a group draws nothing around it. */
export function Groups({
  layout: { groups, current, down },
  onEnter,
  render,
}: {
  layout: Layout;
  /** The person went into a group, by the pointer or the keyboard. */
  onEnter(id: GroupId): void;
  render(group: Group): ReactNode;
}) {
  const { t } = useLingui();
  const box = useRef<HTMLDivElement>(null);
  const [share, setShare] = useState(50);
  const two = groups.length > 1;
  const names = down
    ? [t`Files above`, t`Files below`]
    : [t`Files on the left`, t`Files on the right`];
  return (
    <div
      ref={box}
      className={`fx-groups${two ? " is-split" : ""}${down ? " is-down" : ""}`}
      style={{ "--share": share } as CSSProperties}
    >
      {groups.map((group, at) => (
        <Fragment key={group.id}>
          {at === 1 && (
            <Divider
              className="fx-divider"
              label={t`Room for each side. Arrows resize.`}
              stacked={down}
              value={share}
              min={LEAST}
              max={100 - LEAST}
              step={5}
              perPixel={() => {
                const { width = 1, height = 1 } = box.current?.getBoundingClientRect() ?? {};
                return 100 / (down ? height : width);
              }}
              onChange={(value) =>
                setShare(Math.min(100 - LEAST, Math.max(LEAST, Math.round(value))))
              }
              onReset={() => setShare(50)}
            />
          )}
          <div
            className={`fx-group${group.id === current ? " is-current" : ""}`}
            {...(two && { role: "region", "aria-label": names[at] })}
            onFocusCapture={() => onEnter(group.id)}
            onPointerDownCapture={() => onEnter(group.id)}
          >
            {render(group)}
          </div>
        </Fragment>
      ))}
    </div>
  );
}
