import { Facts } from "../../ui/Facts";
import { Icon } from "../../ui/Icon";
import { formatBytes } from "../../ui/paths";
import type { ViewerProps } from "../types";

export default function PdfViewer({ document }: ViewerProps) {
  const { read } = document;
  return (
    <div className="file-facts">
      <Facts
        items={[
          ["Size", formatBytes(read.bytes)],
          ["Hash", (read.format === "pdf" ? read.facts.byteHash : read.revision).slice(0, 16)],
        ]}
      />
      <button className="btn" type="button" disabled>
        <Icon name="book-open" />
        Open in reader — not yet available
      </button>
    </div>
  );
}
