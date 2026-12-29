import type { ReactNode } from "react";

/** A place with nothing in it yet: what it is for, in one or two sentences, and the buttons with which it is begun. */
export function Empty({
  title,
  children,
  acts,
}: {
  title: string;
  children: ReactNode;
  acts?: ReactNode;
}) {
  return (
    <div className="empty-place">
      <h2>{title}</h2>
      <p>{children}</p>
      {acts !== undefined && <p className="empty-acts">{acts}</p>}
    </div>
  );
}
