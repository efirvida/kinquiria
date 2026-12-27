import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { type ReaderTarget, useReaderPage, useReaderTarget } from "../../pdf/target";
import { useLooking } from "../../shell/looking";
import { togglePanel } from "../../ui/panels";
import type { AgentAsk, AgentContext } from "../agent/DockAgent";
import { Reader, type ReaderSide } from "./Reader";
import { type DockTab, ReaderDock } from "./ReaderDock";

const lookingAt = (target: ReaderTarget | undefined) =>
  target === undefined
    ? {}
    : "ref" in target
      ? { ids: [target.ref] }
      : { file: { path: target.path } };

/**
 * The reader as a tab of the Library (reader.html). The Library shell draws its side panel and hands this the views strip,
 * with the tab of this PDF selected.
 */
export default function ReaderShell({ views }: { views: ReactNode }) {
  const { t } = useLingui();
  const target = useReaderTarget();
  const asked = useReaderPage();
  useLooking(lookingAt(target));
  const [tab, setTab] = useState<DockTab>("notes");
  const [about, setAbout] = useState<AgentContext>();
  const [ask, setAsk] = useState<AgentAsk>();
  const key = JSON.stringify(target);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another PDF is not what the question was about.
  useEffect(() => setAbout(undefined), [key]);
  const side = useMemo<ReaderSide>(() => {
    const show = (next: DockTab) => {
      setTab(next);
      togglePanel("dock", false);
    };
    return {
      show,
      ask: (part, text) => {
        setAbout(part);
        show("agent");
        setAsk(text === undefined ? {} : { text });
      },
    };
  }, []);
  return (
    <Reader target={target} asked={asked} side={side}>
      {({ title, body, frame, details, notes, onPage }) => (
        <>
          <main ref={frame} className="main literature-main rd-main" aria-label={t`Reader`}>
            {views}
            <h1 className="sr-only">{title}</h1>
            {body}
          </main>
          <ReaderDock
            tab={tab}
            onTab={setTab}
            about={about ?? onPage}
            ask={ask}
            details={details}
            notes={notes}
          />
        </>
      )}
    </Reader>
  );
}
