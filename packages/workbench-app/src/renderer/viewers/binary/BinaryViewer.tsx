import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { baseName, formatBytes } from "../../ui/paths";
import { lookMenu } from "../shared/fileMenu";
import { useContribution } from "../shared/useContribution";
import type { ViewerProps } from "../types";

/** A file that is only bytes: it says so, and where it can be opened (files-media.html #binary). */
export default function BinaryViewer({ document, host }: ViewerProps) {
  const { t } = useLingui();
  const name = baseName(document.path);
  const size = formatBytes(document.read.bytes);
  useContribution(host, { menu: lookMenu(host) }, "");
  const open = host.openInSystem;
  return (
    <div className="fx-empty">
      <Icon name="file" />
      <h2>
        <Trans>This file has no viewer</Trans>
      </h2>
      <p>
        <Trans>
          {name}, {size}. The application of your system may open it.
        </Trans>
      </p>
      <div className="card-actions">
        <button
          className="btn"
          type="button"
          aria-disabled={open === undefined ? true : undefined}
          title={open === undefined ? t`Only the desktop application can do this.` : undefined}
          onClick={open}
        >
          <Icon name="external" />
          <Trans>Open it there</Trans>
        </button>
      </div>
    </div>
  );
}
