import { useEffect, useRef } from "react";
import { Icon, type IconName } from "../../ui/Icon";

export interface MenuItem {
  label: string;
  icon: IconName;
  reason?: string;
  run?(): void;
}

/** An HTML menu positioned by SVG coordinates, without inline styles under the app's CSP. */
export function ContextMenu({
  x,
  y,
  items,
  returnTo,
  onClose,
}: {
  x: number;
  y: number;
  items: MenuItem[];
  returnTo: HTMLElement | null;
  onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const outside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("blur", onClose);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);
  const close = () => {
    onClose();
    returnTo?.focus();
  };
  const height = items.length * 28 + 10;
  return (
    <svg className="map-menu-layer" role="presentation">
      <foreignObject
        x={Math.max(8, Math.min(x, window.innerWidth - 240))}
        y={Math.max(8, Math.min(y, window.innerHeight - height - 8))}
        width={232}
        height={height}
      >
        <div
          ref={ref}
          className="menu map-menu"
          role="menu"
          aria-label="Canvas actions"
          onKeyDown={(event) => {
            const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
            const index = buttons.indexOf(event.target as HTMLButtonElement);
            let next: number | undefined;
            if (event.key === "ArrowDown") next = (index + 1) % buttons.length;
            if (event.key === "ArrowUp") next = (index - 1 + buttons.length) % buttons.length;
            if (event.key === "Home") next = 0;
            if (event.key === "End") next = buttons.length - 1;
            if (next !== undefined) {
              event.preventDefault();
              buttons[next]?.focus();
            }
            if (event.key === "Escape") {
              event.preventDefault();
              close();
            }
            if (event.key === "Tab") onClose();
            event.stopPropagation();
          }}
        >
          {items.map((item) => (
            <button
              key={item.label}
              className="menu-item"
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-disabled={item.reason !== undefined}
              title={item.reason}
              onClick={() => {
                if (item.reason) return;
                close();
                item.run?.();
              }}
            >
              <Icon name={item.icon} className={item.icon === "sparkle" ? "ico-agent" : ""} />
              {item.label}
            </button>
          ))}
        </div>
      </foreignObject>
    </svg>
  );
}
