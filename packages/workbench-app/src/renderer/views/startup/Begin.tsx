import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { HREF } from "../../route";
import { say } from "../../shell/say";
import { Choice } from "../../ui/Choice";
import { isWritable } from "../library/types";
import type { FolderLook } from "./controller";
import type { StartupController } from "./StartupDialog";

function Found({ label, path, note }: { label: string; path?: string; note: string }) {
  return (
    <li>
      <span className="migrate-main">
        <span className="migrate-label">{label}</span>
        {path !== undefined && <span className="migrate-path mono">{path}</span>}
      </span>
      <span className="meta">{note}</span>
    </li>
  );
}

/** A folder that has work and is not a project yet: what was found in it, and what is added (welcome.html `#begin`, ADR-0113). */
export function Begin({ look, controller }: { look: FolderLook; controller: StartupController }) {
  const { t, i18n } = useLingui();
  const bridge = useBridge();
  const { manuscript, bibliographies, pdfs } = look;
  const [references, setReferences] = useState(true);
  const bring = async () => {
    const failed = (name: string, reason: string) =>
      say({
        title: t`The references of ${name} could not be brought`,
        meta: reason,
        href: HREF.imports,
      });
    const names = bibliographies.map(({ path }) => path).join(", ");
    try {
      const { path: libraries } = await bridge.request("library.libraries", {});
      const library = libraries.find(isWritable);
      if (library === undefined)
        return failed(names, t`No library of this project can be changed.`);
      for (const { path } of bibliographies)
        await bridge
          .request("library.importFile", { path: `${look.path}/${path}`, libraryId: library.id })
          .catch((error: unknown) => failed(path, messageOf(error)));
    } catch (error) {
      failed(names, messageOf(error));
    }
  };
  return (
    <form
      className="migrate-view"
      id="begin"
      onSubmit={(event) => {
        event.preventDefault();
        void controller.begin(
          references && bibliographies.length > 0 ? () => void bring() : undefined,
        );
      }}
    >
      <p>
        <Trans>
          Your files stay as they are. One folder is added beside them,{" "}
          <span className="mono">.kinquiria</span>, with what the application keeps.
        </Trans>
      </p>
      {(manuscript !== undefined || bibliographies.length > 0 || pdfs > 0) && (
        <div className="card begin-found">
          <ul className="migrate-list" aria-label={t`Found in this folder`}>
            {manuscript !== undefined && (
              <Found label={t`Main document`} path={manuscript} note={t`Opens first`} />
            )}
            {bibliographies.map(({ path, references: count }) => (
              <Found key={path} label={t`References`} path={path} note={i18n.number(count)} />
            ))}
            {pdfs > 0 && <Found label={t`PDFs`} note={i18n.number(pdfs)} />}
          </ul>
        </div>
      )}
      {bibliographies.length > 0 && (
        <div className="choices">
          <Choice
            checked={references}
            onChange={setReferences}
            label={<Trans>Bring its references to the library</Trans>}
          >
            <Trans>They wait in Library, in Documents to review. The file does not change.</Trans>
          </Choice>
        </div>
      )}
      <div className="card-actions">
        <button className="btn" type="button" onClick={() => void controller.cancel()}>
          <Trans>Cancel</Trans>
        </button>
        <button className="btn btn-primary" type="submit" data-first="">
          <Trans>Start project</Trans>
        </button>
      </div>
    </form>
  );
}
