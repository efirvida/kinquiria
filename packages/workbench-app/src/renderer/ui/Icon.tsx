import type { ReactNode } from "react";

// Drawn on a 24 grid, 1.5 stroke, round caps; the geometry is the mockups' icon set (docs/design/mockups).
const PATHS = {
  library: (
    <>
      <path d="M4.5 4v16M9.5 4v16M14 5.5l5 14.5" />
    </>
  ),
  layers: (
    <>
      <path d="M12 3.5l9 4.5-9 4.5L3 8z" />
      <path d="M3 12.5l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5" />
    </>
  ),
  "check-circle": (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.3l2.8 2.8L16 9.5" />
    </>
  ),
  "link-off": (
    <>
      <path d="M10 14a4 4 0 0 0 5.5.5l3-3a4 4 0 0 0-5.7-5.6l-1 1M14 10a4 4 0 0 0-5.5-.5l-3 3a4 4 0 0 0 5.7 5.6l1-1M4 4l16 16" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  "lock-open": (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 7.6-1.7" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
      <circle cx="16" cy="7" r="2.2" />
      <circle cx="8" cy="17" r="2.2" />
    </>
  ),
  plus: (
    <>
      <path d="M12 5v14M5 12h14" />
    </>
  ),
  "folder-open": (
    <>
      <path d="M3 18V6a1.5 1.5 0 0 1 1.5-1.5H9l2 2.5h6.5A1.5 1.5 0 0 1 19 8.5V10" />
      <path d="M3.2 18.6l2.1-7.4a1.6 1.6 0 0 1 1.5-1.2H21a.8.8 0 0 1 .8 1l-2 7.2a1.6 1.6 0 0 1-1.5 1.2H4.2" />
    </>
  ),
  pencil: (
    <>
      <path d="M4 20l4-1L19.5 7.5a2.1 2.1 0 0 0-3-3L5 16z" />
      <path d="M14.5 6.5l3 3" />
    </>
  ),
  x: (
    <>
      <path d="M6 6l12 12M18 6L6 18" />
    </>
  ),
  "chevron-up": (
    <>
      <path d="M6 15l6-6 6 6" />
    </>
  ),
  "chevron-down": (
    <>
      <path d="M6 9l6 6 6-6" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.2M12 7.8v.1" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" />
    </>
  ),
  "file-text": (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h6M9 9h2" />
    </>
  ),
  file: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
    </>
  ),
  alert: (
    <>
      <path d="M12 4l9 16H3z" />
      <path d="M12 10v4M12 17.2v.1" />
    </>
  ),
  "x-circle": (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9l6 6M15 9l-6 6" />
    </>
  ),
  "minus-circle": (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12h8" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 11a8 8 0 0 0-14-4L4 9M4 5v4h4M4 13a8 8 0 0 0 14 4l2-2M20 19v-4h-4" />
    </>
  ),
  "arrow-right": (
    <>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </>
  ),
  "not-equal": (
    <>
      <path d="M5 9h14M5 15h14M16 5L8 19" />
    </>
  ),
  check: (
    <>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </>
  ),
  external: (
    <>
      <path d="M14 4h6v6M20 4l-8.5 8.5M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </>
  ),
  "book-open": (
    <>
      <path d="M12 6.5C10.5 5 8 4.5 3 4.5v14c5 0 7.5.5 9 2 1.5-1.5 4-2 9-2v-14c-5 0-7.5.5-9 2z" />
      <path d="M12 6.5v14" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-4.2-4.2" />
    </>
  ),
  grip: (
    <>
      <circle cx="9" cy="6" r="1.2" className="dot" />
      <circle cx="15" cy="6" r="1.2" className="dot" />
      <circle cx="9" cy="12" r="1.2" className="dot" />
      <circle cx="15" cy="12" r="1.2" className="dot" />
      <circle cx="9" cy="18" r="1.2" className="dot" />
      <circle cx="15" cy="18" r="1.2" className="dot" />
    </>
  ),
  paperclip: (
    <>
      <path d="M20 11.5l-7.8 7.8a5 5 0 0 1-7-7l8.2-8.2a3.3 3.3 0 0 1 4.7 4.7l-8.3 8.2a1.7 1.7 0 0 1-2.4-2.4l7.6-7.6" />
    </>
  ),
  folder: (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </>
  ),
  table: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M3.5 10h17M3.5 14.5h17M9.5 10v9.5" />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M20.5 16l-4.5-4.5L7 19.5" />
    </>
  ),
  "file-code": (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M10 12.5l-2 2 2 2M14 12.5l2 2-2 2" />
    </>
  ),
  "chevron-right": (
    <>
      <path d="M9 6l6 6-6 6" />
    </>
  ),
  "bar-chart": (
    <>
      <path d="M6 20v-5M12 20V6M18 20v-9" />
    </>
  ),
  sparkle: (
    <>
      <path d="M11 3l1.9 5.6L18.5 10.5l-5.6 1.9L11 18l-1.9-5.6L3.5 10.5l5.6-1.9z" />
      <path d="M19 15.5v4M17 17.5h4" />
    </>
  ),
  "arrow-up": (
    <>
      <path d="M12 19V5M6 11l6-6 6 6" />
    </>
  ),
  square: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </>
  ),
  comment: (
    <>
      <path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4z" />
    </>
  ),
  bot: (
    <>
      <rect x="4" y="8.5" width="16" height="11" rx="3" />
      <path d="M12 8.5V5" />
      <circle cx="12" cy="3.8" r="1.2" />
      <path d="M9 13.5v1.2M15 13.5v1.2" />
    </>
  ),
  flask: (
    <>
      <path d="M9.5 3.5h5M10.5 3.5v6L5 19a1.5 1.5 0 0 0 1.3 2.2h11.4A1.5 1.5 0 0 0 19 19l-5.5-9.5v-6M8 15h8" />
    </>
  ),
  code: (
    <>
      <path d="M8 8l-4.5 4L8 16M16 8l4.5 4L16 16M13.5 5l-3 14" />
    </>
  ),
  compass: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M15.8 8.2l-2 5.6-5.6 2 2-5.6z" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15" r="3.5" />
      <path d="M10.5 12.5L19 4M16 7l2.5 2.5M13.5 9.5l2 2" />
    </>
  ),
  frame: (
    <>
      <path d="M3.5 8.5V6A2.5 2.5 0 0 1 6 3.5h2.5M15.5 3.5H18A2.5 2.5 0 0 1 20.5 6v2.5M20.5 15.5V18a2.5 2.5 0 0 1-2.5 2.5h-2.5M8.5 20.5H6A2.5 2.5 0 0 1 3.5 18v-2.5" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a4 4 0 0 0 5.5.5l3-3a4 4 0 0 0-5.7-5.6l-1 1M14 10a4 4 0 0 0-5.5-.5l-3 3a4 4 0 0 0 5.7 5.6l1-1" />
    </>
  ),
  trash: (
    <>
      <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7M10 11v6M14 11v6" />
    </>
  ),
  quote: (
    <>
      <path d="M6.5 7.5h4v5a4 4 0 0 1-4 4M14.5 7.5h4v5a4 4 0 0 1-4 4" />
    </>
  ),
  type: (
    <>
      <path d="M5 7.5V5h14v2.5M12 5v14M9 19h6" />
    </>
  ),
  minus: (
    <>
      <path d="M5 12h14" />
    </>
  ),
  maximize: (
    <>
      <path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" />
    </>
  ),
  network: (
    <>
      <circle cx="12" cy="5" r="2" />
      <circle cx="5" cy="19" r="2" />
      <circle cx="19" cy="19" r="2" />
      <path d="M12 7v4.5M12 11.5l-6 5.5M12 11.5l6 5.5" />
    </>
  ),
  notebook: (
    <>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M9 3v18M12.5 8h3.5M12.5 12h3.5" />
    </>
  ),
  play: (
    <>
      <path d="M7.5 5l11 7-11 7z" />
    </>
  ),
  "arrow-down": (
    <>
      <path d="M12 5v14M6 13l6 6 6-6" />
    </>
  ),
  "eye-off": (
    <>
      <path d="M3 3l18 18M10.6 6.2A9.5 9.5 0 0 1 12 6c5 0 8.5 4 9.5 6a12 12 0 0 1-2.6 3.3M6.6 7.6C4.6 9 3.2 10.9 2.5 12c1 2 4.5 6 9.5 6 1.5 0 2.8-.4 4-.9M10 10a2.5 2.5 0 0 0 3.4 3.4" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

/** Decorative: the words next to an icon carry the meaning, so it is hidden from assistive tech. */
export function Icon({
  name,
  size,
  className: extra,
}: {
  name: IconName;
  size?: "sm" | "lg";
  className?: string;
}) {
  const className = [size === undefined ? "i" : `i i-${size}`, extra].filter(Boolean).join(" ");
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}
