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
  share: (
    <>
      <circle cx="6" cy="12" r="2.3" />
      <circle cx="17.5" cy="6" r="2.3" />
      <circle cx="17.5" cy="18" r="2.3" />
      <path d="M8.1 10.9l7.3-3.8M8.1 13.1l7.3 3.8" />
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
  line: (
    <>
      <path d="M5 19L19 5" />
      <circle cx="5" cy="19" r="1.6" />
      <circle cx="19" cy="5" r="1.6" />
    </>
  ),
  curve: (
    <>
      <path d="M4 18C8 18 8 6 13 6s4 5 7 5" />
    </>
  ),
  ruler: (
    <>
      <path d="M3.500 15.500l12-12 5 5-12 12z" />
      <path d="M7 12l2 2M10 9l2 2M13 6l2 2" />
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
  calendar: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16M8 3v4M16 3v4" />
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
  stop: (
    <>
      <rect x="6.5" y="6.5" width="11" height="11" rx="1.5" />
    </>
  ),
  square: (
    <>
      <rect x="6.5" y="6.5" width="11" height="11" rx="2" />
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
  bold: (
    <>
      <path d="M7 5h6a3.500 3.500 0 0 1 0 7H7zM7 12h7a3.500 3.500 0 0 1 0 7H7z" />
    </>
  ),
  italic: (
    <>
      <path d="M10 5h8M6 19h8M14 5l-4 14" />
    </>
  ),
  list: (
    <>
      <path d="M9 6h12M9 12h12M9 18h12" />
      <circle cx="4" cy="6" r=".8" />
      <circle cx="4" cy="12" r=".8" />
      <circle cx="4" cy="18" r=".8" />
    </>
  ),
  "list-numbers": (
    <>
      <path d="M10 6h11M10 12h11M10 18h11M3.500 4.500L5 4v5M3.500 9h3M3.500 15.200c.6-1 2.800-.9 2.800.5 0 1.200-2.800 2-2.800 3.300h3" />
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
  "text-quote": (
    <>
      <path d="M17 6H3M21 12H8M21 18H8M3 12v6" />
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
  undo: (
    <>
      <path d="M4 9h10a6 6 0 0 1 0 12H8M4 9l4-4M4 9l4 4" />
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
  "file-check": (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M9 14.5l2 2 4-4" />
    </>
  ),
  "list-checks": (
    <>
      <path d="M10.5 6H21M10.5 12H21M10.5 18H21M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17" />
    </>
  ),
  box: (
    <>
      <path d="M21 8l-9-5-9 5v8l9 5 9-5z" />
      <path d="M3 8l9 5 9-5M12 13v8" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  moon: (
    <>
      <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />
    </>
  ),
  monitor: (
    <>
      <rect x="3" y="4.5" width="18" height="12" rx="2" />
      <path d="M8.5 20h7M12 16.5V20" />
    </>
  ),
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  cpu: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="1" />
      <path d="M9 2.5v3.5M15 2.5v3.5M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5" />
    </>
  ),
  "git-branch": (
    <>
      <path d="M6 3.5v12" />
      <circle cx="18" cy="6.5" r="2.5" />
      <circle cx="6" cy="18" r="2.5" />
      <path d="M18 9a8.5 8.5 0 0 1-8.5 8.5" />
    </>
  ),
  terminal: (
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="2" />
      <path d="M7 10l3 2.5L7 15M12.5 15H17" />
    </>
  ),
  "file-down": (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M12 11.5v5.5M9.5 14.8l2.5 2.5 2.5-2.5" />
    </>
  ),
  "text-cursor": (
    <>
      <path d="M17 22h-1a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4h1" />
      <path d="M7 22h1a4 4 0 0 0 4-4v-1" />
      <path d="M7 2h1a4 4 0 0 1 4 4v1" />
    </>
  ),
  "square-dashed": (
    <>
      <path d="M5 3a2 2 0 0 0-2 2" />
      <path d="M19 3a2 2 0 0 1 2 2" />
      <path d="M21 19a2 2 0 0 1-2 2" />
      <path d="M5 21a2 2 0 0 1-2-2" />
      <path d="M9 3h1M9 21h1M14 3h1M14 21h1M3 9v1M21 9v1M3 14v1M21 14v1" />
    </>
  ),
  "circle-dashed": (
    <>
      <circle cx="12" cy="12" r="9" strokeDasharray="3.2 3.4" />
    </>
  ),
  loader: (
    <>
      <circle cx="12" cy="12" r="9" opacity=".3" />
      <path d="M12 3a9 9 0 0 1 9 9" />
    </>
  ),
  filter: (
    <>
      <path d="M3.5 5h17l-6.5 7.8V19l-4 2v-8.2z" />
    </>
  ),
  bookmark: (
    <>
      <path d="M7 3.5h10a1 1 0 0 1 1 1V21l-6-4-6 4V4.5a1 1 0 0 1 1-1z" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r=".8" />
    </>
  ),
  "corner-down": (
    <>
      <path d="M5 5v6a3 3 0 0 0 3 3h11M15 10l4 4-4 4" />
    </>
  ),
  hammer: (
    <>
      <path d="M5 20l8-8M11.5 5.5l5-2 4 4-2 5-3-1-1.5 1.5-4.5-4.5L10.5 7z" />
    </>
  ),
  "panel-right": (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M15 4.5v15" />
    </>
  ),
  "panel-left": (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M9 4.5v15" />
    </>
  ),
  hash: (
    <>
      <path d="M5 9h14M5 15h14M10 4l-2 16M16 4l-2 16" />
    </>
  ),
  sort: (
    <>
      <path d="M8 5v14M4.5 15.5L8 19l3.5-3.5M16 19V5M12.5 8.5L16 5l3.5 3.5" />
    </>
  ),
  upload: (
    <>
      <path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </>
  ),
  "file-plus": (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M12 11v6M9 14h6" />
    </>
  ),
  cursor: (
    <>
      <path d="M5.5 3.5l13 7.2-5.6 1.7 3.4 6.1-2.4 1.4-3.4-6.1-4 4z" />
    </>
  ),
  "arrow-left": (
    <>
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </>
  ),
  minimize: (
    <>
      <path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3" />
    </>
  ),
  orcid: (
    <>
      <circle cx="12" cy="12" r="9.5" fill="currentColor" stroke="none" />
      <path d="M8.6 10.8v5.6M12 10.8h1.8a2.8 2.8 0 0 1 0 5.6H12z" className="knockout" />
      <circle cx="8.6" cy="8" r=".4" className="knockout knockout-fill" />
    </>
  ),
  tag: (
    <>
      <path d="M3.5 4.5a1 1 0 0 1 1-1h6.6a1 1 0 0 1 .7.3l8.4 8.4a1 1 0 0 1 0 1.4l-6.6 6.6a1 1 0 0 1-1.4 0L3.8 11.8a1 1 0 0 1-.3-.7z" />
      <circle cx="8" cy="8" r="1.3" />
    </>
  ),
  inbox: (
    <>
      <path d="M4 13l2.2-7a1.5 1.5 0 0 1 1.4-1h8.8a1.5 1.5 0 0 1 1.4 1L20 13v4.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
      <path d="M4 13h4.5l1 2.5h5l1-2.5H20" />
    </>
  ),
  "list-tree": (
    <>
      <path d="M4 5h4M4 5v10a2 2 0 0 0 2 2h2M4 10h4M11 5h9M11 10h9M11 17h9" />
    </>
  ),
  scatter: (
    <>
      <circle cx="6" cy="7" r="2" />
      <circle cx="17.5" cy="6" r="1.5" />
      <circle cx="14" cy="16" r="3" />
      <circle cx="5.5" cy="18" r="1.3" />
      <path d="M7.8 7.6l4.4 6.4M15.6 7.3l-1 5.6M6.7 17.5l4.3-.9" />
    </>
  ),
  ban: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M5.6 5.6l12.8 12.8" />
    </>
  ),
  diff: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M12 8v6M9 11h6M9 16.5h6" />
    </>
  ),
  "help-circle": (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.6a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1.1.9-1.1 1.7M12 16.8v.1" />
    </>
  ),
  merge: <path d="M7 4v4c0 4 5 4 5 8v4M17 4v4c0 4-5 4-5 8" />,
  split: (
    <>
      <path d="M12 21v-8M12 13L6.5 7M12 13l5.5-6M6.5 7H10M6.5 7v3.5M17.5 7H14M17.5 7v3.5" />
    </>
  ),
  history: (
    <>
      <path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5M4 4.5v4h4M12 8v4.5l3 1.8" />
    </>
  ),
  shuffle: (
    <>
      <path d="M4 7h3c3 0 4.5 2 5.5 5s2.5 5 5.500 5H20M4 17h3c1.200 0 2.200-.4 3-1.100M14 8c.8-.6 1.800-1 3-1h3M17.500 4.500L20 7l-2.500 2.500M17.500 14.500L20 17l-2.500 2.500" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </>
  ),
  save: (
    <>
      <path d="M5 4.500h11l3.500 3.500v10.500a1.500 1.500 0 0 1-1.500 1.500H6A1.500 1.500 0 0 1 4.500 18.500V5a.5.5 0 0 1 .5-.5z" />
      <path d="M8 4.500V9h7V4.500M8 20v-6h8v6" />
    </>
  ),
  pointer: (
    <>
      <path d="M6 4l12 6.5-5.2 1.6L11 18z" />
    </>
  ),
  "plus-circle": (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  sigma: (
    <>
      <path d="M18 5H6.500l5.500 7-5.500 7H18" />
    </>
  ),
  "shield-check": (
    <>
      <path d="M12 3l7.5 3v5.5c0 4.5-3.1 8-7.5 9.5-4.4-1.5-7.5-5-7.5-9.5V6z" />
      <path d="M8.8 12l2.2 2.2 4.2-4.4" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
    </>
  ),
  plug: (
    <>
      <path d="M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0zM12 17v4" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.4-1-1.6-1-2.8 0-1 .8-1.6 1.8-1.6H17a3.5 3.5 0 0 0 3.5-3.5C20.5 7 16.7 3.5 12 3.5z" />
      <circle cx="7.8" cy="11.5" r="1" />
      <circle cx="10.5" cy="7.8" r="1" />
      <circle cx="15" cy="8" r="1" />
    </>
  ),
  "folder-plus": (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M12 11v5M9.5 13.5h5" />
    </>
  ),
  pin: (
    <>
      <path d="M9 4.5h6M10 4.5v5L7 13h10l-3-3.5v-5M12 13v6.5" />
    </>
  ),
  chart: (
    <>
      <path d="M4 4v15.5h16M8 15v-3M12 15V8M16 15v-5" />
    </>
  ),
  columns: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M9.3 4.5v15M14.7 4.5v15" />
    </>
  ),
  "circle-dot": (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none" />
    </>
  ),
  "circle-half": (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" />
    </>
  ),
  "chevron-left": (
    <>
      <path d="M15 6l-6 6 6 6" />
    </>
  ),
  flag: (
    <>
      <path d="M6 21V4M6 4.5h11l-2 4 2 4H6" />
    </>
  ),
  "git-commit": (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M3 12h5.8M15.2 12H21" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 17v.1" />
    </>
  ),
  "check-square": (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M8.5 12.3l2.5 2.5 4.5-5" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3 19.5c.4-3.2 2.8-5 6-5s5.6 1.8 6 5M16 5.6a3.2 3.2 0 0 1 0 5.8M18 14.8c1.7.6 2.8 2.1 3 4.7" />
    </>
  ),
  note: (
    <>
      <path d="M5 4.5h14a1 1 0 0 1 1 1V14l-6 6H5a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1z" />
      <path d="M14 20v-5a1 1 0 0 1 1-1h5M8 9h8M8 12.5h4" />
    </>
  ),
  map: (
    <>
      <path d="M9 4.5L3.5 6.5v13L9 17.5l6 2 5.5-2v-13L15 6.5zM9 4.5v13M15 6.5v13" />
    </>
  ),
  "arrow-left-right": (
    <>
      <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" />
    </>
  ),
  clipboard: (
    <>
      <rect x="5" y="4.5" width="14" height="16" rx="2" />
      <path d="M9 4.5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v.5M9 4.5h6" />
    </>
  ),
  bell: (
    <>
      <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9" />
      <path d="M10 20a2 2 0 0 0 4 0" />
    </>
  ),
  "check-all": (
    <>
      <path d="M2.5 12.5l4.5 4.5 8-9M12 15.5l1.5 1.5 8-9" />
    </>
  ),
  settings: (
    <>
      <path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.2a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.2a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.2a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.2a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  "zoom-in": (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-4.2-4.2M11 8v6M8 11h6" />
    </>
  ),
  "zoom-out": (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-4.2-4.2M8 11h6" />
    </>
  ),
  highlighter: (
    <>
      <path d="M14.5 5.5l4 4-7.5 7.5H7v-4z" />
      <path d="M12.5 7.5l4 4M4 20.5h9" />
    </>
  ),
  "sticky-note": (
    <>
      <path d="M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v9l-5 6H7a2 2 0 0 1-2-2z" />
      <path d="M14 20v-4a2 2 0 0 1 2-2h3M9 8.5h6M9 12h3" />
    </>
  ),
  hand: (
    <path d="M18 11V6a2 2 0 0 0-4 0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.3l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15" />
  ),
  database: (
    <>
      <ellipse cx="12" cy="6" rx="7.5" ry="3" />
      <path d="M4.5 6v12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

/**
 * Decorative: the words next to an icon carry the meaning, so it is hidden from assistive tech. An icon that is the
 * only thing that says something (where a note lives) takes `label` and is an image with that name.
 */
export function Icon({
  name,
  size,
  className: extra,
  label,
}: {
  name: IconName;
  size?: "sm" | "lg";
  className?: string;
  label?: string;
}) {
  const className = [size === undefined ? "i" : `i i-${size}`, extra].filter(Boolean).join(" ");
  const drawn = PATHS[name];
  if (label === undefined)
    return (
      <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        {drawn}
      </svg>
    );
  return (
    <svg className={className} viewBox="0 0 24 24" role="img" aria-label={label} focusable="false">
      {drawn}
    </svg>
  );
}
