import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { useBridge, useRequest } from "../../bridge/bridge";
import { listOf } from "../../i18n/list";
import { goFile, HREF } from "../../route";
import { useFileRows } from "../../ui/ChartExport";
import { ChooseDialog } from "../../ui/ChooseDialog";
import { csvOf, fileStem, type PictureKind, pictureFile, saveFile } from "../../ui/chart-export";
import type { MenuRow } from "../../ui/Menu";
import { baseName } from "../../ui/paths";
import { useSay } from "../library/vocabulary-ui";

/** What leaves a review (reviews.html, the menu of the review): its report, its flow, its decisions and values. */
export function useReviewExport(id: string | undefined): {
  rows: readonly MenuRow[];
  dialog: ReactNode;
} {
  const { t, i18n } = useLingui();
  const bridge = useBridge();
  const { say, fail } = useSay();
  const fileRows = useFileRows();
  const [choosing, setChoosing] = useState(false);
  const readiness = useRequest("startup.readiness", id === undefined ? null : {});
  if (id === undefined) return { rows: [], dialog: null };

  const open = (path: string) => (
    <a
      href={HREF.files}
      onClick={(event) => {
        event.preventDefault();
        goFile(path);
      }}
    >
      {t`Open it`}
    </a>
  );
  const report = (as: "word" | "latex" | "manuscript", into?: string) =>
    void bridge
      .request("systematic.report", {
        id,
        as,
        language: i18n.locale,
        ...(into === undefined ? {} : { into }),
      })
      .then(({ files, apart }) => {
        const [file = ""] = files;
        say(
          <>
            {into === undefined
              ? t`The report is in the project: ${file}.`
              : t`The report is a section of ${file} now.`}{" "}
            {apart > 0 &&
              `${plural(apart, {
                one: "# work it names is not in your library, so the references do not have it.",
                other:
                  "# works it names are not in your library, so the references do not have them.",
              })} `}
            {open(file)}
          </>,
        );
      }, fail);
  const picture = () => bridge.request("systematic.flow.picture", { id, language: i18n.locale });
  const saveFlow = (kind: PictureKind) =>
    void picture()
      .then(async (drawn) =>
        saveFile(`${fileStem(drawn.title)}.${kind}`, await pictureFile(drawn, kind)),
      )
      .catch(() => fail(new Error(t`The picture could not be made.`)));
  return {
    rows: [
      {
        label: t`Export the report`,
        icon: "download",
        sub: [
          {
            label: "Word",
            icon: "file-text",
            ...(readiness.data?.word.installed === false
              ? { reason: t`This needs Pandoc. Get it in Settings, About.` }
              : { run: () => report("word") }),
          },
          { label: "LaTeX", icon: "file-text", run: () => report("latex") },
          { label: t`Add to a manuscript…`, icon: "pencil", run: () => setChoosing(true) },
          { note: t`The report says what is not decided yet and what could not be obtained.` },
        ],
      },
      {
        label: t`Export the flow`,
        icon: "share",
        sub: fileRows({
          save: saveFlow,
          csv: () =>
            void picture().then(
              ({ title, caption, ...data }) =>
                saveFile(`${fileStem(title)}.csv`, csvOf(caption, data), "text/csv"),
              fail,
            ),
          note: t`The caption and the number of works are always written in the file.`,
        }),
      },
      {
        label: t`Export the decisions and values as CSV`,
        icon: "table",
        run: () =>
          void bridge.request("systematic.export", { id }).then(({ files }) => {
            const where = listOf(files);
            say(t`The decisions and the values are in the project: ${where}.`);
          }, fail),
      },
    ],
    dialog: choosing && (
      <PickManuscript
        onPick={(path) => {
          setChoosing(false);
          report("manuscript", path);
        }}
        onClose={() => setChoosing(false)}
      />
    ),
  };
}

/** Chooses the manuscript that gets the report as a section. */
function PickManuscript({ onPick, onClose }: { onPick(path: string): void; onClose(): void }) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const { data, loading, error } = useRequest("manuscript.list", {});
  const words = query.trim().toLowerCase();
  // A part of a manuscript has no title: the manuscripts are first.
  const rows = [...(data?.files ?? [])]
    .sort((a, b) => Number(b.title !== undefined) - Number(a.title !== undefined))
    .map(({ path, title }) => ({ key: path, name: title ?? baseName(path), meta: path }))
    .filter(({ name, meta }) => `${name} ${meta}`.toLowerCase().includes(words));
  return (
    <ChooseDialog
      title={t`Add the report to a manuscript`}
      search={t`Search the manuscripts`}
      action={t`Add`}
      rows={rows}
      query={query}
      onQuery={setQuery}
      loading={loading}
      failure={error}
      empty={t`This project has no manuscript yet.`}
      note={t`It is added as a section, before the references.`}
      onPick={({ key }) => onPick(key)}
      onClose={onClose}
    />
  );
}
