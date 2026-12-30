import { Trans, useLingui } from "@lingui/react/macro";
import { lazy, Suspense, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../../bridge/bridge";
import { languageOf } from "../../../languages";
import { Failure } from "../../../ui/Failure";
import type { OldText } from "../page-tab";
import { baseName } from "../types";
import { changedAt } from "../when";

const TextEditor = lazy(() =>
  import("../../../ui/TextEditor").then((m) => ({ default: m.TextEditor })),
);
const nothing = () => undefined;
/** The name of a version, when it has one, and when it is of. */
const whenOf = ({ name, at }: OldText) => listed(name, changedAt(at));
const listed = (...words: readonly (string | undefined)[]) =>
  words.filter((word) => word !== undefined).join(", ");

/** A text as it was, to read and to copy from beside the text of now (manuscript-history.html#opened). */
export function VersionPage({ version, onOpen }: { version: OldText; onOpen(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { path, id, at } = version;
  const { data, error } = useRequest("history.read", { path, id });
  const there = useRequest("files.exists", { paths: [path] });
  useEvent("files.changed", there.reload);
  const gone = there.data?.paths.length === 0;
  const name = baseName(path);
  const when = whenOf(version);
  const [refusal, setRefusal] = useState<string>();
  const bringBack = async (text: string) => {
    try {
      await bridge.request("files.create", { path, text });
      onOpen();
    } catch (problem) {
      setRefusal(messageOf(problem));
    }
  };
  return (
    <>
      <div className="hs-bar">
        <span className="grow trunc">
          {gone ? (
            <Trans>
              {name} as it was: <b>{when}</b>. The file is not in the project any more. You can copy
              from this.
            </Trans>
          ) : (
            <Trans>
              {name} as it was: <b>{when}</b>. You can read it and copy from it.
            </Trans>
          )}
        </span>
        {!gone ? (
          <button className="btn btn-sm" type="button" onClick={onOpen}>
            <Trans>Open the text of now</Trans>
          </button>
        ) : (
          data !== undefined && (
            <button className="btn btn-sm" type="button" onClick={() => void bringBack(data.text)}>
              <Trans>Bring the file back with this text</Trans>
            </button>
          )
        )}
      </div>
      {(error ?? refusal) !== undefined && <Failure>{error ?? refusal}</Failure>}
      {data !== undefined && (
        <div className="ed-scroll">
          <Suspense>
            <TextEditor
              path={`version:${id}:${path}`}
              value={data.text}
              language={languageOf(path)}
              readOnly
              wrap
              label={t`${name}, read only`}
              onChange={nothing}
              onSave={nothing}
              onCursor={nothing}
            />
          </Suspense>
        </div>
      )}
    </>
  );
}

/** What Details says while a version is on screen. */
export function VersionDetails({ version }: { version: OldText }) {
  const { t } = useLingui();
  return (
    <div className="dock-scroll">
      <p className="fx-title">{baseName(version.path)}</p>
      <dl className="fx-facts">
        <dt>{t`Place`}</dt>
        <dd>{version.path}</dd>
        <dt>{t`As it was`}</dt>
        <dd>{whenOf(version)}</dd>
      </dl>
    </div>
  );
}
