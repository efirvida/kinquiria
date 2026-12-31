import { Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { AskDialog } from "../../ui/AskDialog";
import { languageName } from "../../ui/language";
import { formatBytes } from "../../ui/paths";
import { ReaderNotice } from "./ReaderNotice";
import type { ScanLanguage, ScanStatus, useScan } from "./scan";

/** In which language the scan is read, and what that takes (reader.html `#scan-ask`). */
function ReadScanDialog({
  status: { languages, host, read },
  onRead,
  onClose,
}: {
  status: ScanStatus;
  onRead(language: ScanLanguage, download: boolean): Promise<void>;
  onClose(): void;
}) {
  const { t, i18n } = useLingui();
  const field = useId();
  const [code, setCode] = useState<ScanLanguage>(
    () =>
      (
        languages.find(({ tag }) => tag === read?.language) ??
        languages.find(({ installed }) => installed)
      )?.code ?? "eng",
  );
  const chosen = languages.find((language) => language.code === code);
  const nameOf = (tag: string) => {
    const name = languageName(tag, i18n.locale);
    return name.charAt(0).toLocaleUpperCase(i18n.locale || "en") + name.slice(1);
  };
  const size = formatBytes(chosen?.bytes ?? 0);
  const name = nameOf(chosen?.tag ?? "en");
  return (
    <AskDialog
      title={t`Read the text of this scan`}
      action={t({ message: "Read", context: "to do" })}
      act={() => onRead(code, chosen?.installed === false)}
      onClose={onClose}
    >
      <div className="dialog-field">
        <label className="field-label" htmlFor={field}>
          <Trans>Language of the text</Trans>
        </label>
        <select
          className="select"
          id={field}
          value={code}
          onChange={(event) => setCode(event.target.value as ScanLanguage)}
        >
          {languages.map((language) => (
            <option key={language.code} value={language.code}>
              {nameOf(language.tag)}
            </option>
          ))}
        </select>
        {chosen?.installed === false && (
          <p className="meta">
            {t`The first time, ${size} for ${name} are downloaded from ${host}.`}
          </p>
        )}
      </div>
      <p className="meta">
        <Trans>It is read on this computer. Numbers, formulas and tables can come out wrong.</Trans>
      </p>
    </AskDialog>
  );
}

/** What the reader says over the pages of a scan: that it has no text, how its reading goes, and that its text was read. */
export function ScanNotice({
  scan: { status, reading, read, stop },
  onMark,
}: {
  scan: ReturnType<typeof useScan>;
  onMark(): void;
}) {
  const { t } = useLingui();
  const [asking, setAsking] = useState(false);
  const [seen, setSeen] = useState(false);
  const ask = (label: string) => ({
    label,
    act: () => setAsking(true),
    unavailable:
      status?.available === false ? t`A scan cannot be read on this computer` : undefined,
  });
  const mark = { label: t`Mark an area`, act: onMark };
  const said = () => {
    if (status === undefined) return null;
    if (reading?.state === "downloading") {
      const done = formatBytes(reading.done);
      const total = formatBytes(reading.total);
      return (
        <ReaderNotice actions={[{ label: t`Stop`, act: stop }]}>
          {reading.total > 0
            ? t`Downloading its language… ${done} of ${total}`
            : t`Downloading its language…`}
        </ReaderNotice>
      );
    }
    if (reading?.state === "reading") {
      const { done, total } = reading;
      return (
        <ReaderNotice actions={[{ label: t`Stop`, act: stop }]}>
          {total > 0 ? t`Reading its text… ${done} of ${total} pages` : t`Reading its text…`}
        </ReaderNotice>
      );
    }
    if (reading?.state === "failed") {
      const why = (reading.error ?? "").replace(/(?<![.!?])$/, ".");
      return (
        <ReaderNotice actions={[ask(t`Try again…`), mark]}>
          {t`The text could not be read. ${why}`}
        </ReaderNotice>
      );
    }
    if (status.read !== undefined)
      return seen ? null : (
        <ReaderNotice actions={[ask(t`Read again…`), { label: t`Done`, act: () => setSeen(true) }]}>
          {t`This text was read from the pictures of the pages. Check its numbers and formulas on the page.`}
        </ReaderNotice>
      );
    return (
      <ReaderNotice actions={[ask(t`Read its text…`), mark]}>
        {t`This PDF is a scan, so its text cannot be selected or searched. You can still mark an area and note it.`}
      </ReaderNotice>
    );
  };
  return (
    <>
      {said()}
      {asking && status !== undefined && (
        <ReadScanDialog status={status} onRead={read} onClose={() => setAsking(false)} />
      )}
    </>
  );
}
