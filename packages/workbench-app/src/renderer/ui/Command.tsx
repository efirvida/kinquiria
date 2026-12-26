import { Trans } from "@lingui/react/macro";
import { useState } from "react";
import { copyText } from "./clipboard";
import { Icon } from "./Icon";

/** One line to paste somewhere else, a terminal or a file, with its copy (ADR-0090). The application never runs it. */
export function Command({ line }: { line: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="command">
      <code className="mono">{line}</code>
      <button
        className="btn btn-sm"
        type="button"
        onClick={() => void copyText(line).then(setCopied)}
      >
        <Icon name={copied ? "check" : "copy"} />
        {copied ? <Trans>Copied</Trans> : <Trans>Copy</Trans>}
      </button>
    </div>
  );
}
