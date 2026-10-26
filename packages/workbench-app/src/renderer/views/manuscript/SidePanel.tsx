import { type CSSProperties, type KeyboardEvent, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { baseName, type ManuscriptFile, type OutlineItem } from "./types";

/** Arrow keys, Home and End move the focus along a list of buttons, and Enter or Space press one. */
function useRoving(count: number) {
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const [stop, setStop] = useState(0);
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const at = items.current.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const next =
      event.key === "ArrowDown"
        ? Math.min(at + 1, count - 1)
        : event.key === "ArrowUp"
          ? Math.max(at - 1, 0)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? count - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    setStop(next);
    items.current[next]?.focus();
  };
  return {
    onKeyDown,
    ref: (index: number) => (element: HTMLButtonElement | null) => {
      items.current[index] = element;
    },
    tabIndex: (index: number) => (index === Math.min(stop, count - 1) ? 0 : -1),
    onFocus: (index: number) => () => setStop(index),
  };
}

/** The manuscripts of the project, and the outline of the open one; an outline entry moves the editor there. */
export function SidePanel({
  files,
  active,
  outline,
  error,
  onSelect,
  onGoTo,
}: {
  files: readonly ManuscriptFile[] | undefined;
  active: string | undefined;
  outline: readonly OutlineItem[];
  error: string | undefined;
  onSelect(path: string): void;
  onGoTo(line: number): void;
}) {
  const filesNav = useRoving(files?.length ?? 0);
  const outlineNav = useRoving(outline.length);
  const top = Math.min(...outline.map((item) => item.level));
  return (
    <aside className="sidepanel" aria-label="Manuscripts side panel">
      <div className="panel-head">
        <h2 className="panel-title">Manuscripts</h2>
      </div>
      <div className="panel-body">
        <div className="panel-section">
          <div className="section-label">Project files</div>
          {error !== undefined && (
            <p className="notice is-error" role="alert">
              <Icon name="alert" />
              {error}
            </p>
          )}
          {files !== undefined && files.length === 0 && (
            <p className="empty">This project has no .tex files yet.</p>
          )}
          <ul className="tree" aria-label="Manuscript files" onKeyDown={filesNav.onKeyDown}>
            {(files ?? []).map((file, index) => (
              <li key={file.path}>
                <button
                  className="tree-row"
                  type="button"
                  ref={filesNav.ref(index)}
                  tabIndex={filesNav.tabIndex(index)}
                  aria-current={file.path === active ? "true" : undefined}
                  title={file.path}
                  onFocus={filesNav.onFocus(index)}
                  onClick={() => onSelect(file.path)}
                >
                  <Icon name="file-code" />
                  <span className="label">{file.title ?? baseName(file.path)}</span>
                  <span className="trail">
                    <span className="badge-count">{baseName(file.path)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="panel-section">
          <div className="section-label">Outline</div>
          {outline.length === 0 && <p className="empty">No sections in this file.</p>}
          <ul
            className="tree"
            aria-label={`Outline of ${active === undefined ? "the file" : baseName(active)}`}
            onKeyDown={outlineNav.onKeyDown}
          >
            {outline.map((item, index) => (
              <li key={`${item.line}-${item.title}`}>
                <button
                  className="tree-row"
                  type="button"
                  ref={outlineNav.ref(index)}
                  tabIndex={outlineNav.tabIndex(index)}
                  style={{ "--lvl": item.level - top } as CSSProperties}
                  onFocus={outlineNav.onFocus(index)}
                  onClick={() => onGoTo(item.line)}
                >
                  <span className="twisty-gap" />
                  <span className="label">{item.title}</span>
                  <span className="trail">
                    <span className="badge-count">line {item.line}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </aside>
  );
}
