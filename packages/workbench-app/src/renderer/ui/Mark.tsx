import dark from "../assets/kinquiria-icon-dark.png";
import light from "../assets/kinquiria-icon-light.png";

/** The product mark: the K with its axes and quill. The theme tokens `--mark-light` / `--mark-dark` pick the image. */
export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <image href={light} width="24" height="24" style={{ display: "var(--mark-light)" }} />
      <image href={dark} width="24" height="24" style={{ display: "var(--mark-dark)" }} />
    </svg>
  );
}
