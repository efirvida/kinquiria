import { useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { ReferenceDetail } from "./ReferenceDetail";

/** Copy through the clipboard API, or a selection copy where the window may not use it. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    document.body.append(area);
    area.select();
    const done = document.execCommand("copy");
    area.remove();
    return done;
  }
}

/** The dock's Reference tab: the opened reference, read from `library.source`. */
export function ReferenceDock({ qualifiedRef }: { qualifiedRef: string | undefined }) {
  const detail = useRequest("library.source", qualifiedRef === undefined ? null : { qualifiedRef });
  useEvent("library.changed", detail.reload);
  const [copied, setCopied] = useState<string>();
  const [copyFailed, setCopyFailed] = useState(false);

  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
    <section className="dock-scroll ref-scroll" aria-label="Selected reference" tabIndex={0}>
      <ReferenceDetail
        detail={qualifiedRef === undefined ? undefined : detail.data}
        error={detail.error}
        copied={copied}
        onCopy={(ref) =>
          copyText(ref).then((done) => {
            setCopied(done ? ref : undefined);
            setCopyFailed(!done);
          })
        }
      />
      {copyFailed && (
        <p className="notice is-error" role="alert">
          The reference could not be copied.
        </p>
      )}
    </section>
  );
}
