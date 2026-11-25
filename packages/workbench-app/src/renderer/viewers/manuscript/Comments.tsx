import { Unavailable } from "../../ui/Unavailable";

/** The Comments dock tab (files-manuscript.html #comments). Review comments have no server method yet, so the tab says so. */
export function Comments() {
  return (
    <>
      <div className="dock-head">
        <h2>Comments</h2>
      </div>
      <div className="dock-scroll">
        <Unavailable title="Comments">
          Comments, replies and anchors on a manuscript have no server method.
        </Unavailable>
      </div>
    </>
  );
}
