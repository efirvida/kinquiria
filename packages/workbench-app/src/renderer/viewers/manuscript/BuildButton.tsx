import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { getAppearance, togglePages } from "../../appearance/appearance";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { type Build, stateOf } from "./build";

export interface BuildActions {
  build(): void;
  setAuto(on: boolean): void;
  problems(): void;
  showPdf(on: boolean): void;
  /** Absent when no PDF is open. */
  savePdf?: (() => void) | undefined;
}

/** The state of the PDF in the row of the tabs, which is also the menu of everything about it (files-manuscript.html #menu-build). */
export function BuildButton({
  build,
  conflict,
  pages,
  pdfShown,
  act,
}: {
  build: Build;
  /** The open file, while it waits for the person to choose a version. */
  conflict?: string | undefined;
  pages?: number | undefined;
  pdfShown: boolean;
  act: BuildActions;
}) {
  const { t } = useLingui();
  // "Built 2 minutes ago": said again when the person looks.
  const [now, setNow] = useState(() => new Date());
  const state = stateOf(build, {
    ...(conflict === undefined ? {} : { conflict }),
    ...(pages === undefined ? {} : { pages }),
    now: build.madeAt !== undefined && build.madeAt > now ? build.madeAt : now,
  });
  const pdf: MenuRow = {
    label: t`Show the PDF`,
    checked: pdfShown,
    keys: "Ctrl+Alt+V",
    run: () => act.showPdf(!pdfShown),
  };
  const settings = () => {
    window.location.hash = HREF["settings-latex"];
  };
  const rows = (): readonly MenuRow[] =>
    state.none?.setUp
      ? [{ label: t`Set up LaTeX…`, icon: "hammer", run: settings }, pdf]
      : [
          { label: t`Build now`, icon: "hammer", keys: "Ctrl+Alt+B", run: act.build },
          {
            label: t`Build automatically`,
            checked: build.auto,
            run: () => act.setAuto(!build.auto),
          },
          { label: t`Problems and log`, icon: "list-checks", run: act.problems },
          "-",
          pdf,
          {
            label: t`Original page colours`,
            checked: getAppearance().pdfPages === "original",
            run: togglePages,
          },
          {
            label: t`Save the PDF as…`,
            icon: "download",
            ...(act.savePdf ? { run: act.savePdf } : { reason: t`There is no PDF yet.` }),
          },
          "-",
          { label: t`LaTeX settings…`, icon: "arrow-right", run: settings },
        ];
  return (
    <span style={{ display: "contents" }} onPointerEnter={() => setNow(new Date())}>
      <MenuButton
        align="start"
        className={`btn btn-sm btn-ghost fx-state ${state.look}`.trimEnd()}
        label={t`PDF`}
        rows={rows}
        title={state.said}
      >
        <Icon name={state.icon} />
        <span className="trunc">{state.text}</span>
        <Icon name="chevron-down" size="sm" />
      </MenuButton>
    </span>
  );
}
