import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Segment } from "../../ui/Segment";
import { ActNotice } from "./RemoveReference";

type Mark = Methods["reading.list"]["result"]["marks"][number];
type Change = Omit<Methods["reading.set"]["params"], "qualifiedRef">;
/** A sentence is kept when its field is left, and after this pause while it is written. */
const PAUSE = 800;

/**
 * What the person means to read, and in their own words what they take from it (ADR-0096). Only they mark it: a PDF that was
 * opened is not one that was read. The button that is on takes the mark back.
 */
export function Reading({ reference }: { reference: string }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const list = useRequest("reading.list", {});
  useEvent("reading.changed", list.reload);
  const [failed, setFailed] = useState<string>();
  const keep = (change: Change) =>
    bridge.request("reading.set", { qualifiedRef: reference, ...change }).then(
      () => setFailed(undefined),
      (error: unknown) => setFailed(error instanceof Error ? error.message : String(error)),
    );
  if (list.data === undefined && list.error === undefined) return null;
  const mark = list.data?.marks.find(({ qualifiedRef }) => qualifiedRef === reference);
  const problem = failed ?? list.error;
  return (
    <section className="ref-sec ref-reading" aria-labelledby="reading-label">
      <div className="ref-reading-head">
        <h3 className="ref-label" id="reading-label">
          <Trans context="what is to read and what was read">Reading</Trans>
        </h3>
        <Segment
          label={t({ message: "Reading", context: "what is to read and what was read" })}
          values={[
            { value: "to_read", label: t`To read` },
            { value: "read", label: t({ message: "Read", context: "a work that was read" }) },
          ]}
          value={mark?.state}
          onChange={(state) => void keep({ state: state === mark?.state ? "none" : state })}
        />
      </div>
      {(mark?.state === "read" || mark?.takeaway !== undefined) && (
        <Takeaway key={reference} mark={mark} keep={(takeaway) => void keep({ takeaway })} />
      )}
      {problem !== undefined && <ActNotice tone="error">{problem}</ActNotice>}
    </section>
  );
}

function Takeaway({ mark, keep }: { mark: Mark; keep(takeaway: string): void }) {
  const { t } = useLingui();
  const [text, setText] = useState(mark.takeaway ?? "");
  // What is not kept yet; leaving the reference keeps it too.
  const waiting = useRef<string>(undefined);
  const latest = useRef(keep);
  latest.current = keep;
  const flush = useRef(() => {
    if (waiting.current === undefined) return;
    latest.current(waiting.current);
    waiting.current = undefined;
  }).current;
  useEffect(() => {
    if (waiting.current === undefined) return;
    const timer = setTimeout(flush, PAUSE);
    return () => clearTimeout(timer);
  });
  useEffect(() => flush, [flush]);
  return (
    <div className="ref-takeaway">
      <label className="field-label" htmlFor="ref-takeaway">
        <Trans>What I take from it</Trans>
      </label>
      <textarea
        className="textarea"
        id="ref-takeaway"
        rows={2}
        maxLength={400}
        placeholder={t`In a sentence of your own`}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          waiting.current = event.target.value;
        }}
        onBlur={flush}
      />
    </div>
  );
}
