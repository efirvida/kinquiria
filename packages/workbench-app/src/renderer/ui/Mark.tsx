/** The product mark, option C of the mockups (provisional). Colours come from tokens (`.mark-*`). */
export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect width="24" height="24" rx="6" className="mark-bg" />
      <circle cx="11.2" cy="10.6" r="4" className="mark-ring" />
      <path d="M15.2 10.6V15.4A4 4 0 0 1 8 17.8" className="mark-ring mark-tail" />
      <circle cx="17.4" cy="5.8" r="1.9" className="mark-dot" />
    </svg>
  );
}
