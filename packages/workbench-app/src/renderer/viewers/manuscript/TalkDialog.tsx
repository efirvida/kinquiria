import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { Ask } from "../../ui/Ask";
import { Choice } from "../../ui/Choice";
import type { HostApi } from "../types";
import { useWork } from "./useWork";

type Begun = Methods["manuscript.talk"]["result"];

/** Slides or a poster begun from the manuscript, as another file beside it (files-manuscript.html #talk). */
export function TalkDialog({
  host,
  path,
  onClose,
}: {
  host: HostApi;
  path: string;
  onClose(): void;
}) {
  const { t, i18n } = useLingui();
  const [kind, setKind] = useState<"slides" | "poster">("slides");
  const [begun, setBegun] = useState<Begun>();
  const [unread, setUnread] = useState<string>();
  const { busy, failure, run } = useWork(onClose);
  useEffect(() => {
    let live = true;
    setBegun(undefined);
    setUnread(undefined);
    // It is made from the files as they are saved.
    host.files
      .saveAll([path])
      .then((blocked) => {
        if (blocked !== undefined) throw new Error(blocked.reason || t`The file changed outside.`);
        return host.request("manuscript.talk", { path, kind });
      })
      .then(
        (made) => live && setBegun(made),
        (error: unknown) => live && setUnread(messageOf(error)),
      );
    return () => {
      live = false;
    };
  }, [host, path, kind, t]);
  const make = async ({ path: file, text }: Begun) => {
    await host.request("files.create", { path: file, text });
    host.openAt(file, 1);
    return true;
  };
  const wrong = failure ?? unread;
  const has =
    begun &&
    new Intl.ListFormat(i18n.locale).format([
      ...(begun.results > 0
        ? [
            plural(begun.results, {
              one: "# sentence with a value",
              other: "# sentences with a value",
            }),
          ]
        : []),
      ...(begun.figures > 0
        ? [plural(begun.figures, { one: "# figure", other: "# figures" })]
        : []),
      ...(begun.tables > 0 ? [plural(begun.tables, { one: "# table", other: "# tables" })] : []),
    ]);
  return (
    <Ask
      title={t`Slides or a poster`}
      wide
      note={
        <Trans>
          Begins another .tex beside this one, for you to shorten. Its numbers, figures and
          citations stay tied to the project.
        </Trans>
      }
      error={wrong === undefined ? undefined : [t`The file was not made`, wrong]}
      onCancel={onClose}
      actions={[
        { label: t`Cancel`, run: onClose },
        {
          label: t`Make it`,
          look: "primary",
          focus: true,
          busy: busy || begun === undefined,
          run: () => begun && run(() => make(begun)),
        },
      ]}
    >
      <div className="choices" role="radiogroup" aria-label={t`What it is`}>
        <Choice
          among="talk-as"
          checked={kind === "slides"}
          onChange={() => setKind("slides")}
          label={<Trans>Slides</Trans>}
        >
          <Trans>Each section, with every figure and table on a slide of its own</Trans>
        </Choice>
        <Choice
          among="talk-as"
          checked={kind === "poster"}
          onChange={() => setKind("poster")}
          label={<Trans>Poster</Trans>}
        >
          <Trans>The same in three columns, on one page</Trans>
        </Choice>
      </div>
      {begun !== undefined && (
        <p className="dialog-note">
          {has !== "" && <Trans>It takes {has}.</Trans>}
          {has !== "" && begun.results === 0 && " "}
          {begun.results === 0 && (
            <Trans>
              No sentence gives a value of the project, so each section gives how its paragraphs
              begin.
            </Trans>
          )}
        </p>
      )}
    </Ask>
  );
}
