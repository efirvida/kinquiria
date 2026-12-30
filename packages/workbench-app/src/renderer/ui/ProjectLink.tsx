import type { ReactNode } from "react";
import { HREF } from "../route";
import { lineOf, pathFrom } from "./paths";

/** A link of a text to a file of the project, with its line after `#L`; what names no file of the project is only its words. */
export function ProjectLink({
  from,
  address,
  open,
  children,
}: {
  from: string;
  address: string;
  open(path: string, line?: number): void;
  children: ReactNode;
}) {
  const path = pathFrom(from, address);
  if (path === undefined || path === "") return children;
  return (
    <a
      href={HREF.files}
      title={path}
      onClick={(event) => {
        event.preventDefault();
        open(path, lineOf(address));
      }}
    >
      {children}
    </a>
  );
}
